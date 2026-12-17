// 独立部署的开发与体验环境。固定使用 *_dev 集合和沙箱支付，开发开关仅存在于此函数。
const cloud = require('wx-server-sdk')
const zlib = require('zlib')
const crypto = require('crypto')
const https = require('https')
cloud.init({ env: cloud.DYNAMIC_CURRENT_ENV })
const db = cloud.database(), _ = db.command
const COL = 'cloud_backups_dev', ENT_COL = 'entitlements_dev'
const REDEEM_COL = 'redeem_codes_dev', FUNNEL_COL = 'ad_funnel_dev'
const VP_COL = 'vp_orders_dev', MAX_BYTES = 500 * 1024
const MAX_RAW_BYTES = 2 * 1024 * 1024, MAX_Z_B64 = 380 * 1024
const DEDUP_MS = 10 * 60 * 1000, DAILY_AD_LIMIT = 5
const DAILY_FREE_LIMIT = 2, PAY_OFFER_ID = '1450675891'
const PAY_ENV = 1
const PAY_APP_KEY_SANDBOX = 'oW9kZ51eW4KQqG0m63e5e2wunXp6ml0Q'
const PAY_SKUS = { member_lifetime: { title: '永久会员', price: 990, type: 'lifetime' } }
function ok(data) { return Object.assign({ ok: true }, data || {}) }
function fail(code, message) { return { ok: false, code, message } }

// 仅使用微信上下文中的 OPENID。数据库集合限制客户端直读直写，部署时配置 WX_APP_SECRET。
exports.main = async (event) => {
  const { OPENID } = cloud.getWXContext()
  if (!OPENID) return fail('NO_AUTH', '无法获取用户身份')
  const action = event && event.action
  try {
    if (action === 'get') return await handleGet(OPENID)
    if (action === 'put') return await handlePut(OPENID, event)
    if (action === 'delete') return await handleDelete(OPENID)
    if (action === 'entitlement') return await handleEntitlement(OPENID)
    if (action === 'unlock') return await handleUnlock(OPENID)
    if (action === 'createOrder') return await handleCreateOrder(OPENID, event)
    if (action === 'redeem') return await handleRedeem(OPENID, event)
    if (action === 'track') return await handleTrack(OPENID, event)
    if (action === 'devSetMember') return await handleDevSetMember(OPENID, event)
    return fail('BAD_ACTION', '未知操作')
  } catch (e) {
    console.error('cloudBackup_dev error', e)
    return fail('SERVER_ERROR', '云端服务异常，请稍后再试')
  }
}
async function handleGet(openid) {
  const res = await db.collection(COL).where({ openid }).orderBy('updatedAt', 'desc').limit(1).get()
  if (!res.data.length) return ok({ empty: true })
  const doc = res.data[0]
  return ok({
    payload_z: doc.payload_z || '',
    payload: doc.payload || '',
    meta: { updatedAt: doc.updatedAt, size: doc.size, childCount: doc.childCount, recordCount: doc.recordCount }
  })
}

async function handleDelete(openid) {
  const res = await db.collection(COL).where({ openid }).remove()
  return ok({ removed: (res.stats && res.stats.removed) || 0 })
}

// 校验并解压快照后再计算统计。相同内容短时间内去重，在扣除备份额度前返回。
async function handlePut(openid, event) {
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
  const exist = await db.collection(COL).where({ openid }).orderBy('updatedAt', 'desc').limit(1).get()
  const baseData = { size, childCount, recordCount, updatedAt: now }
  const updateData = storeZ
    ? Object.assign({ payload_z: storeZ, size_z: Buffer.byteLength(storeZ, 'utf8'), payload: _.remove() }, baseData)
    : Object.assign({ payload: legacy, payload_z: _.remove(), size_z: _.remove() }, baseData)
  if (exist.data.length) {
    const prev = exist.data[0]
    const sameContent = prev.size === size && prev.childCount === childCount && prev.recordCount === recordCount
    if (now - prev.updatedAt < DEDUP_MS && sameContent) return ok({ deduped: true, updatedAt: prev.updatedAt })
    const gate = await consumeBackupCredit(openid, !!(event && event.free_fallback), ENT_COL)
    if (!gate.ok) return gate
    await db.collection(COL).doc(prev._id).update({ data: updateData })
    return ok({ updatedAt: now })
  }
  const gate = await consumeBackupCredit(openid, !!(event && event.free_fallback), ENT_COL)
  if (!gate.ok) return gate
  const addData = storeZ
    ? Object.assign({ openid, payload_z: storeZ, size_z: Buffer.byteLength(storeZ, 'utf8') }, baseData)
    : Object.assign({ openid, payload: legacy }, baseData)
  await db.collection(COL).add({ data: addData })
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
    console.error(`[entitlements_dev] 集合查询失败（检查云端是否已建 ${entCol} 集合）`, e && e.message)
    try {
      if (typeof db.createCollection === 'function') await db.createCollection(entCol)
    } catch (e2) {
      console.error('[entitlements_dev] 自动创建集合失败', e2 && e2.message)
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
async function handleEntitlement(openid) {
  const ent = await _loadEnt(openid, ENT_COL)
  const today = _bjDate(Date.now())
  const dailyEarned = ent && ent.dailyDate === today ? (ent.dailyEarned | 0) : 0
  return ok({
    member: _isMember(ent), credits: ent ? Math.max(0, ent.credits | 0) : 0, dailyEarned,
    dailyLimit: DAILY_AD_LIMIT
  })
}

async function handleDevSetMember(openid, event) {
  const on = !!(event && event.member)
  try {
    const ent = await _loadEnt(openid, ENT_COL)
    if (!ent || !ent._id) return fail('NO_DOC', '权益文档不存在，无法切换')
    const membership = on ? { type: 'lifetime', expireAt: null, sku: 'dev_lifetime', pricePaid: 0 } : null
    await db.collection(ENT_COL).doc(ent._id).set({
      data: {
        openid: ent.openid || openid, credits: ent.credits || 0, gifted: !!ent.gifted,
        dailyDate: ent.dailyDate || '', dailyEarned: ent.dailyEarned || 0, freeDate: ent.freeDate || '',
        freeUsed: ent.freeUsed || 0, membership, updatedAt: Date.now()
      }
    })
    return ok({ member: on })
  } catch (e) {
    console.error('[devSetMember] 写入失败', e)
    return fail('DEV_SET_FAIL', (e && (e.errMsg || e.message)) || '写入 entitlements_dev 失败')
  }
}
async function handleUnlock(openid) {
  const today = _bjDate(Date.now())
  await _loadEnt(openid, ENT_COL)
  await db.collection(ENT_COL).where({ openid, dailyDate: _.neq(today) })
    .update({ data: { dailyDate: today, dailyEarned: 0 } })
  const res = await db.collection(ENT_COL).where({ openid, dailyDate: today, dailyEarned: _.lt(DAILY_AD_LIMIT) })
    .update({ data: { dailyEarned: _.inc(1), credits: _.inc(1), updatedAt: Date.now() } })
  if (!res.stats || res.stats.updated === 0) {
    return fail('DAILY_LIMIT', `今日看视频获得的次数已达上限（${DAILY_AD_LIMIT} 次），明天再来`)
  }
  const ent = await _loadEnt(openid, ENT_COL)
  return ok({
    member: _isMember(ent), credits: ent ? Math.max(0, ent.credits | 0) : 1,
    dailyEarned: ent && ent.dailyDate === today ? (ent.dailyEarned | 0) : 1, dailyLimit: DAILY_AD_LIMIT
  })
}

const FUNNEL_EVENTS = [
  'offer_show', 'offer_ad', 'offer_buy', 'offer_cancel', 'offer_direct_ad', 'offer_skip_full', 'ad_broken',
  'ad_ended', 'ad_unlock_fail', 'ad_unavailable', 'free_fallback', 'retry_ok'
]
async function handleTrack(openid, event) {
  const ev = event && event.event
  if (FUNNEL_EVENTS.indexOf(ev) < 0) return ok()
  try {
    await db.collection(FUNNEL_COL).add({
      data: { openid, event: ev, date: _bjDate(Date.now()), createdAt: Date.now() }
    })
  } catch (e) {
    console.error('[ad_funnel_dev] 埋点写入失败', ev, e && e.message)
    try {
      if (typeof db.createCollection === 'function') await db.createCollection(FUNNEL_COL)
    } catch (e2) {
      console.error('[ad_funnel_dev] 自动创建集合失败（需控制台预建）', e2 && e2.message)
    }
  }
  return ok()
}
function _hmacHex(key, msg) { return crypto.createHmac('sha256', key).update(msg, 'utf8').digest('hex') }
function _payAppKey(payEnv) {
  const key = payEnv === 1 ? PAY_APP_KEY_SANDBOX : ''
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
async function handleCreateOrder(openid, event) {
  const skuId = event && event.product_id, sku = PAY_SKUS[skuId]
  if (!sku) return fail('BAD_SKU', '商品不存在')
  const loginCode = event && event.login_code
  if (!loginCode) return fail('NO_LOGIN_CODE', '登录态缺失，请重试')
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
  await db.collection(VP_COL).add({
    data: {
      openid, outTradeNo, productId: skuId, skuType: sku.type, title: sku.title, pricePaid: sku.price,
      env: PAY_ENV, envTag: 'dev', status: 'pending', createdAt: now
    }
  })
  const signData = JSON.stringify({
    buyQuantity: 1, env: PAY_ENV, offerId: PAY_OFFER_ID, currencyType: 'CNY', productId: skuId,
    goodsPrice: sku.price, outTradeNo, attach: skuId
  })
  return ok({
    signData, paySig: _hmacHex(_payAppKey(PAY_ENV), 'requestVirtualPayment&' + signData),
    signature: _hmacHex(sessionKey, signData), mode: 'short_series_goods', outTradeNo, title: sku.title,
    price: sku.price
  })
}

function _normalizeCode(raw) { return String(raw || '').toUpperCase().replace(/[\s-]/g, '') }

// 通过 unused 条件原子核销邀请码。若权益写入失败则尝试回滚，已是永久会员时不核销。
async function handleRedeem(openid, event) {
  const code = _normalizeCode(event && event.code)
  if (code.length < 8 || code.length > 32) return fail('BAD_CODE', '请输入正确的邀请码')
  const ent = await _loadEnt(openid, ENT_COL)
  const m = ent && ent.membership
  if (m && m.type === 'lifetime' && (!m.expireAt || m.expireAt > Date.now())) {
    return fail('ALREADY_LIFETIME', '你已是永久会员，无需兑换。邀请码未消耗，可转赠他人')
  }
  const now = Date.now()
  const burn = await db.collection(REDEEM_COL).where({ code, status: 'unused' })
    .update({ data: { status: 'used', usedBy: openid, usedAt: now } })
  if (!burn.stats || burn.stats.updated === 0) return fail('BAD_CODE', '邀请码无效或已被使用')
  const membership = {
    type: 'lifetime', expireAt: null, sku: 'redeem_lifetime', pricePaid: 0, paidAt: now, source: 'redeem',
    code
  }
  try {
    if (ent && ent._id) {
      await db.collection(ENT_COL).doc(ent._id).set({
        data: {
          openid: ent.openid, credits: ent.credits || 0, gifted: true, dailyDate: ent.dailyDate || '',
          dailyEarned: ent.dailyEarned || 0, freeDate: ent.freeDate || '', freeUsed: ent.freeUsed || 0,
          membership, updatedAt: Date.now()
        }
      })
    } else {
      await db.collection(ENT_COL).add({
        data: {
          openid, credits: 1, gifted: true, dailyDate: '', dailyEarned: 0,
          freeDate: '', freeUsed: 0, membership, updatedAt: Date.now()
        }
      })
    }
  } catch (e) {
    console.error('redeem 写权益失败，回滚核销', code, e)
    await db.collection(REDEEM_COL).where({ code, status: 'used', usedBy: openid })
      .update({ data: { status: 'unused', usedBy: _.remove(), usedAt: _.remove() } })
    throw e
  }
  console.log('redeem 已开通', code, '->', openid)
  return ok({ member: true })
}
