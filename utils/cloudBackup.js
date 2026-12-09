// 云备份工具：云备份（微信云开发，每人 1 份覆盖式快照）
// 职责：
//  1. 云能力可用性判断（wx.cloud 缺失 / 初始化失败时降级，本地功能零感知）
//  2. 云端快照状态展示（本地缓存 + 进页异步刷新）
//  3. 备份到云端（复用 backup.collectBackupJson 的 v3 序列化）
//  4. 从云端恢复（复用 backup.importFromText 的确认弹窗与落库流程）
//  5. 备份权益流（商业化）：备份需会员或广告点数；put 返回 NEED_ENTITLEMENT
//     时引导看激励视频 → unlock 登记 +1 点 → 自动重试备份。恢复/删除不设墙。
//     广告拉起失败（审核环境无填充 / 广告位冷启动）时弹窗告知免费放行，put 带
//     free_fallback 标记走云函数免费通道（每日 ≤2 次限额），备份功能始终可用。
//     选「看视频解锁」后 7 天内免确认直通：跳过弹层直接拉激励视频（详见 _markSkipAsk）。
//  6. 激励视频漏斗埋点（fire-and-forget 上报云函数 track，失败静默）：弹层曝光/选择/
//     完播/中断/免费放行/重试成功各环节，供运营读转化漏斗；不参与任何功能判定。
// 页面层只做 UI 与流程胶水，数据与判断都收口在本文件。

const backup = require('./backup.js')
const pako = require('./pako.min.js')
const timeText = require('./timeText.js')
const storage = require('./storage.js')
const dataChanged = require('./dataChanged.js')

// 云函数按环境拆分：正式版调 cloudBackup（读写正式集合），开发版/体验版调
// cloudBackup_dev（全量读写 *_dev 集合、支付走沙箱）——部署级隔离，dev 调试
// 上传云函数不影响线上正式函数运行；口径与 storage 的本地前缀隔离一致
function _funcName() {
  return storage.envTag() ? 'cloudBackup_dev' : 'cloudBackup'
}
const AD_UNIT_ID = 'adunit-78cec41c9a325278' // 激励视频广告位（流量主后台创建）
const STATE_KEY = 'qingba_cloud_backup_state' // 家庭级：{ updatedAt, childCount, recordCount }
const ENT_CACHE_KEY = 'qingba_ent_cache' // 权益缓存：{ t, member, credits, ... }（app 启动预热写入，页面首屏先读，实查后覆盖）
const ENT_CACHE_TTL = 10 * 60 * 1000 // 缓存时效：10 分钟，超时视为无缓存走实查
const SKIP_ASK_KEY = 'qingba_unlock_skip_ask' // 看视频意向免确认直通窗口：{ at }（最近一次选看视频/完播时刻）
const SKIP_ASK_MS = 7 * 24 * 60 * 60 * 1000   // 窗口 7 天：期内点「立即备份」不再弹层直接看视频

function _get(key) {
  try { return storage.get(key) } catch (e) { return '' }
}

function _set(key, value) {
  try { storage.set(key, value) } catch (e) {}
}

// 真机上 hideLoading 紧接 showToast 会把提示吞掉（两者共用视图层），
// 延迟一帧再弹提示；loading 本身仍需立即关闭避免残留
function _toastAfterLoading(title, icon) {
  setTimeout(() => {
    wx.showToast({ title, icon: icon || 'none' })
  }, 150)
}

// 激励视频漏斗埋点：fire-and-forget 上报（事件白名单校验在云函数），失败静默——
// 埋点绝不能阻塞备份主流程；事件口径见云函数 handleTrack 注释
function _track(event) {
  if (!isCloudAvailable()) return
  try {
    wx.cloud.callFunction({
      name: _funcName(),
      data: { action: 'track', event }
    }).catch(() => {})
  } catch (e) { /* 埋点失败静默 */ }
}

// 快照打卡记录总数（解锁弹层风险文案用）；解析失败返回 0，文案回落不带数字版本
function _countRecords(json) {
  try {
    const d = JSON.parse(json)
    const arr = Array.isArray(d.children) ? d.children : []
    return arr.reduce((n, c) => n + (Array.isArray(c.checkin_records) ? c.checkin_records.length : 0), 0)
  } catch (e) {
    return 0
  }
}

// 解锁弹层风险告知文案：按云端快照态分口径，保证对「备份过」的老用户不失真——
// 云端有快照时不能再说「仅保存在这台手机 / 无法找回」（与页面「数据已有云端快照」
// 卡片自相矛盾），真正没备份的是上次备份之后的增量。四种口径：
//   无快照 + 有记录：「已积累 N 条…」（首备用户，现状文案）
//   无快照 + 无记录：通用文案（现状回落）
//   有快照 + 增量>0：聚焦增量「上次备份是 X，之后新积累的 M 条…」（M=本机-云端，
//                     覆盖式快照口径下的未备份条数，缓存经进页 refreshCloudState 刷新）
//   有快照 + 增量<=0：中性文案不展示数字（跨设备/刚备份过，夸大风险反而显得不可信）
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

// ===== base64（Uint8Array ↔ string）：小程序无 btoa/atob，自实现，不依赖已停维护的 wx 转换 API =====
const B64_CHARS = 'ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/'

function _u8ToBase64(u8) {
  let out = ''
  const len = u8.length
  for (let i = 0; i < len; i += 3) {
    const b1 = u8[i]
    const hasB2 = i + 1 < len
    const hasB3 = i + 2 < len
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
  const clean = String(b64).replace(/\s+/g, '') // 仅去空白；padding '=' 必须保留参与对齐
  const len = clean.length
  const out = new Uint8Array(len ? Math.floor(len * 3 / 4) : 0)
  let p = 0
  for (let i = 0; i + 3 < len; i += 4) {
    const e1 = B64_CHARS.indexOf(clean[i])
    const e2 = B64_CHARS.indexOf(clean[i + 1])
    const c3 = clean[i + 2]
    const c4 = clean[i + 3]
    const e3 = c3 && c3 !== '=' ? B64_CHARS.indexOf(c3) : 0
    const e4 = c4 && c4 !== '=' ? B64_CHARS.indexOf(c4) : 0
    out[p++] = (e1 << 2) | (e2 >> 4)
    if (c3 !== '=') out[p++] = ((e2 & 15) << 4) | (e3 >> 2)
    if (c4 !== '=') out[p++] = ((e3 & 3) << 6) | e4
  }
  return out.subarray(0, p)
}

// 云能力是否可用（低版本基础库 / 非微信宿主 / 初始化失败时为 false）
function isCloudAvailable() {
  return typeof wx !== 'undefined' && !!wx.cloud && typeof wx.cloud.callFunction === 'function'
}

// 上次云端快照状态（本地缓存口径，进页经 refreshCloudState 异步刷新）
function getCachedState() {
  return _get(STATE_KEY) || null
}

// 「今天 14:11 · N孩M条」（智能格式，口径见 timeText.js）；从未云端备份返回 ''
function getStateText() {
  const s = getCachedState()
  if (!s || !s.updatedAt) return ''
  return `${timeText.formatSmart(s.updatedAt)} · ${s.childCount}孩${s.recordCount}条`
}

// 拆分版：时间入「备份到云端」右侧值位（扫视即知多久没备份），规模入副文案；
// getStateText 仍返回完整拼接（删除确认弹窗在用）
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

// 异步刷新云端状态：换手机后本地无缓存也能正确展示（静默失败，沿用缓存）
function refreshCloudState(callback) {
  if (!isCloudAvailable()) {
    if (typeof callback === 'function') callback({ ok: false })
    return
  }
  wx.cloud.callFunction({
    name: _funcName(),
    data: { action: 'get' },
    success: (res) => {
      const r = res && res.result
      if (r && r.ok && !r.empty && r.meta) {
        _set(STATE_KEY, {
          updatedAt: r.meta.updatedAt,
          childCount: r.meta.childCount,
          recordCount: r.meta.recordCount
        })
      } else if (r && r.ok && r.empty) {
        // 云端已无快照（如另一台设备删除），本地过期缓存一并清掉，
        // 否则说明卡/删除弹窗会一直展示不存在的快照
        _clearState()
      }
      if (typeof callback === 'function') callback({ ok: !!r, empty: !!(r && r.empty) })
    },
    fail: () => {
      if (typeof callback === 'function') callback({ ok: false })
    }
  })
}

// 备份到云端：生成 v3 快照 → 空数据防护 → 云函数覆盖写入 → 更新缓存与「上次备份」提醒口径
function uploadToCloud(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) {
    wx.showToast({ title: '云服务不可用', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }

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

  // 空快照防护：本机一条打卡记录都没有时，备份只会用空数据覆盖云端唯一的有效快照
  if (_isEmptySnapshot(json)) {
    const hasCloud = !!getCachedState()
    wx.showModal({
      title: '本机没有打卡记录',
      content: hasCloud
        ? '继续备份会用空数据覆盖云端已有的快照（云端仅保留 1 份）。想找回数据请先「从云端恢复」。确定继续备份吗？'
        : '当前将备份一份不含打卡记录的空数据，确定继续吗？',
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

// 快照中是否一条打卡记录都没有（解析失败按非空处理，不做拦截）
function _isEmptySnapshot(json) {
  try {
    const d = JSON.parse(json)
    const arr = Array.isArray(d.children) ? d.children : []
    return !arr.some(c => Array.isArray(c.checkin_records) && c.checkin_records.length > 0)
  } catch (e) {
    return false
  }
}

// 压缩 + 上传 + 状态更新（首次上传与空数据二次确认后共用）
// retried：权益流重试标记，0=首次（可能触发权益流），1=解锁/免费放行后重试（不再二次引导）
// freeFallback：广告拉起失败的免费放行标记（仅作路由信号，放行与限额判定收口云函数）
function _doUpload(json, hooks, retried, freeFallback) {
  // gzip 压缩 + base64：打卡记录 JSON 重复度高，压缩率 5-10 倍，
  // 云端存压缩串绕开云数据库单文档 512KB 硬限制（原文上限 2MB）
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
  wx.cloud.callFunction({
    name: _funcName(),
    data: freeFallback
      ? { action: 'put', payload_z: payloadZ, free_fallback: true }
      : { action: 'put', payload_z: payloadZ },
    success: (res) => {
      wx.hideLoading()
      const r = res && res.result
      if (r && r.ok) {
        if (retried) _track('retry_ok') // 被拦后（看视频解锁/免费放行）重试成功，漏斗收口
        const st = _saveStateFromPayload(json, r.updatedAt || Date.now())
        const brief = st
          ? ` · ${st.recordCount} 条打卡 / ${st.childCount} 个孩子 / ${Math.round(json.length / 1024)}KB 原文`
          : ''
        console.log('[云备份] 已同步' + (r.deduped ? '（内容未变，云端去重）' : '') + brief)
        // 云备份时间以 STATE_KEY 为事实源，不再写 backup.markBackedUp()：
        // getLastBackupTime 取「文件备份时间 / 云端快照时间」较大者，写本地
        // 时间戳会污染文件备份口径，且删除云端后「上次备份」无法正确回落
        _toastAfterLoading(r.deduped ? '已是最新' : '已备份到云端', 'success')
        if (hooks.onDone) hooks.onDone({ ok: true })
        return
      }
      // 无备份权益（非会员且点数为 0）：引导看激励视频，解锁后自动重试
      if (r && r.code === 'NEED_ENTITLEMENT' && !retried) {
        _offerAdUnlock(json, hooks)
        return
      }
      _toastAfterLoading((r && r.message) || '备份失败')
      if (hooks.onDone) hooks.onDone({ ok: false })
    },
    fail: (err) => {
      wx.hideLoading()
      console.error('云端上传失败', err)
      _toastAfterLoading('网络异常，上传失败')
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}

// 无权益时的引导弹窗 → 拉起激励视频 → 完整观看登记成功 → 重试备份
// 注意：showModal 的 confirmText 真机最多 4 个字符（iOS 超限直接 fail），
// 文案不能超 4 字，且必须带 fail 兜底——否则弹窗失败会静默无反馈并卡住页面忙碌态
// 无权益时的引导：优先交由页面弹「解锁选择」自定义弹层（hooks.onNeedUnlock，
// 弹层「看视频 / 暂不」两动作 + 会员卡点击跳会员中心，showModal 只装得下两个动作），
// 页面经 handle(choice) 回传：'ad'=看视频续跑广告流程，'buy'=开通会员（跳页后由
// 用户返回重按备份，不自动续跑），其余=放弃；未传 hook 的调用回落系统 showModal
// （confirmText 真机最多 4 字符且必须带 fail 兜底，否则弹窗失败静默卡住忙碌态）。
// 弹层各环节上报漏斗埋点：曝光 offer_show → 选择 offer_ad / offer_buy / offer_cancel；
// 回调第二参 info.recordCount 为快照记录数，供弹层痛点文案（「已积累 N 条打卡记录」）

// 选「看视频解锁」→ 7 天免确认直通：点「看视频解锁」（意向表达）即记录时刻，窗口内
// 再点「立即备份」不再弹层、直接拉激励视频。意向优先于结果——看不看完广告是用户的
// 事，选过看视频就说明偏好是「看视频换备份」，直通是顺水推舟（点「立即备份」本身
// 也是强意图）；中途关闭广告同样不清窗，否则「选了没看完 → 又弹层再选一次」的重复
// 摩擦反复出现；「暂不」则是拒绝信号，不参与窗口（跳过弹层违背意愿、还杀掉弹层的
// 二次转化）。记录/失效口径：
//   记录 = 弹层 / showModal 选「看视频解锁」（无论广告结局：完播、中途关闭、拉起失败、
//          登记失败，意向已表达）；直通期完整看完（ad_ended）续期
//   失效 = 仅 7 天自然过期；成为会员 / 点数恢复后 NEED_ENTITLEMENT 不触发，状态闲置；
//          直通中途关闭广告不清窗——偏好未变，下次点「立即备份」仍是知情主动触发，
//          恢复弹层不提供任何新决策点，只剩多点一次「暂不」的摩擦
function _markSkipAsk() { _set(SKIP_ASK_KEY, { at: Date.now() }) }
function _inSkipAskWindow() {
  const s = _get(SKIP_ASK_KEY)
  return !!(s && s.at && Date.now() - s.at < SKIP_ASK_MS)
}

// 免确认直通（返回 true = 本函数已处理完本次流程，调用方直接 return；false = 回落弹层）：
// 权益缓存缺失 / 超时回落弹层（次数态不可判，宁可多问一次）；今日次数已满提示后结束、
// 不再弹层（硬拉广告会被云函数日上限拒绝白看，弹层又会「说次数用完还问看不看」自相矛盾）；
// 广告流程与弹层 'ad' 通道一致
function _runDirectAd(json, hooks) {
  const ent = getCachedEntitlement()
  if (!ent) return false
  if (ent.dailyLimit > 0 && (ent.dailyEarned | 0) >= ent.dailyLimit) {
    _track('offer_skip_full')
    wx.showToast({ title: '今日解锁次数已用完', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false, cancelled: true })
    return true
  }
  _track('offer_direct_ad')
  _runRewardedAd({
    onRewarded: () => _doUpload(json, hooks, 1),
    onBroken: () => {
      // 中途关闭不清窗（口径见 _markSkipAsk）：本次结束，下次点「立即备份」仍直通
      if (hooks.onDone) hooks.onDone({ ok: false })
    },
    onError: () => {
      if (hooks.onDone) hooks.onDone({ ok: false })
    },
    onUnavailable: () => _offerFreeFallback(json, hooks)
  })
  return true
}

function _offerAdUnlock(json, hooks) {
  const recordCount = _countRecords(json)
  // 窗口内优先直通（含今日已满的提示结束）；仅权益缓存缺失时回落弹层
  if (_inSkipAskWindow() && _runDirectAd(json, hooks)) return
  if (hooks && typeof hooks.onNeedUnlock === 'function') {
    _track('offer_show')
    hooks.onNeedUnlock((choice) => {
      if (choice === 'ad') {
        _track('offer_ad')
        _markSkipAsk() // 意向准入：无论广告结局，7 天内点「立即备份」直通不再弹层
        _runRewardedAd({
          onRewarded: () => _doUpload(json, hooks, 1),
          onBroken: () => {
            if (hooks.onDone) hooks.onDone({ ok: false })
          },
          onError: () => {
            if (hooks.onDone) hooks.onDone({ ok: false })
          },
          onUnavailable: () => _offerFreeFallback(json, hooks)
        })
      } else {
        _track(choice === 'buy' ? 'offer_buy' : 'offer_cancel')
        // 暂不不参与直通窗口（拒绝信号不清不记，口径见 _markSkipAsk）
        if (hooks.onDone) hooks.onDone({ ok: false, cancelled: true })
      }
    }, { recordCount, riskText: _riskText(recordCount) })
    return
  }
  _track('offer_show')
  wx.showModal({
    title: '解锁云备份',
    content: _riskText(recordCount) + '。看一段短视频即可免费备份到云端；开通会员不限次。',
    confirmText: '看视频',
    cancelText: '暂不',
    success: (r) => {
      if (!r.confirm) {
        _track('offer_cancel')
        if (hooks.onDone) hooks.onDone({ ok: false, cancelled: true })
        return
      }
      _track('offer_ad')
      _markSkipAsk() // 意向准入：无论广告结局，7 天内点「立即备份」直通不再弹层
      _runRewardedAd({
        onRewarded: () => _doUpload(json, hooks, 1),
        onBroken: () => {
          if (hooks.onDone) hooks.onDone({ ok: false })
        },
        onError: () => {
          if (hooks.onDone) hooks.onDone({ ok: false })
        },
        onUnavailable: () => _offerFreeFallback(json, hooks)
      })
    },
    fail: (err) => {
      console.error('解锁引导弹窗失败', err)
      wx.showToast({ title: '弹窗调起失败，请重试', icon: 'none' })
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}

// 广告拉起失败（审核环境无填充 / 广告位冷启动）的免费兜底：告知后直接重试上传，
// put 带 free_fallback 标记；放行与每日限额（≤2 次）判定收口云函数，前端标记不可信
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

// 激励视频单例与观看流程：完整观看（isEnded !== false，部分机型不回该字段时
// 按官方建议视为看完，防刷由云函数每日上限兜底）→ unlock 登记 → onRewarded；
// 拉起失败（show 两次失败 / 广告组件不可用）→ onUnavailable 免费放行兜底。
// loading 全程不断：「解锁中...」→「备份上传中...」→ 结果 toast，中途不闪断；
// 因此本文件内所有 loading 生命周期路径都必须保证 hideLoading 恰好一次
let _rewardedAd = null
function _runRewardedAd(hooks) {
  if (!isCloudAvailable() || typeof wx.createRewardedVideoAd !== 'function') {
    // 低版本基础库没有广告组件，与拉起失败同待遇：走免费放行兜底，不让备份死在这
    _track('ad_unavailable')
    if (hooks.onUnavailable) hooks.onUnavailable()
    else if (hooks.onError) hooks.onError()
    return
  }
  if (!_rewardedAd) {
    _rewardedAd = wx.createRewardedVideoAd({ adUnitId: AD_UNIT_ID })
    _rewardedAd.onError((err) => console.error('激励视频异常', err))
  }
  const ad = _rewardedAd
  const onClose = (res) => {
    ad.offClose(onClose)
    if (res && res.isEnded === false) {
      _track('ad_broken')
      wx.showToast({ title: '需完整观看视频才能解锁', icon: 'none' })
      if (hooks.onBroken) hooks.onBroken()
      return
    }
    wx.showLoading({ title: '解锁中...', mask: true })
    wx.cloud.callFunction({
      name: _funcName(),
      data: { action: 'unlock' },
      success: (ures) => {
        const ur = ures && ures.result
        if (ur && ur.ok) {
          _track('ad_ended') // 完整观看且登记成功（+1 点）
          _markSkipAsk() // 完整看完刷新窗口（准入已在选「看视频解锁」时记录，这里为直通期续期）
          // 不关 loading：文案直接从「解锁中...」过渡为「备份上传中...」，
          // 与紧随的重试备份无缝衔接（避免解锁/上传两次 loading 闪断）
          wx.showLoading({ title: '备份上传中...', mask: true })
          if (hooks.onRewarded) hooks.onRewarded(ur)
        } else {
          wx.hideLoading()
          _track('ad_unlock_fail')
          _toastAfterLoading((ur && ur.message) || '解锁失败')
          if (hooks.onBroken) hooks.onBroken()
        }
      },
      fail: (err) => {
        wx.hideLoading()
        console.error('解锁登记失败', err)
        _track('ad_unlock_fail')
        _toastAfterLoading('网络异常，解锁失败')
        if (hooks.onBroken) hooks.onBroken()
      }
    })
  }
  ad.onClose(onClose)
  ad.show().catch(() => {
    // 首次 show 失败（广告未拉起）：load 后重试一次，仍失败走免费放行兜底——
    // 审核环境广告常无填充，直接报错会让「备份到云端」被判功能不可用
    ad.load().then(() => ad.show()).catch((err) => {
      console.error('激励视频拉起失败', err)
      ad.offClose(onClose)
      _track('ad_unavailable')
      if (hooks.onUnavailable) hooks.onUnavailable()
      else if (hooks.onError) hooks.onError()
    })
  })
}

// 查询当前权益（会员 / 剩余点数 / 今日已看次数）：页面展示与静默兜底预留；
// 成功结果顺手写本地缓存（首屏即时渲染用），失败不动缓存
function getEntitlement(callback) {
  if (!isCloudAvailable()) {
    if (typeof callback === 'function') callback({ ok: false })
    return
  }
  wx.cloud.callFunction({
    name: _funcName(),
    data: { action: 'entitlement' },
    success: (res) => {
      const r = res && res.result
      if (r && r.ok) {
        try {
          storage.set(ENT_CACHE_KEY, {
            t: Date.now(), member: !!r.member, credits: r.credits | 0,
            dailyEarned: r.dailyEarned | 0, dailyLimit: r.dailyLimit | 0
          })
        } catch (e) {}
      }
      if (typeof callback === 'function') {
        callback(r && r.ok
          ? { ok: true, member: !!r.member, credits: r.credits | 0,
              dailyEarned: r.dailyEarned | 0, dailyLimit: r.dailyLimit | 0 }
          : { ok: false })
      }
    },
    fail: () => {
      if (typeof callback === 'function') callback({ ok: false })
    }
  })
}

// 权益缓存读取：app 启动预热后，页面首屏先用缓存渲染、再实查刷新（消查询空窗）；
// 无缓存 / 超时 / 结构异常返回 null，调用方回落实查
function getCachedEntitlement() {
  try {
    const c = storage.get(ENT_CACHE_KEY)
    if (c && c.t && Date.now() - c.t < ENT_CACHE_TTL && typeof c.member === 'boolean') {
      return { ok: true, member: c.member, credits: c.credits | 0,
        dailyEarned: c.dailyEarned | 0, dailyLimit: c.dailyLimit | 0 }
    }
  } catch (e) {}
  return null
}

// 启动预热：app.onLaunch 静默查一次权益写缓存（fire-and-forget，失败不提示），
// 让「开通永久会员」等权益态在进入备份页时即时可见，不必等进页才发起查询；
// 成本为每用户每次冷启动 1 次云函数调用（购买成功后的轮询也会顺手刷新缓存）
function warmupEntitlement() {
  if (!isCloudAvailable()) return
  getEntitlement(() => {})
}

// 开发调试：切换会员态（仅开发版 / 体验版，设置页「开发者工具」用）
// 走 dev 函数的 devSetMember 直接改 entitlements_dev 的 membership，结构与正式发货一致，
// 所以备份闸门、自动备份、会员中心全按真实会员路径走；正式版在此直接拒绝，
// 加上正式函数本就没有该 action，双保险挡住线上权益数据被误改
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
        // 失败原因原样上抛：BAD_ACTION=云函数未部署新版，SERVER_ERROR=执行报错，
        // NO_DOC=权益文档更新未命中。只显示「切换失败」会让人无从排查
        console.error('[devSetMember] 云端返回失败', res)
        done({
          ok: false,
          code: (r && r.code) || 'NO_RESULT',
          message: (r && r.message) || '云函数没有返回有效结果'
        })
        return
      }
      getEntitlement(() => {}) // 实查覆盖权益缓存，会员中心 / 数据管理页首屏即刻翻转
      done({ ok: true, member: !!member })
    },
    fail: (err) => {
      console.error('[devSetMember] 调用失败', err)
      done({
        ok: false,
        code: 'CALL_FAIL',
        message: (err && err.errMsg) || '云函数调用失败'
      })
    }
  })
}

// 从云端恢复：拉取快照 → backup.importFromText 走「确认弹窗 + 覆盖式落库」全流程
// （云端只存 v3 多孩快照，整体恢复，不会触发 v2 选孩子弹层）
function restoreFromCloud(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) {
    wx.showToast({ title: '云服务不可用', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }

  wx.showLoading({ title: '获取云端快照...', mask: true })
  wx.cloud.callFunction({
    name: _funcName(),
    data: { action: 'get' },
    success: (res) => {
      wx.hideLoading()
      const r = res && res.result
      if (!r || !r.ok) {
        _toastAfterLoading((r && r.message) || '获取失败')
        if (hooks.onDone) hooks.onDone({ ok: false })
        return
      }
      if (r.empty) {
        _toastAfterLoading('云端还没有备份')
        if (hooks.onDone) hooks.onDone({ ok: false })
        return
      }

      // 压缩快照优先解压；旧明文快照直接用（覆盖备份一次后自动升级为压缩格式）
      let text = ''
      if (r.payload_z) {
        try {
          text = pako.ungzip(_base64ToU8(r.payload_z), { to: 'string' })
        } catch (e) {
          console.error('云端快照解压失败', e)
          _toastAfterLoading('云端数据异常')
          if (hooks.onDone) hooks.onDone({ ok: false })
          return
        }
      } else if (r.payload) {
        text = r.payload
      } else {
        _toastAfterLoading('云端数据异常')
        if (hooks.onDone) hooks.onDone({ ok: false })
        return
      }

      backup.importFromText(text, 'overwrite', {
        onDone: (result) => {
          if (hooks.onDone) hooks.onDone(result)
        }
      })
    },
    fail: (err) => {
      wx.hideLoading()
      console.error('云端拉取失败', err)
      wx.showToast({ title: '网络异常，获取失败', icon: 'none' })
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}

// 删除云端快照：确认弹窗 → 云函数删除 → 清本地状态缓存 → 回调
// （确认弹窗收在本文件，与空快照防护、恢复确认同层，页面只做胶水）
function deleteFromCloud(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) {
    wx.showToast({ title: '云服务不可用', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }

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
  wx.cloud.callFunction({
    name: _funcName(),
    data: { action: 'delete' },
    success: (res) => {
      wx.hideLoading()
      const r = res && res.result
      if (r && r.ok) {
        _clearState()
        _toastAfterLoading('已删除', 'success')
        if (hooks.onDone) hooks.onDone({ ok: true })
      } else {
        _toastAfterLoading((r && r.message) || '删除失败')
        if (hooks.onDone) hooks.onDone({ ok: false })
      }
    },
    fail: (err) => {
      wx.hideLoading()
      console.error('云端删除失败', err)
      _toastAfterLoading('网络异常，删除失败')
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}

// 清本地快照状态缓存：说明卡回「数据保存在本机」态，同时断开「上次备份」
// 的云端回落链——只云备份过的用户回到「从未备份」并恢复 30 天提醒，属正确语义。
// 存量兼容：旧版本云备份会把时间戳写入备份模块本地 key，等值时一并清掉
function _clearState() {
  try {
    const s = storage.get(STATE_KEY)
    if (s && Number(s.updatedAt) > 0) backup.clearLastBackupIf(s.updatedAt)
  } catch (e) {}
  try { storage.remove(STATE_KEY) } catch (e) {}
}

// 上传成功后按快照内容更新本地状态缓存（不存原文，只存概要）
// @returns 概要对象（供同步日志打印）；解析失败返回 null
function _saveStateFromPayload(json, updatedAt) {
  try {
    const data = JSON.parse(json)
    const childrenArr = Array.isArray(data.children) ? data.children : []
    const summary = {
      updatedAt,
      childCount: childrenArr.length,
      recordCount: childrenArr.reduce(
        (n, c) => n + (Array.isArray(c.checkin_records) ? c.checkin_records.length : 0), 0)
    }
    _set(STATE_KEY, summary)
    return summary
  } catch (e) {
    return null
  }
}

// ===== 自动备份（会员专属开关，默认关闭）：打卡/修改/删除等数据变更后自动上云 =====
// 触发链：数据层写入口 → dataChanged.notify() → _markDirty 置脏 + 3s 防抖 → 静默上传。
// 防抖取 3s：打卡是离散操作，单次操作后 3s 即同步（用户很快切后台也来得及，退后台
// 补传再兜一层）；连续操作场景（批量导入/连续删改）靠窗口顺延合并为最后一次全量。
// 与手动备份完全独立：无 loading / toast / 弹窗（后台行为不打扰用户），失败静默保留
// 脏标记等下次变更/退后台重试。全量快照模型幂等，防抖窗口内连续变更只传最后一次；
// 会员在云端闸门天然放行（不耗广告点数、无频控），服务端指纹去重让内容未变的
// 重复上传零成本。非会员即使开关残留开启（会员过期场景），云端闸门仍兜底拦截。
// 为什么不「会员默认开」（试过又撤回）：云端每账号只保留最新一份快照，而同一微信
// 账号的手机 / iPad 可同时在线、换新机更是先后两台——静默默认开会把「新机空数据
// 首传覆盖云端历史」「双端各打卡互踩」从用户知情的选择变成无声事故。改为购买 /
// 兑换成功时一次性显式引导（pages/membership 的引导弹层，讲清覆盖风险再选）；
// 开关即显式二值，用户随时可在数据管理页改

const AUTO_KEY = 'qingba_cloud_autobackup' // 开关持久化（家庭级，带 dev 前缀隔离）；true/false=显式选择
const AUTO_DEBOUNCE_MS = 3 * 1000

let _autoTimer = null
let _autoBusy = false // 一轮上传（含权益实查）进行中
let _autoPending = false // 上传期间又发生变更：本轮结束后再排一轮
let _autoDirty = false // 有未同步变更（防抖到期上传与退后台补传的判定依据）
let _autoSources = new Set() // 本轮的变更来源（仅用于日志：打卡/修改/补录…），上传成功后清空

// 变更来源标签：dataChanged.notify(source) 传短码，日志展示中文
// 未登记的 source 原样展示，避免以后新增入口漏配就丢失信息
const CHANGE_LABELS = {
  add: '打卡',
  edit: '修改打卡',
  del: '删除打卡',
  backfill: '补录',
  clear: '清空数据',
  migrate: '资源迁移',
  read: '读完次数',
  stage: '阶段进度',
  route: '路线切换',
  setting: '设置',
  remark: '默认备注',
  child: '孩子管理',
  resource: '自定义资源',
  deco: '盲盒',
  import: '导入备份',
  stress: '压力测试数据'
}

function _describeSources() {
  if (!_autoSources.size) return ''
  const names = []
  _autoSources.forEach(s => names.push(CHANGE_LABELS[s] || s))
  return names.join('、')
}

function isAutoBackupOn() {
  return !!_get(AUTO_KEY)
}

// 开关落盘；关闭时清掉挂起的防抖与全部状态（重新开启经 startAutoBackup 立即建基线快照）
function setAutoBackupEnabled(on) {
  _set(AUTO_KEY, !!on)
  if (!on) {
    if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
    _autoBusy = false
    _autoPending = false
    _autoDirty = false
    _autoSources.clear()
  }
}

// 数据变更入口（dataChanged 总线回调）：开关关闭时仅一次布尔判断零开销
function _markDirty(source) {
  if (!isAutoBackupOn()) return
  _autoDirty = true
  if (source) _autoSources.add(source)
  if (_autoTimer) clearTimeout(_autoTimer)
  _autoTimer = setTimeout(_autoFlush, AUTO_DEBOUNCE_MS)
}

// 防抖到期统一入口；重入保护：上轮未完（含权益实查）时只记 pending，结束后再排一轮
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

// 会员预判：缓存有效且非会员直接跳过（省全量收集与流量）；缓存过期/缺失先实查再传，
// 实查失败（网络差）本轮放弃。即使前端误判放行，云端闸门仍是最终防线
function _autoCheckEntitlement() {
  const cached = getCachedEntitlement()
  if (cached && !cached.member) {
    _autoBusy = false
    _autoAfterRound()
    return
  }
  if (!cached) {
    getEntitlement((ent) => {
      if (!(ent && ent.ok && ent.member)) {
        _autoBusy = false
        _autoAfterRound()
        return
      }
      _autoUpload()
    })
    return
  }
  _autoUpload()
}

// 静默上传：绝不弹任何 UI。空快照静默跳过（防护口径同手动备份：不用空数据
// 覆盖云端唯一快照，但自动场景无确认弹窗，留待有数据后自动补传）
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
        // 日志带来源与快照概要：既知道这次同步是谁触发的，也确认同步的是哪份数据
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

// 一轮结束：上传期间有新变更则再排一轮防抖（窗口重新计时，期间变更合并为一次）
function _autoAfterRound() {
  if (_autoPending && isAutoBackupOn()) {
    _autoPending = false
    _autoTimer = setTimeout(_autoFlush, AUTO_DEBOUNCE_MS)
  }
}

// 冻结本轮自动备份：供「清空数据」等破坏性操作在落盘后调用。
// 清空会经 dataChanged 进防抖队列，若正常上传会把云端唯一快照覆盖成残缺数据；
// 冻结后云端定格在操作前最后一版，清空因此在本机侧可撤销（备份页「从云端恢复」）。
// 只取消当前这一轮，脏标记一并清掉（退后台补传也不会触发）；此后用户一旦产生
// 新的数据变更，自动备份照常恢复，云端跟随最新状态。
function suspendAutoBackup() {
  if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
  _autoDirty = false
  _autoPending = false
  _autoSources.clear()
}

// 退后台补传：app.onHide 调用，防抖未到期时立即发起。同步收集+压缩后发请求，
// 退后台悬挂期（约 5s）足够完成；极端超时丢弃本轮，脏标记保留，下次变更重传
function flushAutoBackupOnHide() {
  if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
  _autoKick()
}

// 开启开关瞬间：置脏并立即执行一轮，不等防抖——当场建立云端基线快照
// （购买 / 兑换成功后的引导弹层选「开启」也走这里，路径与备份页开关一致）
function startAutoBackup() {
  _autoDirty = true
  if (_autoTimer) { clearTimeout(_autoTimer); _autoTimer = null }
  _autoKick()
}

// 引导弹层用：开关是否「从未设置」（显式开/关都算已做过选择，不再弹）；调用方保证会员态
function shouldPromptAutoBackup() {
  const pref = _get(AUTO_KEY)
  return pref !== true && pref !== false
}

// 订阅数据变更总线（模块加载即挂一次）：数据层只管 notify，不感知备份逻辑
dataChanged.subscribe(_markDirty)

// ===== 会员购买（虚拟支付道具直购 mode=short_series_goods，买断制早鸟价） =====

const LIFETIME_SKU = 'member_lifetime' // 与云函数 SKU 表 / 后台道具管理一致

// 购买永久会员：wx.login 取 code → createOrder 拿签名参数（价格收口云端）→
// 拉起收银台 → 支付成功后轮询权益。发货走 payNotify 服务端回调，前端 success
// 只代表支付完成、不代表权益已到账，故轮询确认而非直接报成功。
// hooks.onDone({ ok, pending, cancelled })：pending=支付成功但权益确认超时
function purchaseLifetime(hooks) {
  hooks = hooks || {}
  if (!isCloudAvailable()) {
    wx.showToast({ title: '云服务不可用', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }
  if (typeof wx.requestVirtualPayment !== 'function') {
    wx.showToast({ title: '微信版本过低，无法购买', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }

  wx.login({
    success: (res) => {
      if (!res.code) {
        wx.showToast({ title: '登录态获取失败', icon: 'none' })
        if (hooks.onDone) hooks.onDone({ ok: false })
        return
      }
      wx.showLoading({ title: '创建订单...', mask: true })
      wx.cloud.callFunction({
        name: _funcName(),
        data: { action: 'createOrder', product_id: LIFETIME_SKU, login_code: res.code },
        success: (ores) => {
          wx.hideLoading()
          const or = ores && ores.result
          if (!or || !or.ok) {
            _toastAfterLoading((or && or.message) || '下单失败，请稍后再试')
            if (hooks.onDone) hooks.onDone({ ok: false })
            return
          }
          _launchVirtualPay(or, hooks)
        },
        fail: () => {
          wx.hideLoading()
          _toastAfterLoading('网络异常，下单失败')
          if (hooks.onDone) hooks.onDone({ ok: false })
        }
      })
    },
    fail: () => {
      wx.showToast({ title: '登录态获取失败', icon: 'none' })
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}

// 拉起收银台：签名参数原样透传（signData 是云函数签好的字符串，不能二次序列化）
function _launchVirtualPay(order, hooks) {
  wx.requestVirtualPayment({
    signData: order.signData,
    paySig: order.paySig,
    signature: order.signature,
    mode: order.mode,
    success: () => {
      // 支付成功 → 等服务端发货：每 1.5s 查一次权益，约 15s 内确认；
      // 超时不误报失败（回调可能延迟），用户稍后进页自然看到会员态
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

// 轮询会员态（发货回调到达前 member 仍为 false）
function _pollMember(remain, callback) {
  getEntitlement((ent) => {
    if (ent && ent.ok && ent.member) {
      callback(true)
      return
    }
    if (remain <= 0) {
      callback(false)
      return
    }
    setTimeout(() => _pollMember(remain - 1, callback), 1500)
  })
}

// ===== 邀请码兑换永久会员（送码开通，不经支付链路；核销与发放在云函数一次完成） =====

// hooks.onDone({ ok, cancelled })。已是永久会员（ALREADY_LIFETIME）时用弹窗展示
// 完整文案（码未消耗可转赠），其余失败走 toast；成功后静默实查刷新权益缓存
function redeemCode(rawCode, hooks) {
  hooks = hooks || {}
  const code = String(rawCode || '').toUpperCase().replace(/[\s-]/g, '')
  if (code.length < 8 || code.length > 32) {
    wx.showToast({ title: '请输入正确的邀请码', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }
  if (!isCloudAvailable()) {
    wx.showToast({ title: '云服务不可用', icon: 'none' })
    if (hooks.onDone) hooks.onDone({ ok: false })
    return
  }
  wx.showLoading({ title: '兑换中...', mask: true })
  wx.cloud.callFunction({
    name: _funcName(),
    data: { action: 'redeem', code },
    success: (res) => {
      wx.hideLoading()
      const r = res && res.result
      if (r && r.ok) {
        getEntitlement(() => {}) // 权益已变，静默实查覆盖缓存（首屏渲染即时可见）
        _toastAfterLoading('永久会员已开通', 'success')
        if (hooks.onDone) hooks.onDone({ ok: true })
        return
      }
      if (r && r.code === 'ALREADY_LIFETIME') {
        wx.showModal({
          title: '无需兑换',
          content: r.message || '你已是永久会员，邀请码未消耗，可转赠他人',
          showCancel: false,
          confirmText: '知道了'
        })
      } else {
        // 统一口径「无效或已被使用」，不区分码不存在/已用掉，防枚举试探
        _toastAfterLoading((r && r.message) || '兑换失败，请稍后再试')
      }
      if (hooks.onDone) hooks.onDone({ ok: false, code: r && r.code })
    },
    fail: (err) => {
      wx.hideLoading()
      console.error('邀请码兑换失败', err)
      _toastAfterLoading('网络异常，兑换失败')
      if (hooks.onDone) hooks.onDone({ ok: false })
    }
  })
}

module.exports = {
  isCloudAvailable,
  getCachedState,
  getStateText,
  getStateTime,
  getStateSize,
  refreshCloudState,
  getEntitlement,
  getCachedEntitlement,
  warmupEntitlement,
  devSetMember,
  uploadToCloud,
  restoreFromCloud,
  deleteFromCloud,
  purchaseLifetime,
  redeemCode,
  isAutoBackupOn,
  setAutoBackupEnabled,
  shouldPromptAutoBackup,
  startAutoBackup,
  flushAutoBackupOnHide,
  suspendAutoBackup
}
