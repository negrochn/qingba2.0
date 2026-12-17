const backup = require('./backup.js')
const pako = require('./pako.min.js')
const timeText = require('./timeText.js')
const storage = require('./storage.js')
const dataChanged = require('./dataChanged.js')
function _funcName() { return storage.envTag() ? 'cloudBackup_dev' : 'cloudBackup' }
const AD_UNIT_ID = 'adunit-78cec41c9a325278'
const STATE_KEY = 'qingba_cloud_backup_state'
const ENT_CACHE_KEY = 'qingba_ent_cache', ENT_CACHE_TTL = 10 * 60 * 1000
const SKIP_ASK_KEY = 'qingba_unlock_skip_ask'
const SKIP_ASK_MS = 7 * 24 * 60 * 60 * 1000

// 开发版和体验版固定调用 cloudBackup_dev。线上云函数只接收正式版新客户端请求。
function request(data, success, fail) {
  wx.cloud.callFunction({ name: _funcName(), data, success: res => success(res && res.result), fail })
}
function finish(hooks, result) {
  if (hooks.onDone) hooks.onDone(result)
}
function reject(hooks, title) {
  wx.showToast({ title, icon: 'none' })
  finish(hooks, { ok: false })
}
function failLater(hooks, title) {
  _toastAfterLoading(title)
  finish(hooks, { ok: false })
}

// 微信的 loading 和 toast 共用浮层，关闭后稍等再提示。
function _toastAfterLoading(title, icon) { setTimeout(() => { wx.showToast({ title, icon: icon || 'none' }) }, 150) }
function _track(event) {
  if (!isCloudAvailable()) return
  try {
    wx.cloud.callFunction({ name: _funcName(), data: { action: 'track', event } }).catch(() => {})
  } catch (e) {  }
}
function snapshotInfo(json) {
  const children = JSON.parse(json).children
  const list = Array.isArray(children) ? children : []
  const recordCount = list.reduce((n, c) => n + (Array.isArray(c.checkin_records) ? c.checkin_records.length : 0), 0)
  return { childCount: list.length, recordCount }
}
function _riskText(recordCount) {
  const st = getCachedState()
  if (!st || !st.updatedAt) {
    return recordCount > 0
      ? `已积累 ${recordCount} 条打卡记录，仅保存在这台手机，换手机或清理微信缓存可能丢失且无法找回`
      : '打卡数据仅保存在这台手机，换手机或清理微信缓存可能丢失且无法找回'
  }
  const delta = recordCount - (st.recordCount | 0)
  return delta > 0
    ? `上次备份是${timeText.formatSmart(st.updatedAt)}，之后新积累的 ${delta} 条打卡记录仅保存在这台手机，建议尽快更新云端快照`
    : `上次备份是${timeText.formatSmart(st.updatedAt)}，此后的打卡变动尚未备份到云端，建议尽快更新快照`
}
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

// 云端快照是 gzip 字节的 base64，解码时保留末尾的填充符。
function _u8ToBase64(u8) {
  let out = ''
  const len = u8.length
  for (let i = 0; i < len; i += 3) {
    const b1 = u8[i], hasB2 = i + 1 < len, hasB3 = i + 2 < len
    const b2 = hasB2 ? u8[i + 1] : 0
    const b3 = hasB3 ? u8[i + 2] : 0
    out += B64_CHARS[b1 >> 2] +
      B64_CHARS[((b1 & 3) << 4) | (b2 >> 4)] +
      (hasB2 ? B64_CHARS[((b2 & 15) << 2) | (b3 >> 6)] : '=') +
      (hasB3 ? B64_CHARS[b3 & 63] : '=')
  }
  return out
}
function _base64ToU8(b64) {
  const clean = String(b64).replace(/\s+/g, '')
  const len = clean.length
  const out = new Uint8Array(len ? Math.floor(len * 3 / 4) : 0)
  let p = 0
  for (let i = 0; i + 3 < len; i += 4) {
    const e1 = B64_CHARS.indexOf(clean[i])
    const e2 = B64_CHARS.indexOf(clean[i + 1])
    const c3 = clean[i + 2], c4 = clean[i + 3]
    const e3 = c3 && c3 !== '=' ? B64_CHARS.indexOf(c3) : 0
    const e4 = c4 && c4 !== '=' ? B64_CHARS.indexOf(c4) : 0
    out[p++] = (e1 << 2) | (e2 >> 4)
    if (c3 !== '=') out[p++] = ((e2 & 15) << 4) | (e3 >> 2)
    if (c4 !== '=') out[p++] = ((e3 & 3) << 6) | e4
  }
  return out.subarray(0, p)
}

function isCloudAvailable() {
  return typeof wx !== 'undefined' && !!wx.cloud && typeof wx.cloud.callFunction === 'function'
}
function getCachedState() { return storage.get(STATE_KEY) || null }
function getStateText() {
  const s = getCachedState()
  if (!s || !s.updatedAt) return ''
  return `${timeText.formatSmart(s.updatedAt)} · ${s.childCount}孩${s.recordCount}条`
}
function getStateTime() {
  const s = getCachedState()
  if (!s || !s.updatedAt) return ''
  return timeText.formatSmart(s.updatedAt)
}
function getStateSize() {
  const s = getCachedState()
  if (!s || !s.updatedAt) return ''
  return `${s.childCount}孩${s.recordCount}条`
}
function query(data, callback, accept) {
  const done = result => { if (typeof callback === 'function') callback(result) }
  const fail = () => done({ ok: false })
  if (!isCloudAvailable()) return fail()
  request(data, r => done(accept(r)), fail)
}

// 拉取失败保留本地缓存，明确返回 empty 时才清除旧状态。
function refreshCloudState(callback) {
  query({ action: 'get' }, callback, r => {
    if (r && r.ok && !r.empty && r.meta) {
      const { updatedAt, childCount, recordCount } = r.meta
      storage.set(STATE_KEY, { updatedAt, childCount, recordCount })
    } else if (r && r.ok && r.empty) _clearState()
    return { ok: !!r, empty: !!(r && r.empty) }
  })
}

// 云端只留最近一次快照。手动备份空数据需要确认，自动备份则直接跳过。
function uploadToCloud(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) return reject(hooks, '云服务不可用')
  let json = ''
  try {
    json = backup.collectBackupJson()
  } catch (e) {
    console.error('生成云端快照失败', e)
    wx.showToast({ title: '备份失败', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }
  console.log('[云备份] 快照大小（字符数口径）', Math.round(json.length / 1024), 'KB')
  if (_isEmptySnapshot(json)) {
    const hasCloud = !!getCachedState()
    wx.showModal({
      title: '本机没有打卡记录',
      content: hasCloud ? '继续备份会用空数据覆盖云端已有的快照（云端仅保留 1 份）。想找回数据请先「从云端恢复」。确定继续备份吗？' : '当前将备份一份不含打卡记录的空数据，确定继续吗？',
      confirmText: '继续备份',
      confirmColor: '#FA5151',
      success: (r) => {
        if (r.confirm) _doUpload(json, hooks)
        else if (hooks.onDone) hooks.onDone({ ok: false })
      }
    })
    return
  }
  _doUpload(json, hooks)
}

function _isEmptySnapshot(json) {
  try { return snapshotInfo(json).recordCount === 0 } catch (e) { return false }
}
function _doUpload(json, hooks, retried, freeFallback) {
  let payloadZ = ''
  try {
    payloadZ = _u8ToBase64(pako.gzip(json))
  } catch (e) {
    console.error('云端快照压缩失败', e)
    wx.hideLoading()
    _toastAfterLoading('备份失败')
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }
  console.log('[云备份] 压缩后', Math.round(payloadZ.length / 1024), 'KB（base64 口径）')
  wx.showLoading({ title: '备份上传中...', mask: true })
  const data = { action: 'put', payload_z: payloadZ }
  if (freeFallback) data.free_fallback = true
  request(data, r => {
    wx.hideLoading()
    if (r && r.ok) {
      if (retried) _track('retry_ok')
      _saveStateFromPayload(json, r.updatedAt || Date.now())
      _toastAfterLoading(r.deduped ? '已是最新' : '已备份到云端', 'success')
      return finish(hooks, { ok: true })
    }
    if (r && r.code === 'NEED_ENTITLEMENT' && !retried) return _offerAdUnlock(json, hooks)
    failLater(hooks, (r && r.message) || '备份失败')
  }, err => {
    wx.hideLoading()
    console.error('云端上传失败', err)
    failLater(hooks, '网络异常，上传失败')
  })
}

// 主动选择看视频后七天免确认，完播续期，中断不清除偏好。
function _markSkipAsk() { storage.set(SKIP_ASK_KEY, { at: Date.now() }) }
function _inSkipAskWindow() {
  const s = storage.get(SKIP_ASK_KEY)
  return !!(s && s.at && Date.now() - s.at < SKIP_ASK_MS)
}
function _offerAdUnlock(json, hooks) {
  const cancelled = () => finish(hooks, { ok: false, cancelled: true })
  const showAd = () => _runRewardedAd({
    onRewarded: () => _doUpload(json, hooks, 1),
    onBroken: () => finish(hooks, { ok: false }),
    onUnavailable: () => _offerFreeFallback(json, hooks)
  })
  const ent = _inSkipAskWindow() && getCachedEntitlement()
  if (ent) {
    if (ent.dailyLimit > 0 && ent.dailyEarned >= ent.dailyLimit) {
      _track('offer_skip_full')
      wx.showToast({ title: '今日解锁次数已用完', icon: 'none' })
      return cancelled()
    }
    _track('offer_direct_ad')
    return showAd()
  }
  function choose(choice) {
    if (choice !== 'ad') {
      _track(choice === 'buy' ? 'offer_buy' : 'offer_cancel')
      return cancelled()
    }
    _track('offer_ad')
    _markSkipAsk()
    showAd()
  }
  let recordCount = 0
  try { recordCount = snapshotInfo(json).recordCount } catch (e) {}
  const riskText = _riskText(recordCount)
  _track('offer_show')
  if (typeof hooks.onNeedUnlock === 'function') return hooks.onNeedUnlock(choose, { recordCount, riskText })
  wx.showModal({
    title: '解锁云备份', content: riskText + '。看一段短视频即可免费备份到云端；开通会员不限次。',
    confirmText: '看视频', cancelText: '暂不',
    success: r => choose(r.confirm ? 'ad' : 'cancel'),
    fail: () => reject(hooks, '弹窗调起失败，请重试')
  })
}

function _offerFreeFallback(json, hooks) {
  wx.showModal({
    title: '广告加载失败',
    content: '广告暂时无法播放，本次备份免费放行，不影响正常使用。',
    confirmText: '继续备份',
    cancelText: '暂不',
    success: (r) => {
      if (r.confirm) {
        _track('free_fallback')
        _doUpload(json, hooks, 1, true)
      }
      else if (hooks.onDone) hooks.onDone({ ok: false, cancelled: true })
    },
    fail: (err) => {
      console.error('免费放行弹窗失败', err)
      wx.showToast({ title: '弹窗调起失败，请重试', icon: 'none' })
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}
let _rewardedAd = null

// 每次展示单独绑定关闭事件，结束后解绑。完整观看且云端登记成功才重试上传。
function _runRewardedAd(hooks) {
  function unavailable() {
    _track('ad_unavailable')
    hooks.onUnavailable()
  }
  if (!isCloudAvailable() || typeof wx.createRewardedVideoAd !== 'function') return unavailable()
  if (!_rewardedAd) {
    _rewardedAd = wx.createRewardedVideoAd({ adUnitId: AD_UNIT_ID })
    _rewardedAd.onError(err => console.error('激励视频异常', err))
  }
  const ad = _rewardedAd
  function fail(message) {
    wx.hideLoading()
    _track('ad_unlock_fail')
    _toastAfterLoading(message)
    hooks.onBroken()
  }
  function onClose(res) {
    ad.offClose(onClose)
    if (res && res.isEnded === false) {
      _track('ad_broken')
      wx.showToast({ title: '需完整观看视频才能解锁', icon: 'none' })
      return hooks.onBroken()
    }
    wx.showLoading({ title: '解锁中...', mask: true })
    request({ action: 'unlock' }, r => {
      if (!r || !r.ok) return fail((r && r.message) || '解锁失败')
      _track('ad_ended')
      _markSkipAsk()
      wx.showLoading({ title: '备份上传中...', mask: true })
      hooks.onRewarded(r)
    }, () => fail('网络异常，解锁失败'))
  }
  ad.onClose(onClose)
  ad.show().catch(() => {
    ad.load().then(() => ad.show()).catch(err => {
      console.error('激励视频拉起失败', err)
      ad.offClose(onClose)
      unavailable()
    })
  })
}

function entitlementFields(r) {
  return { member: !!r.member, credits: r.credits | 0, dailyEarned: r.dailyEarned | 0, dailyLimit: r.dailyLimit | 0 }
}
function getEntitlement(callback) {
  query({ action: 'entitlement' }, callback, r => {
    if (!r || !r.ok) return { ok: false }
    const fields = entitlementFields(r)
    storage.set(ENT_CACHE_KEY, { t: Date.now(), ...fields })
    return { ok: true, ...fields }
  })
}

// 会员缓存仅用于首屏和自动备份预判，实际备份权限由服务端决定。
function getCachedEntitlement() {
  const c = storage.get(ENT_CACHE_KEY)
  if (!c || !c.t || Date.now() - c.t >= ENT_CACHE_TTL || typeof c.member !== 'boolean') return null
  return { ok: true, ...entitlementFields(c) }
}
function warmupEntitlement() { getEntitlement() }

// 仅开发云函数支持测试会员开关，正式环境直接返回。
function devSetMember(member, callback) {
  const done = (r) => { if (typeof callback === 'function') callback(r) }
  if (!isCloudAvailable()) {
    done({ ok: false, code: 'NO_CLOUD', message: '云开发不可用（wx.cloud 未初始化）' })
    return
  }
  if (_funcName() !== 'cloudBackup_dev') {
    done({ ok: false, code: 'NOT_DEV', message: '当前不是开发版 / 体验版，不调用 dev 函数' })
    return
  }
  wx.cloud.callFunction({
    name: 'cloudBackup_dev',
    data: { action: 'devSetMember', member: !!member },
    success: (res) => {
      const r = res && res.result
      if (!(r && r.ok)) {
        console.error('[devSetMember] 云端返回失败', res)
        done({ ok: false, code: (r && r.code) || 'NO_RESULT', message: (r && r.message) || '云函数没有返回有效结果' })
        return
      }
      getEntitlement(() => {})
      done({ ok: true, member: !!member })
    },
    fail: (err) => {
      console.error('[devSetMember] 调用失败', err)
      done({ ok: false, code: 'CALL_FAIL', message: (err && err.errMsg) || '云函数调用失败' })
    }
  })
}

// 恢复和删除不要求会员。旧快照是明文 JSON，新快照先解压。
function restoreFromCloud(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) return reject(hooks, '云服务不可用')
  wx.showLoading({ title: '获取云端快照...', mask: true })
  request({ action: 'get' }, r => {
    wx.hideLoading()
    if (!r || !r.ok) return failLater(hooks, (r && r.message) || '获取失败')
    if (r.empty) return failLater(hooks, '云端还没有备份')
    let text = r.payload
    if (r.payload_z) {
      try { text = pako.ungzip(_base64ToU8(r.payload_z), { to: 'string' }) }
      catch (e) { return failLater(hooks, '云端数据异常') }
    } else if (!text) return failLater(hooks, '云端数据异常')
    backup.importFromText(text, 'overwrite', { onDone: result => finish(hooks, result) })
  }, err => {
    wx.hideLoading()
    console.error('云端拉取失败', err)
    reject(hooks, '网络异常，获取失败')
  })
}
function deleteFromCloud(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) return reject(hooks, '云服务不可用')
  const summary = getStateText()
  wx.showModal({
    title: '删除云备份',
    content: summary
      ? `将删除云端快照（${summary}），删除后无法找回，本机数据不受影响。如需留存请先「导出备份文件」。`
      : '将删除云端快照，删除后无法找回，本机数据不受影响。如需留存请先「导出备份文件」。',
    confirmText: '删除',
    confirmColor: '#FA5151',
    success: (r) => {
      if (r.confirm) _doDelete(hooks)
      else if (hooks.onDone) hooks.onDone({ ok: false, cancelled: true })
    }
  })
}

function _doDelete(hooks) {
  wx.showLoading({ title: '删除中...', mask: true })
  request({ action: 'delete' }, r => {
    wx.hideLoading()
    if (!r || !r.ok) return failLater(hooks, (r && r.message) || '删除失败')
    _clearState()
    _toastAfterLoading('已删除', 'success')
    finish(hooks, { ok: true })
  }, err => {
    wx.hideLoading()
    console.error('云端删除失败', err)
    failLater(hooks, '网络异常，删除失败')
  })
}
function _clearState() {
  try {
    const s = storage.get(STATE_KEY)
    if (s && Number(s.updatedAt) > 0) backup.clearLastBackupIf(s.updatedAt)
  } catch (e) {}
  try { storage.remove(STATE_KEY) } catch (e) {}
}
function _saveStateFromPayload(json, updatedAt) {
  try {
    const summary = { updatedAt, ...snapshotInfo(json) }
    storage.set(STATE_KEY, summary)
    return summary
  } catch (e) {
    return null
  }
}
const AUTO_KEY = 'qingba_cloud_autobackup'
const AUTO_DEBOUNCE_MS = 3 * 1000
let _autoTimer = null, _autoBusy = false, _autoPending = false
let _autoDirty = false, _autoSources = new Set()

const CHANGE_LABELS = {
  add: '打卡', edit: '修改打卡', del: '删除打卡', backfill: '补录', clear: '清空数据', migrate: '资源迁移', read: '读完次数',
  stage: '阶段进度', route: '路线切换', setting: '设置', remark: '默认备注', child: '孩子管理', resource: '自定义资源', deco: '盲盒',
  import: '导入备份', stress: '压力测试数据'
}
function _describeSources() {
  if (!_autoSources.size) return ''
  const names = []
  _autoSources.forEach(s => names.push(CHANGE_LABELS[s] || s))
  return names.join('、')
}
function isAutoBackupOn() { return !!storage.get(AUTO_KEY) }
function setAutoBackupEnabled(on) {
  storage.set(AUTO_KEY, !!on)
  if (!on) {
    if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
    _autoBusy = false
    _autoPending = false
    _autoDirty = false
    _autoSources.clear()
  }
}

// 数据变更防抖合并。退后台时立即尝试同步，上传期间的新请求延后处理。
function _markDirty(source) {
  if (!isAutoBackupOn()) return
  _autoDirty = true
  if (source) _autoSources.add(source)
  if (_autoTimer) clearTimeout(_autoTimer)
  _autoTimer = setTimeout(_autoFlush, AUTO_DEBOUNCE_MS)
}
function _autoFlush() {
  _autoTimer = null
  _autoKick()
}
function _autoKick() {
  if (_autoBusy) { _autoPending = true; return }
  if (!isAutoBackupOn() || !_autoDirty || !isCloudAvailable()) return
  _autoBusy = true
  _autoCheckEntitlement()
}
function _autoCheckEntitlement() {
  const cached = getCachedEntitlement()
  function check(ent) {
    if (ent && ent.ok && ent.member) return _autoUpload()
    _autoBusy = false
    _autoAfterRound()
  }
  if (cached) check(cached)
  else getEntitlement(check)
}

function _autoUpload() {
  let json = ''
  try {
    json = backup.collectBackupJson()
  } catch (e) {
    console.error('[自动备份] 生成快照失败', e)
    _autoBusy = false
    return
  }
  if (_isEmptySnapshot(json)) {
    _autoBusy = false
    _autoAfterRound()
    return
  }
  let payloadZ = ''
  try {
    payloadZ = _u8ToBase64(pako.gzip(json))
  } catch (e) {
    console.error('[自动备份] 压缩失败', e)
    _autoBusy = false
    return
  }
  wx.cloud.callFunction({
    name: _funcName(),
    data: { action: 'put', payload_z: payloadZ },
    success: (res) => {
      _autoBusy = false
      const r = res && res.result
      if (r && r.ok) {
        _autoDirty = false
        const st = _saveStateFromPayload(json, r.updatedAt || Date.now())
        const sources = _describeSources()
        _autoSources.clear()
        const brief = (sources ? `（${sources}）` : '')
          + (st ? ` · ${st.recordCount} 条打卡 / ${st.childCount} 个孩子 / ${Math.round(json.length / 1024)}KB` : '')
          + (r.deduped ? ' · 云端去重' : '')
        console.log('[自动备份] 已同步' + brief)
      } else {
        console.error('[自动备份] 上传未成功', r && r.code)
      }
      _autoAfterRound()
    },
    fail: (err) => {
      console.error('[自动备份] 网络失败', err)
      _autoBusy = false
      _autoAfterRound()
    }
  })
}

function _autoAfterRound() {
  if (_autoPending && isAutoBackupOn()) {
    _autoPending = false
    _autoTimer = setTimeout(_autoFlush, AUTO_DEBOUNCE_MS)
  }
}

// 本地清空后取消待上传任务，避免空快照覆盖云端。
function suspendAutoBackup() {
  if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
  _autoDirty = false
  _autoPending = false
  _autoSources.clear()
}
function flushAutoBackupOnHide() {
  if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
  _autoKick()
}
function startAutoBackup() {
  _autoDirty = true
  if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
  _autoKick()
}
function shouldPromptAutoBackup() {
  const pref = storage.get(AUTO_KEY)
  return pref !== true && pref !== false
}
dataChanged.subscribe(_markDirty)
const LIFETIME_SKU = 'member_lifetime'

// 客户端只透传签名。支付成功后轮询服务端发货结果，超时按待确认处理。
function purchaseLifetime(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) return reject(hooks, '云服务不可用')
  if (typeof wx.requestVirtualPayment !== 'function') return reject(hooks, '微信版本过低，无法购买')
  const fail = () => reject(hooks, '登录态获取失败')
  wx.login({
    fail,
    success(res) {
      if (!res.code) return fail()
      wx.showLoading({ title: '创建订单...', mask: true })
      request({ action: 'createOrder', product_id: LIFETIME_SKU, login_code: res.code }, order => {
        wx.hideLoading()
        if (order && order.ok) _launchVirtualPay(order, hooks)
        else failLater(hooks, (order && order.message) || '下单失败，请稍后再试')
      }, () => {
        wx.hideLoading()
        failLater(hooks, '网络异常，下单失败')
      })
    }
  })
}
function _launchVirtualPay(order, hooks) {
  wx.requestVirtualPayment({
    signData: order.signData,
    paySig: order.paySig,
    signature: order.signature,
    mode: order.mode,
    success: () => {
      wx.showLoading({ title: '确认权益...', mask: true })
      _pollMember(10, (member) => {
        wx.hideLoading()
        if (member) {
          _toastAfterLoading('永久会员已开通', 'success')
          if (hooks.onDone) hooks.onDone({ ok: true })
        } else {
          _toastAfterLoading('支付成功，权益确认稍有延迟')
          if (hooks.onDone) hooks.onDone({ ok: true, pending: true })
        }
      })
    },
    fail: (err) => {
      const msg = (err && err.errMsg) || ''
      if (/cancel/i.test(msg)) {
        if (hooks.onDone) hooks.onDone({ ok: false, cancelled: true })
        return
      }
      console.error('虚拟支付失败', err)
      _toastAfterLoading('支付未完成')
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}

function _pollMember(remain, callback) {
  getEntitlement(ent => {
    if (ent && ent.ok && ent.member) return callback(true)
    if (remain <= 0) return callback(false)
    setTimeout(() => _pollMember(remain - 1, callback), 1500)
  })
}
function redeemCode(rawCode, hooks) {
  hooks = hooks || {}
  const code = String(rawCode || '').toUpperCase().replace(/[\s-]/g, '')
  if (code.length < 8 || code.length > 32) return reject(hooks, '请输入正确的邀请码')
  if (!isCloudAvailable()) return reject(hooks, '云服务不可用')
  wx.showLoading({ title: '兑换中...', mask: true })
  request({ action: 'redeem', code }, r => {
    wx.hideLoading()
    if (r && r.ok) {
      warmupEntitlement()
      _toastAfterLoading('永久会员已开通', 'success')
      return finish(hooks, { ok: true })
    }
    if (r && r.code === 'ALREADY_LIFETIME') {
      wx.showModal({
        title: '无需兑换', content: r.message || '你已是永久会员，邀请码未消耗，可转赠他人',
        showCancel: false, confirmText: '知道了'
      })
    } else _toastAfterLoading((r && r.message) || '兑换失败，请稍后再试')
    finish(hooks, { ok: false, code: r && r.code })
  }, err => {
    wx.hideLoading()
    console.error('邀请码兑换失败', err)
    failLater(hooks, '网络异常，兑换失败')
  })
}

module.exports = {
  isCloudAvailable, getCachedState, getStateText, getStateTime, getStateSize, refreshCloudState,
  getEntitlement, getCachedEntitlement, warmupEntitlement, devSetMember, uploadToCloud, restoreFromCloud,
  deleteFromCloud, purchaseLifetime, redeemCode, isAutoBackupOn, setAutoBackupEnabled, shouldPromptAutoBackup,
  startAutoBackup, flushAutoBackupOnHide, suspendAutoBackup
}
