// 正式云函数。保留旧客户端 env_tag 分流。开发专用会员开关只能部署在 cloudBackup_dev。
const cloud = require('wx-server-sdk')
const zlib = require('zlib')
const crypto = require('crypto')
const https = require('https')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database(), _ = db.command
const COL = 'cloud_backups', COL_DEV = 'cloud_backups_dev'
const MAX_BYTES = 500 * 1024, MAX_RAW_BYTES = 2 * 1024 * 1024
const MAX_Z_B64 = 380 * 1024, DEDUP_MS = 10 * 60 * 1000
const ENT_COL = 'entitlements', ENT_COL_DEV = 'entitlements_dev'
const REDEEM_COL = 'redeem_codes', REDEEM_COL_DEV = 'redeem_codes_dev'
const FUNNEL_COL = 'ad_funnel', FUNNEL_COL_DEV = 'ad_funnel_dev'
const DAILY_AD_LIMIT = 5, DAILY_FREE_LIMIT = 2
const VP_COL = 'vp_orders', VP_COL_DEV = 'vp_orders_dev'
const PAY_OFFER_ID = '1450675891', PAY_ENV = 0
const PAY_APP_KEY_SANDBOX = 'oW9kZ51eW4KQqG0m63e5e2wunXp6ml0Q'
const PAY_APP_KEY_PROD = '58iiBQ5nkDuXDjUdTwXh8Ah7o7Ozox7M'
const PAY_SKUS = { member_lifetime: { title: '永久会员', price: 990, type: 'lifetime' } }
function ok(data) { return Object.assign({ ok: true }, data || {}) }
function fail(code, message) { return { ok: false, code, message } }
function _cols(event) {
  const dev = !!(event && event.env_tag === 'dev')
  return dev
    ? { backups: COL_DEV, ent: ENT_COL_DEV, redeem: REDEEM_COL_DEV, vp: VP_COL_DEV, funnel: FUNNEL_COL_DEV, dev: true }
    : { backups: COL, ent: ENT_COL, redeem: REDEEM_COL, vp: VP_COL, funnel: FUNNEL_COL, dev: false }
}

// 仅使用微信上下文中的 OPENID。数据库集合限制客户端直读直写，部署时配置 WX_APP_SECRET。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return fail('NO_AUTH', '无法获取用户身份')
  const action = event && event.action, cols = _cols(event)
  try {
    if (action === 'get') return await handleGet(OPENID, cols)
    if (action === 'put') return await handlePut(OPENID, event, cols)
    if (action === 'delete') return await handleDelete(OPENID, cols)
    if (action === 'entitlement') return await handleEntitlement(OPENID, cols)
    if (action === 'unlock') return await handleUnlock(OPENID, cols)
    if (action === 'createOrder') return await handleCreateOrder(OPENID, event, cols)
    if (action === 'redeem') return await handleRedeem(OPENID, event, cols)
    if (action === 'track') return await handleTrack(OPENID, event, cols)
    return fail('BAD_ACTION', '未知操作')
  } catch (e) {
    console.error('cloudBackup error', e)
    return fail('SERVER_ERROR', '云端服务异常，请稍后再试')
  }
}
async function handleGet(openid, cols) {
  const res = await db.collection(cols.backups).where({ openid }).orderBy('updatedAt', 'desc').limit(1).get()
  if (!res.data.length) return ok({ empty: true })
  const doc = res.data[0]
  return ok({
    payload_z: doc.payload_z || '',
    payload: doc.payload || '',
    meta: { updatedAt: doc.updatedAt, size: doc.size, childCount: doc.childCount, recordCount: doc.recordCount }
  })
}

async function handleDelete(openid, cols) {
  const res = await db.collection(cols.backups).where({ openid }).remove()
  return ok({ removed: (res.stats && res.stats.removed) || 0 })
}

// 校验并解压快照后再计算统计。相同内容短时间内去重，在扣除备份额度前返回。
async function handlePut(openid, event, cols) {
  const z = event && event.payload_z, legacy = event && event.payload
  let text = '', size = 0, storeZ = ''
  if (typeof z === 'string' && z) {
    if (z.length > MAX_Z_B64) {
      return fail('TOO_LARGE', `备份压缩后 ${Math.ceil(z.length / 1024)}KB，超出上限 ${Math.floor(MAX_Z_B64 / 1024)}KB`)
    }
    let buf
    try { buf = zlib.gunzipSync(Buffer.from(z, 'base64')) } catch (e) { return fail('BAD_JSON', '备份数据解压失败') }
    size = buf.length
    if (size > MAX_RAW_BYTES) {
      return fail('TOO_LARGE', `备份数据 ${Math.ceil(size / 1024)}KB，超出快照上限 ${MAX_RAW_BYTES / 1024 / 1024}MB`)
    }
    text = buf.toString('utf8')
    storeZ = z
  } else if (typeof legacy === 'string' && legacy) {
    size = Buffer.byteLength(legacy, 'utf8')
    if (size > MAX_BYTES) {
      return fail('TOO_LARGE', `备份数据 ${Math.ceil(size / 1024)}KB，超出快照上限 ${Math.floor(MAX_BYTES / 1024)}KB`)
    }
    text = legacy
  } else {
    return fail('EMPTY', '备份内容为空')
  }
  let data
  try { data = JSON.parse(text) } catch (e) { return fail('BAD_JSON', '备份数据格式错误') }
  if (!Array.isArray(data.children) || !data.children.length) return fail('BAD_FORMAT', '备份缺少孩子数据')
  const childCount = data.children.length
  const recordCount = data.children.reduce(
    (n, c) => n + (Array.isArray(c.checkin_records) ? c.checkin_records.length : 0), 0)
  const now = Date.now()
  const exist = await db.collection(cols.backups).where({ openid }).orderBy('updatedAt', 'desc').limit(1).get()
  const baseData = { size, childCount, recordCount, updatedAt: now }
  const updateData = storeZ
    ? Object.assign({ payload_z: storeZ, size_z: Buffer.byteLength(storeZ, 'utf8'), payload: _.remove() }, baseData)
    : Object.assign({ payload: legacy, payload_z: _.remove(), size_z: _.remove() }, baseData)
  if (exist.data.length) {
    const prev = exist.data[0]
    const sameContent = prev.size === size && prev.childCount === childCount && prev.recordCount === recordCount
    if (now - prev.updatedAt < DEDUP_MS && sameContent) return ok({ deduped: true, updatedAt: prev.updatedAt })
    const gate = await consumeBackupCredit(openid, !!(event && event.free_fallback), cols.ent)
    if (!gate.ok) return gate
    await db.collection(cols.backups).doc(prev._id).update({ data: updateData })
    return ok({ updatedAt: now })
  }
  const gate = await consumeBackupCredit(openid, !!(event && event.free_fallback), cols.ent)
  if (!gate.ok) return gate
  const addData = storeZ
    ? Object.assign({ openid, payload_z: storeZ, size_z: Buffer.byteLength(storeZ, 'utf8') }, baseData)
    : Object.assign({ openid, payload: legacy }, baseData)
  await db.collection(cols.backups).add({ data: addData })
  return ok({ updatedAt: now })
}

function _bjDate(now) { return new Date(now + 8 * 3600 * 1000).toISOString().slice(0, 10) }
function _isMember(ent) {
  return !!(ent && ent.membership && (!ent.membership.expireAt || ent.membership.expireAt > Date.now()))
}
async function _loadEnt(openid, entCol) {
  let q
  try {
    q = await db.collection(entCol).where({ openid }).limit(1).get()
  } catch (e) {
    console.error(`[entitlements] 集合查询失败（检查云端是否已建 ${entCol} 集合）`, e && e.message)
    try {
      if (typeof db.createCollection === 'function') await db.createCollection(entCol)
    } catch (e2) {
      console.error('[entitlements] 自动创建集合失败', e2 && e2.message)
    }
    q = await db.collection(entCol).where({ openid }).limit(1).get()
  }
  if (q.data.length) return await _giftCredits(q.data[0], entCol)
  try {
    await db.collection(entCol).add({
      data: { openid, credits: 1, gifted: true, dailyDate: '', dailyEarned: 0, freeDate: '', freeUsed: 0, membership: null, updatedAt: Date.now() }
    })
  } catch (e) {  }
  const q2 = await db.collection(entCol).where({ openid }).limit(1).get()
  return q2.data[0] || null
}

// 已存在的老用户用条件更新领取首次额度，避免并发重复赠送。
async function _giftCredits(ent, entCol) {
  if (!ent || ent.gifted === true) return ent
  const res = await db.collection(entCol).where({ openid: ent.openid, gifted: _.neq(true) })
    .update({ data: { credits: _.inc(1), gifted: true, updatedAt: Date.now() } })
  if (!(res.stats && res.stats.updated > 0)) return ent
  const q = await db.collection(entCol).where({ openid: ent.openid }).limit(1).get()
  return (q.data && q.data[0]) || ent
}

// 仅上传消耗备份权益。广告不可用时的免费放行走独立日限额，日期按北京时间计算。
async function consumeBackupCredit(openid, freeFallback, entCol) {
  const ent = await _loadEnt(openid, entCol)
  if (_isMember(ent)) return ok()
  if (freeFallback) {
    if (await _grantFreeFallback(openid, entCol)) return ok({ free: true })
    return fail('NEED_ENTITLEMENT', '今日免费备份次数已用完，看一段视频即可继续')
  }
  const res = await db.collection(entCol).where({ openid, credits: _.gte(1) })
    .update({ data: { credits: _.inc(-1), updatedAt: Date.now() } })
  if (res.stats && res.stats.updated > 0) return ok()
  return fail('NEED_ENTITLEMENT', '看一段视频或开通会员后可备份到云端')
}
async function _grantFreeFallback(openid, entCol) {
  const today = _bjDate(Date.now())
  await db.collection(entCol).where({ openid, freeDate: _.neq(today) })
    .update({ data: { freeDate: today, freeUsed: 0 } })
  const res = await db.collection(entCol).where({ openid, freeDate: today, freeUsed: _.lt(DAILY_FREE_LIMIT) })
    .update({ data: { freeUsed: _.inc(1), updatedAt: Date.now() } })
  return !!(res.stats && res.stats.updated > 0)
}
async function handleEntitlement(openid, cols) {
  const ent = await _loadEnt(openid, cols.ent)
  const today = _bjDate(Date.now())
  const dailyEarned = ent && ent.dailyDate === today ? (ent.dailyEarned | 0) : 0
  return ok({
    member: _isMember(ent), credits: ent ? Math.max(0, ent.credits | 0) : 0, dailyEarned,
    dailyLimit: DAILY_AD_LIMIT
  })
}

async function handleUnlock(openid, cols) {
  const today = _bjDate(Date.now())
  await _loadEnt(openid, cols.ent)
  await db.collection(cols.ent).where({ openid, dailyDate: _.neq(today) })
    .update({ data: { dailyDate: today, dailyEarned: 0 } })
  const res = await db.collection(cols.ent).where({ openid, dailyDate: today, dailyEarned: _.lt(DAILY_AD_LIMIT) })
    .update({ data: { dailyEarned: _.inc(1), credits: _.inc(1), updatedAt: Date.now() } })
  if (!res.stats || res.stats.updated === 0) {
    return fail('DAILY_LIMIT', `今日看视频获得的次数已达上限（${DAILY_AD_LIMIT} 次），明天再来`)
  }
  const ent = await _loadEnt(openid, cols.ent)
  return ok({
    member: _isMember(ent), credits: ent ? Math.max(0, ent.credits | 0) : 1,
    dailyEarned: ent && ent.dailyDate === today ? (ent.dailyEarned | 0) : 1, dailyLimit: DAILY_AD_LIMIT
  })
}
const FUNNEL_EVENTS = [
  'offer_show', 'offer_ad', 'offer_buy', 'offer_cancel', 'offer_direct_ad', 'offer_skip_full', 'ad_broken',
  'ad_ended', 'ad_unlock_fail', 'ad_unavailable', 'free_fallback', 'retry_ok'
]
async function handleTrack(openid, event, cols) {
  const ev = event && event.event
  if (FUNNEL_EVENTS.indexOf(ev) < 0) return ok()
  try {
    await db.collection(cols.funnel).add({
      data: { openid, event: ev, date: _bjDate(Date.now()), createdAt: Date.now() }
    })
  } catch (e) {
    console.error('[ad_funnel] 埋点写入失败', ev, e && e.message)
    try {
      if (typeof db.createCollection === 'function') await db.createCollection(cols.funnel)
    } catch (e2) {
      console.error('[ad_funnel] 自动创建集合失败（需控制台预建）', e2 && e2.message)
    }
  }
  return ok()
}

function _hmacHex(key, msg) { return crypto.createHmac('sha256', key).update(msg, 'utf8').digest('hex') }
function _payAppKey(payEnv) {
  const key = payEnv === 1 ? PAY_APP_KEY_SANDBOX : PAY_APP_KEY_PROD
  if (!key) throw new Error('PAY_APP_KEY 未配置（env=' + payEnv + '）')
  return key
}
const WX_APP_SECRET = process.env.WX_APP_SECRET || ''
function _code2Session(loginCode) {
  const appid = (cloud.getWXContext() && cloud.getWXContext().APPID) || ''
  if (!WX_APP_SECRET) return Promise.reject(new Error('WX_APP_SECRET 未配置'))
  if (!appid) return Promise.reject(new Error('APPID 获取失败'))
  const url = 'https://api.weixin.qq.com/sns/jscode2session?appid=' + appid
    + '&secret=' + WX_APP_SECRET + '&js_code=' + loginCode
    + '&grant_type=authorization_code'
  return new Promise((resolve, reject) => {
    const req = https.get(url, (res) => {
      let buf = ''
      res.on('data', (c) => { buf += c })
      res.on('end', () => {
        try { resolve(JSON.parse(buf)) } catch (e) { reject(new Error('响应解析失败: ' + buf.slice(0, 80))) }
      })
    })
    req.on('error', reject)
    req.setTimeout(8000, () => { req.destroy(new Error('jscode2session 请求超时')) })
  })
}

// 订单先落库，再返回虚拟支付签名。商品与价格取自服务端配置，最终发货由 payNotify 处理。
async function handleCreateOrder(openid, event, cols) {
  const skuId = event && event.product_id, sku = PAY_SKUS[skuId]
  if (!sku) return fail('BAD_SKU', '商品不存在')
  const loginCode = event && event.login_code
  if (!loginCode) return fail('NO_LOGIN_CODE', '登录态缺失，请重试')
  const payEnv = cols.dev ? 1 : PAY_ENV
  let sessionKey = ''
  try {
    const sess = await _code2Session(loginCode)
    if (sess && sess.errcode) return fail('LOGIN_EXPIRED', '登录态获取失败[errCode:' + sess.errcode + ']')
    sessionKey = (sess && sess.session_key) || ''
    if (sess && sess.openid && sess.openid !== openid) return fail('LOGIN_EXPIRED', '登录态校验失败[openid不匹配]')
  } catch (e) {
    console.error('code2Session 失败', e)
    return fail('LOGIN_EXPIRED', '登录态获取失败[' + String((e && e.message) || e || '未知错误').slice(0, 60) + ']')
  }
  if (!sessionKey) return fail('LOGIN_EXPIRED', '登录态获取失败[session_key为空]')
  const outTradeNo = ('VP' + Date.now().toString(36) + Math.random().toString(36).slice(2, 6)).toUpperCase()
  const now = Date.now()
  await db.collection(cols.vp).add({
    data: {
      openid, outTradeNo, productId: skuId, skuType: sku.type, title: sku.title, pricePaid: sku.price,
      env: payEnv, envTag: cols.dev ? 'dev' : '', status: 'pending', createdAt: now
    }
  })
  const signData = JSON.stringify({
    buyQuantity: 1, env: payEnv, offerId: PAY_OFFER_ID, currencyType: 'CNY', productId: skuId,
    goodsPrice: sku.price, outTradeNo, attach: skuId
  })
  return ok({
    signData, paySig: _hmacHex(_payAppKey(payEnv), 'requestVirtualPayment&' + signData),
    signature: _hmacHex(sessionKey, signData), mode: 'short_series_goods', outTradeNo, title: sku.title,
    price: sku.price
  })
}

function _normalizeCode(raw) { return String(raw || '').toUpperCase().replace(/[\s-]/g, '') }

// 通过 unused 条件原子核销邀请码。若权益写入失败则尝试回滚，已是永久会员时不核销。
async function handleRedeem(openid, event, cols) {
  const code = _normalizeCode(event && event.code)
  if (code.length < 8 || code.length > 32) return fail('BAD_CODE', '请输入正确的邀请码')
  const ent = await _loadEnt(openid, cols.ent)
  const m = ent && ent.membership
  if (m && m.type === 'lifetime' && (!m.expireAt || m.expireAt > Date.now())) {
    return fail('ALREADY_LIFETIME', '你已是永久会员，无需兑换。邀请码未消耗，可转赠他人')
  }
  const now = Date.now()
  const burn = await db.collection(cols.redeem).where({ code, status: 'unused' })
    .update({ data: { status: 'used', usedBy: openid, usedAt: now } })
  if (!burn.stats || burn.stats.updated === 0) return fail('BAD_CODE', '邀请码无效或已被使用')
  const membership = {
    type: 'lifetime', expireAt: null, sku: 'redeem_lifetime', pricePaid: 0, paidAt: now, source: 'redeem',
    code
  }
  try {
    if (ent && ent._id) {
      await db.collection(cols.ent).doc(ent._id).set({
        data: {
          openid: ent.openid, credits: ent.credits || 0, gifted: true, dailyDate: ent.dailyDate || '',
          dailyEarned: ent.dailyEarned || 0, freeDate: ent.freeDate || '', freeUsed: ent.freeUsed || 0,
          membership, updatedAt: Date.now()
        }
      })
    } else {
      await db.collection(cols.ent).add({
        data: {
          openid, credits: 1, gifted: true, dailyDate: '', dailyEarned: 0,
          freeDate: '', freeUsed: 0, membership, updatedAt: Date.now()
        }
      })
    }
  } catch (e) {
    console.error('redeem 写权益失败，回滚核销', code, e)
    await db.collection(cols.redeem).where({ code, status: 'used', usedBy: openid })
      .update({ data: { status: 'unused', usedBy: _.remove(), usedAt: _.remove() } })
    throw e
  }
  console.log('redeem 已开通', code, '->', openid)
  return ok({ member: true })
}
