const { ROUTES, listeningFactor } = require('./data.js')
const storage = require('./storage.js')
const { getActiveChildId, getPrimaryChildId } = require('./children.js')
const dataChanged = require('./dataChanged.js')
const STORAGE_KEY = 'qingba_checkins', CHUNK_PREFIX = 'qingba_checkins_'
const TMP_CHUNK_SUB = 'tmp_'
const DEFAULT_REMARK_KEY = 'qingba_default_remarks'
const READ_COUNT_KEY = 'qingba_read_counts'
const CURRENT_STAGE_KEY = 'qingba_current_stage'
const CURRENT_ROUTE_KEY = 'qingba_current_route'
const YOUQU_PLAN_KEY = 'qingba_youqu_plan'
const LISTENING_ENABLED_KEY = 'qingba_listening_enabled'
const STAGE_DONE_KEY = 'qingba_stage_done'
const TARGET_MODE_KEY = 'qingba_target_mode'
const TARGET_CUSTOM_KEY = 'qingba_target_custom'

// 按孩子隔离进度与记录。默认备注、熏听开关是家庭级设置。
function _childSeg() {
  const id = getActiveChildId()
  return id ? '_' + id : ''
}
function _isPrimaryChild() {
  const pid = getPrimaryChildId()
  return !!pid && pid === getActiveChildId()
}

// 旧版无孩子 ID 的键只迁给第一个孩子。false、0、空对象都是合法值，落盘成功后才删旧键。
function _pcGet(base, suffix, fallback) {
  const key = base + _childSeg() + suffix, v = storage.get(key)
  if (v !== '' && v != null) return v
  if (!_isPrimaryChild()) return fallback
  const legacy = storage.get(base + suffix)
  if (legacy === '' || legacy == null) return fallback
  if (storage.set(key, legacy)) storage.remove(base + suffix)
  return legacy
}
function _pcSet(base, suffix, value, source) {
  const ok = storage.set(base + _childSeg() + suffix, value)
  if (ok && source) dataChanged.notify(source)
  return ok
}
const MAX_ITEM_BYTES = 900 * 1024, STORAGE_WARN_RATIO = 0.8
let _storageWarned = false, _saveFailedWarned = false
function _checkStorageQuota() {
  try {
    const info = wx.getStorageInfoSync(), limit = info.limitSize || 10240
    const current = info.currentSize || 0
    if (current >= limit * STORAGE_WARN_RATIO && !_storageWarned) {
      _storageWarned = true
      wx.showModal({
        title: '本地存储空间提醒',
        content: `打卡数据已占用约 ${(current / 1024).toFixed(1)}MB / 10MB。建议前往"设置"页导出备份，避免后续数据因超限而丢失。`,
        showCancel: false, confirmText: '知道了'
      })
    }
  } catch (e) {}
}

function _onSaveFail() {
  if (_saveFailedWarned) return
  _saveFailedWarned = true
  wx.showModal({
    title: '保存失败', content: '本地存储空间已满，部分打卡数据可能未能保存。请到"设置"页导出备份后清理旧数据。', showCancel: false, confirmText: '知道了'
  })
}

// 日期使用设备本地日历。历史补录时间固定在当天 22 点。
function todayStr(d = new Date()) {
  const y = d.getFullYear()
  const m = String(d.getMonth() + 1).padStart(2, '0')
  const day = String(d.getDate()).padStart(2, '0')
  return `${y}-${m}-${day}`
}
function normalizeDay(day) {
  const s = String(day || '')
  if (!/^\d{4}-\d{2}-\d{2}$/.test(s)) return ''
  const parts = s.split('-').map(Number)
  const d = new Date(parts[0], parts[1] - 1, parts[2])
  const ok = d.getFullYear() === parts[0] && d.getMonth() === parts[1] - 1 && d.getDate() === parts[2]
  return ok ? s : ''
}
function dayToTimestamp(day) {
  const parts = String(day).split('-').map(Number)
  return new Date(parts[0], parts[1] - 1, parts[2], 22, 0, 0).getTime()
}
function genId() { return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8) }
function _dayToMonth(dayStr) { return dayStr.substring(0, 7) }
function _mainKey() { return STORAGE_KEY + _childSeg() }

function _chunkPrefix() { return CHUNK_PREFIX + getActiveChildId() + '_' }
function _chunkKey(ym) { return _chunkPrefix() + ym }
function _tmpChunkKey(ym) { return _chunkPrefix() + TMP_CHUNK_SUB + ym }
function _removeChunkKeys() {
  try {
    const prefix = storage.realKey(_chunkPrefix())
    wx.getStorageInfoSync().keys.filter(k => k.startsWith(prefix)).forEach(storage.removeRaw)
  } catch (e) {}
}

// 单键为 1 MB 上限留余量，并按记录条数限制。旧基础库没有 TextEncoder 时按码点计数。
function fits(data) {
  let count = 0
  for (const day in data) count += Array.isArray(data[day]) ? data[day].length : 1
  if (count >= 500) return false
  const text = JSON.stringify(data)
  if (typeof TextEncoder !== 'undefined') return new TextEncoder().encode(text).length <= MAX_ITEM_BYTES
  let bytes = 0
  for (let i = 0; i < text.length; i++) {
    const code = text.codePointAt(i)
    bytes += code < 128 ? 1 : code < 2048 ? 2 : code < 65536 ? 3 : 4
    if (code >= 65536) i++
  }
  return bytes <= MAX_ITEM_BYTES
}

// 此处返回带环境前缀的真实键，排除临时片。索引不可用时回查近十年的月分片。
function _listChunkKeys() {
  try {
    const info = wx.getStorageInfoSync()
    if (info && Array.isArray(info.keys)) {
      const prefix = storage.realKey(_chunkPrefix())
      return info.keys.filter(k => {
        const s = String(k)
        return s.startsWith(prefix) && !s.startsWith(prefix + TMP_CHUNK_SUB)
      })
    }
  } catch (e) {
    console.error('getStorageInfoSync failed:', e)
  }
  const found = [], now = new Date()
  for (let i = 0; i < 120; i++) {
    const d = new Date(now.getFullYear(), now.getMonth() - i, 1)
    const ym = `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
    try {
      const key = storage.realKey(_chunkKey(ym))
      const v = storage.getRaw(key)
      if (v && typeof v === 'object') found.push(key)
    } catch (e) {}
  }
  return found
}
function _isChunkMode() { return _listChunkKeys().length > 0 }
let _legacyCheckinsDone = false

// 先迁旧单键，再迁旧月份和日期分片。仅匹配本环境中没有孩子 ID 的历史键。
function _migrateLegacyCheckins() {
  if (_legacyCheckinsDone) return
  _legacyCheckinsDone = true
  if (!_isPrimaryChild()) return
  try {
    const legacyMain = storage.get(STORAGE_KEY)
    if (legacyMain && typeof legacyMain === 'object') {
      const cur = storage.get(_mainKey())
      const merged = (cur && typeof cur === 'object') ? { ...cur } : {}
      for (const day in legacyMain) {
        if (merged[day] === undefined) merged[day] = legacyMain[day]
      }
      if (storage.set(_mainKey(), merged)) storage.remove(STORAGE_KEY)
    }
    const prefix = storage.realKey(CHUNK_PREFIX)
    for (const key of wx.getStorageInfoSync().keys || []) {
      if (!key.startsWith(prefix)) continue
      const suffix = key.slice(prefix.length)
      if (suffix.startsWith(TMP_CHUNK_SUB)) storage.removeRaw(key)
      if (!/^\d{4}-\d{2}(_\d{2})?$/.test(suffix)) continue
      const chunk = storage.getRaw(key)
      if (chunk && typeof chunk === 'object' && storage.set(_chunkPrefix() + suffix, chunk)) {
        storage.removeRaw(key)
      }
    }
  } catch (e) {
    console.error('_migrateLegacyCheckins failed:', e)
  }
}

// 主键和分片可能在迁移时共存。以非空分片覆盖对应日期，不重复拼接。
function getAll() {
  try {
    if (_isPrimaryChild()) _migrateLegacyCheckins()
    const main = storage.get(_mainKey()) || {}
    const keys = _listChunkKeys()
    if (!keys.length) return main
    const merged = { ...main }
    for (const key of keys) {
      const chunk = storage.getRaw(key)
      for (const day in chunk) {
        if (Array.isArray(chunk[day]) && chunk[day].length) merged[day] = chunk[day]
      }
    }
    return merged
  } catch (e) {
    console.error('getAll failed:', e)
    return {}
  }
}

// 先把所有分片写入临时键，全部成功才开始覆盖正式键。逐片提交后再清理过期键。
function saveChunks(data) {
  const months = {}
  for (const day in data) {
    const ym = _dayToMonth(day)
    if (!months[ym]) months[ym] = {}
    months[ym][day] = data[day]
  }
  const oldKeys = _listChunkKeys(), pending = []
  function stage(suffix, piece) {
    const tmp = _tmpChunkKey(suffix)
    if (!storage.set(tmp, piece)) return false
    pending.push({ tmp, key: _chunkKey(suffix), piece })
    return true
  }
  try {
    for (const ym in months) {
      const month = months[ym]
      if (fits(month)) {
        if (!stage(ym, month)) return false
      } else {
        for (const day in month) {
          if (!stage(ym + '_' + day.substring(8), { [day]: month[day] })) return false
        }
      }
    }
    const keep = new Set()
    for (const p of pending) {
      if (!storage.set(p.key, p.piece)) return false
      storage.remove(p.tmp)
      p.tmp = null
      keep.add(storage.realKey(p.key))
    }
    storage.remove(_mainKey())
    oldKeys.filter(k => !keep.has(k)).forEach(storage.removeRaw)
    return true
  } finally {
    pending.forEach(p => { if (p.tmp) storage.remove(p.tmp) })
  }
}

// 切回单键时保留旧分片直到主键写入成功。
function saveAll(data, source) {
  try {
    _checkStorageQuota()
    const single = fits(data)
    const ok = single ? storage.set(_mainKey(), data) : saveChunks(data)
    if (!ok) _onSaveFail()
    else if (single) _removeChunkKeys()
    else dataChanged.notify(source)
    return ok
  } catch (e) {
    console.error('saveAll failed:', e)
    return false
  }
}

// 同一天编辑保留原时间戳。熏听系数固化在记录上，0 表示不计时，缺省为 1。
function buildRecord(o, day, backfilled, previous, moved) {
  const record = {
    ...(previous || { id: genId() }), day, stageId: o.stageId || '', stageName: o.stageName || '',
    groupKey: o.groupKey || '', groupLabel: o.groupLabel || '', resourceId: o.resourceId || '',
    resourceName: o.resourceName || '', durationMinutes: Number(o.durationMinutes) || 0,
    remark: o.remark || ''
  }
  if (!previous || moved) record.timestamp = backfilled ? dayToTimestamp(day) : Date.now()
  if (backfilled) record.backfilled = true
  else delete record.backfilled
  const factor = listeningFactor(record.stageId, record.groupKey)
  if (factor === 1) delete record.factor
  else record.factor = factor
  return record
}

// 已有月分片且追加后未超限时只改当月，其余情况重新分片。
function addCheckin(opts) {
  const o = opts || {}, day = normalizeDay(o.day) || todayStr()
  const backfilled = !!o.backfilled || day !== todayStr()
  const record = buildRecord(o, day, backfilled)
  if (_isChunkMode()) {
    try {
      const key = _chunkKey(_dayToMonth(day)), chunk = storage.get(key)
      if (chunk && typeof chunk === 'object') {
        const list = Array.isArray(chunk[day]) ? chunk[day].slice() : []
        list.push(record)
        chunk[day] = list
        if (fits(chunk)) {
          if (storage.set(key, chunk) === false) throw new Error('chunk write failed')
          dataChanged.notify('add')
          return record
        }
      }
    } catch (e) {
      console.error('addCheckin fast path failed:', e)
    }
  }
  const all = getAll(), list = all[day] || []
  list.push(record)
  all[day] = list
  return saveAll(all, 'add') ? record : null
}

// 补录同一天的多条记录只写一次，汇总返回原始投入分钟数。
function addCheckinsOnDay(day, records) {
  day = normalizeDay(day)
  if (!day || !Array.isArray(records)) return null
  try {
    const all = getAll(), backfilled = day !== todayStr()
    const added = records.filter(Boolean).map(o => buildRecord(o, day, backfilled))
    if (!added.length) return null
    all[day] = (Array.isArray(all[day]) ? all[day] : []).concat(added)
    if (!saveAll(all, 'backfill')) return null
    const minutes = added.reduce((sum, r) => sum + r.durationMinutes, 0)
    return { ok: true, count: added.length, minutes, day }
  } catch (e) {
    console.error('addCheckinsOnDay failed:', e)
    return null
  }
}
const _getDefaultRemarks = () => storage.get(DEFAULT_REMARK_KEY) || {}
const resourceKey = (stageId, groupKey, id) => [stageId, groupKey, id].join('|')
function _saveDefaultRemarks(data) {
  storage.set(DEFAULT_REMARK_KEY, data)
  dataChanged.notify('remark')
}
function getDefaultRemark(stageId, groupKey, resourceId) {
  const all = _getDefaultRemarks()
  return all[resourceKey(stageId, groupKey, resourceId)] || ''
}
function saveDefaultRemark(stageId, groupKey, resourceId, remark) {
  const all = _getDefaultRemarks()
  const key = resourceKey(stageId, groupKey, resourceId)
  const text = String(remark || '').trim()
  if (text) {
    all[key] = text
  } else {
    delete all[key]
  }
  _saveDefaultRemarks(all)
}

function removeDefaultRemark(stageId, groupKey, resourceId) {
  const all = _getDefaultRemarks()
  const key = resourceKey(stageId, groupKey, resourceId)
  if (all[key] === undefined) return
  delete all[key]
  _saveDefaultRemarks(all)
}
const isYouquPlanEnabled = () => _pcGet(YOUQU_PLAN_KEY, '', true) !== false
const setYouquPlanEnabled = enabled => _pcSet(YOUQU_PLAN_KEY, '', !!enabled, 'setting')
const isListeningEnabled = () => storage.get(LISTENING_ENABLED_KEY) === true
function setListeningEnabled(enabled) {
  storage.set(LISTENING_ENABLED_KEY, !!enabled)
  dataChanged.notify('setting')
  return true
}
const getTargetMode = () => _pcGet(TARGET_MODE_KEY, '', '') === 'lower' ? 'lower' : 'upper'
const setTargetMode = mode => ['lower', 'upper'].includes(mode) && _pcSet(TARGET_MODE_KEY, '', mode, 'setting')
function cleanTargets(raw) {
  const out = {}
  if (raw && typeof raw === 'object') {
    for (const id in raw) {
      const h = Number(raw[id])
      if (id && isFinite(h) && h > 0) out[id] = h
    }
  }
  return out
}
const getCustomTargets = () => cleanTargets(_pcGet(TARGET_CUSTOM_KEY, '', null))
const getCustomTarget = id => getCustomTargets()[id]
const replaceCustomTargets = obj => _pcSet(TARGET_CUSTOM_KEY, '', cleanTargets(obj), 'setting')
const clearCustomTarget = id => setCustomTarget(id, 0)
const getTargetOption = id => ({ mode: getTargetMode(), custom: getCustomTarget(id) })

function setCustomTarget(id, hours) {
  if (!id) return false
  return replaceCustomTargets({ ...getCustomTargets(), [id]: hours })
}
function effectiveMinutes(record) {
  const r = record || {}
  const f = typeof r.factor === 'number' ? r.factor : 1
  return (Number(r.durationMinutes) || 0) * f
}
function forEachRecord(all, visit) {
  for (const day in all) {
    const list = all[day]
    if (Array.isArray(list)) for (const r of list) if (r) visit(r, day)
  }
}

// 阶段页按分组和资源名汇总，区分今日原始、今日有效和历史有效分钟。
function resourceTotals(stageId, day = todayStr()) {
  const minutes = {}, rawMinutes = {}, accumulated = {}
  forEachRecord(getAll(), (r, date) => {
    if (r.stageId !== stageId) return
    const key = r.groupKey + '|' + r.resourceName
    const effective = effectiveMinutes(r)
    accumulated[key] = (accumulated[key] || 0) + effective
    if (day !== date) return
    rawMinutes[key] = (rawMinutes[key] || 0) + (Number(r.durationMinutes) || 0)
    minutes[key] = (minutes[key] || 0) + effective
  })
  return { minutes, rawMinutes, accumulated }
}

function totalCountAll() {
  return Object.values(getAll()).reduce((n, list) => n + (Array.isArray(list) ? list.length : 0), 0)
}
function totalReadCountByStage(stageId) {
  return Object.values(getReadCountByStage(stageId)).reduce((total, count) => total + count, 0)
}
function locate(all, id) {
  if (!id) return null
  for (const day in all) {
    const list = all[day]
    if (!Array.isArray(list)) continue
    const index = list.findIndex(r => r && r.id === id)
    if (index >= 0) return { day, index, record: list[index] }
  }
  return null
}
function takeOut(all, { day, index }) {
  all[day].splice(index, 1)
  if (!all[day].length) delete all[day]
}

function deleteCheckin(id) {
  const all = getAll(), hit = locate(all, id)
  if (!hit) return false
  takeOut(all, hit)
  return saveAll(all, 'del')
}
function getCheckinById(id) {
  const hit = locate(getAll(), id)
  return hit && { ...hit.record, day: hit.record.day || hit.day }
}

// 跨日编辑需要重算时间戳和补录标记。删除旧位置和追加新位置共用一次保存。
function updateCheckin(id, opts) {
  const failure = { ok: false, moved: false, day: '', record: null }
  const o = opts || {}
  try {
    const all = getAll(), hit = locate(all, id)
    if (!hit) return failure
    const day = normalizeDay(o.day) || normalizeDay(hit.record.day) || hit.day
    const moved = day !== hit.day
    const backfilled = moved ? day !== todayStr() : !!hit.record.backfilled
    const record = buildRecord(o, day, backfilled, hit.record, moved)
    takeOut(all, hit)
    if (!Array.isArray(all[day])) all[day] = []
    all[day].push(record)
    if (!saveAll(all, 'edit')) return { ...failure, day: hit.day }
    return { ok: true, moved, day, record }
  } catch (e) {
    console.error('updateCheckin failed:', e)
    return failure
  }
}

function clearCheckinsByStage(stageId) {
  try {
    const all = getAll()
    let removed = 0
    const remain = {}
    for (const day in all) {
      const list = all[day]
      if (!Array.isArray(list)) continue
      const kept = list.filter(c => c && c.stageId !== stageId)
      removed += list.length - kept.length
      if (kept.length > 0) remain[day] = kept
    }
    const counts = getReadCounts(), prefix = `${stageId}|`
    const keys = Object.keys(counts).filter(k => k.startsWith(prefix))
    keys.forEach(k => { delete counts[k] })
    if (keys.length) replaceReadCounts(counts)
    const done = getCompletedStages()
    const di = done.indexOf(stageId)
    if (di >= 0) {
      done.splice(di, 1)
      _pcSet(STAGE_DONE_KEY, '', done)
    }
    if (removed > 0) saveAll(remain, 'clear')
    return removed
  } catch (e) {
    return 0
  }
}

function getStageMinutes(stageId) {
  let minutes = 0
  forEachRecord(getAll(), r => { if (r.stageId === stageId) minutes += effectiveMinutes(r) })
  return minutes
}
function getAccumulatedMinutes(stageId) {
  const stageNumber = id => Number((/^regular_(\d+)$/.exec(id) || [])[1])
  const limit = stageNumber(stageId)
  let minutes = 0
  forEachRecord(getAll(), r => {
    if (stageNumber(r.stageId) <= (isNaN(limit) ? 6 : limit)) minutes += effectiveMinutes(r)
  })
  return minutes
}
function fmtMinutes(totalMin) {
  const m = Math.round(Number(totalMin) || 0)
  if (m <= 0) return '0m'
  if (m < 60) return `${m}m`
  const h = Math.floor(m / 60), rm = m % 60
  return rm ? `${h}h${rm}m` : `${h}h`
}
function fmtMinutesCN(totalMin) {
  const m = Math.round(Number(totalMin) || 0), h = Math.floor(m / 60), mm = m % 60
  if (h > 0 && mm > 0) return `${h}小时${mm}分钟`
  if (h > 0) return `${h}小时`
  return `${mm}分钟`
}
function getReadCounts() {
  const v = _pcGet(READ_COUNT_KEY, '', null)
  return v && typeof v === 'object' ? v : {}
}

function replaceReadCounts(data) {
  return _pcSet(READ_COUNT_KEY, '', data && typeof data === 'object' ? data : {}, 'read')
}
function changeReadCount(key, increase) {
  const all = getReadCounts()
  const next = increase ? (all[key] || 0) + 1 : (Number(all[key]) || 0) - 1
  if (next > 0 || increase) all[key] = next
  else delete all[key]
  replaceReadCounts(all)
  return increase || next > 0 ? next : 0
}
const incrementReadCount = (...args) => changeReadCount(resourceKey(...args), true)
const decrementReadCount = (...args) => changeReadCount(resourceKey(...args), false)
function getReadCountByStage(stageId) {
  const all = getReadCounts(), result = {}, prefix = `${stageId}|`
  for (const key in all) {
    if (String(key).indexOf(prefix) === 0) result[String(key).substring(prefix.length)] = all[key]
  }
  return result
}

// 读完次数迁移时相加，备注优先保留目标键已有的内容。
function moveKeys(map, targetOf, save, merge, keys = Object.keys(map)) {
  let changed = false
  for (const key of keys) {
    if (map[key] === undefined) continue
    const next = targetOf(key)
    if (!next || next === key) continue
    map[next] = merge(map[next], map[key])
    delete map[key]
    changed = true
  }
  if (changed) save(map)
  return changed
}
function migrateKeys(targetOf, keys) {
  const counts = moveKeys(getReadCounts(), targetOf, replaceReadCounts, (a, b) => (a || 0) + (b || 0), keys)
  const remarks = moveKeys(_getDefaultRemarks(), targetOf, _saveDefaultRemarks, (a, b) => a || b, keys)
  return counts || remarks
}
let _idsMigrated = false
function migrateResourceKeysToId(force) {
  if (_idsMigrated && !force) return false
  const ids = new Map()
  for (const route of Object.values(ROUTES)) {
    for (const stage of route.stages) {
      for (const group in stage.resources) {
        for (const item of stage.resources[group]) {
          ids.set(resourceKey(stage.stage_id, group, item.name), resourceKey(stage.stage_id, group, item.id))
        }
      }
    }
  }
  const changed = migrateKeys(key => ids.get(key))
  _idsMigrated = true
  return changed
}

// 自定义资源改名或迁组时按 ID 追溯。老记录缺少 ID 才使用原阶段、分组和名称。
function migrateResourceRecords(opts) {
  const o = opts || {}, resourceId = o.resourceId || ''
  const resourceName = o.resourceName || ''
  const toResourceName = o.toResourceName || resourceName
  if (!resourceId && !resourceName) return { ok: false }
  const targetKey = resourceKey(o.toStageId, o.toGroupKey, resourceId || toResourceName)
  const oldKeys = [resourceId, resourceName].filter(Boolean).map(k => resourceKey(o.fromStageId, o.fromGroupKey, k))
  try {
    const all = getAll()
    let recordsChanged = false
    forEachRecord(all, r => {
      const same = r.resourceId ? r.resourceId === resourceId
        : r.stageId === o.fromStageId && r.groupKey === o.fromGroupKey && r.resourceName === resourceName
      if (!same) return
      Object.assign(r, {
        stageId: o.toStageId, stageName: o.toStageName, groupKey: o.toGroupKey,
        groupLabel: o.toGroupLabel, resourceName: toResourceName
      })
      if (resourceId) r.resourceId = resourceId
      recordsChanged = true
    })
    if (recordsChanged && !saveAll(all, 'migrate')) return { ok: false }
    // 先迁 ID 键，后迁旧名称键，避免旧备注覆盖新备注。
    migrateKeys(() => targetKey, oldKeys)
    return { ok: true }
  } catch (e) {
    console.error('migrateResourceRecords failed:', e)
    return { ok: false }
  }
}

function getCurrentRouteId() {
  const id = _pcGet(CURRENT_ROUTE_KEY, '', '')
  return ROUTES[id] ? id : 'regular'
}
function setCurrentRouteId(id) { return _pcSet(CURRENT_ROUTE_KEY, '', ROUTES[id] ? id : 'regular', 'route') }
const getCurrentRoute = () => ROUTES[getCurrentRouteId()] || ROUTES.regular
const _currentStageSeg = () => '_' + getCurrentRouteId()

// 常规路线兼容最早的全局单键。大循环有自己的阶段槽位。
function getCurrentStage() {
  const saved = _pcGet(CURRENT_STAGE_KEY, _currentStageSeg(), null)
  if (saved) return saved
  if (!_isPrimaryChild() || getCurrentRouteId() !== 'regular') return null
  const legacy = storage.get(CURRENT_STAGE_KEY)
  if (legacy && _pcSet(CURRENT_STAGE_KEY, _currentStageSeg(), legacy)) storage.remove(CURRENT_STAGE_KEY)
  return legacy || null
}
const setCurrentStage = stage => _pcSet(CURRENT_STAGE_KEY, _currentStageSeg(), stage, 'stage')
function clearCurrentStage() {
  storage.remove(CURRENT_STAGE_KEY + _childSeg() + _currentStageSeg())
  dataChanged.notify('stage')
  return true
}
function getCurrentStagesMap() {
  return {
    regular: _pcGet(CURRENT_STAGE_KEY, '_regular', null),
    bigloop: _pcGet(CURRENT_STAGE_KEY, '_bigloop', null)
  }
}
function restoreCurrentStages(map) {
  if (!map || typeof map !== 'object') return false
  if (map.regular) _pcSet(CURRENT_STAGE_KEY, '_regular', map.regular)
  if (map.bigloop) _pcSet(CURRENT_STAGE_KEY, '_bigloop', map.bigloop)
  dataChanged.notify('stage')
  return true
}

function getCompletedStages() {
  const arr = _pcGet(STAGE_DONE_KEY, '', null)
  return Array.isArray(arr) ? arr : []
}
function isStageDone(stageId) {
  if (!stageId) return false
  return getCompletedStages().indexOf(stageId) >= 0
}
function markStageDone(stageId) {
  if (!stageId) return false
  const list = getCompletedStages()
  if (list.indexOf(stageId) >= 0) return true
  list.push(stageId)
  return setCompletedStages(list)
}
const setCompletedStages = list => _pcSet(STAGE_DONE_KEY, '', Array.isArray(list) ? list : [], 'stage')

// 切换面板需要同时显示所有孩子，读取指定孩子的数据时不切换当前孩子。
function getChildSummary(childId) {
  const summary = { count: 0, minutes: 0, todayCount: 0 }
  if (!childId) return summary
  const today = todayStr(), mainKey = STORAGE_KEY + '_' + childId
  const chunkPrefix = storage.realKey(CHUNK_PREFIX + childId + '_')
  const fold = data => forEachRecord(data, (r, day) => {
    summary.count++
    summary.minutes += effectiveMinutes(r)
    if (day === today) summary.todayCount++
  })
  fold(storage.get(mainKey))
  try {
    for (const key of wx.getStorageInfoSync().keys) {
      if (key.startsWith(chunkPrefix) && !key.startsWith(chunkPrefix + TMP_CHUNK_SUB)) fold(storage.getRaw(key))
    }
  } catch (e) {}
  return summary
}
const CHILD_KEYS = [READ_COUNT_KEY, STAGE_DONE_KEY, TARGET_MODE_KEY, TARGET_CUSTOM_KEY, YOUQU_PLAN_KEY]
function removeChildData(childId) {
  if (!childId) return 0
  const key = base => storage.realKey(base + '_' + childId)
  const chunkPrefix = key(STORAGE_KEY) + '_', stagePrefix = key(CURRENT_STAGE_KEY) + '_'
  const keys = new Set([STORAGE_KEY, CURRENT_ROUTE_KEY, ...CHILD_KEYS].map(key))
  for (const id of Object.keys(ROUTES)) keys.add(stagePrefix + id)
  try {
    for (const k of wx.getStorageInfoSync().keys) {
      if (k.startsWith(chunkPrefix) || k.startsWith(stagePrefix)) keys.add(k)
    }
  } catch (e) {}
  keys.forEach(storage.removeRaw)
  return keys.size
}

function migrateLegacyData() {
  if (!getActiveChildId()) return
  _migrateLegacyCheckins()
  getCurrentStage()
  getCurrentStagesMap()
  for (const base of CHILD_KEYS) _pcGet(base, '', null)
  require('./customResources.js').migrateLegacyData()
}
module.exports = {
  DEFAULT_REMARK_KEY, READ_COUNT_KEY, CURRENT_STAGE_KEY, todayStr, normalizeDay, dayToTimestamp, addCheckin,
  addCheckinsOnDay, getCheckinById, updateCheckin, deleteCheckin, clearCheckinsByStage,
  getAll, forEachRecord, totalCountAll, totalReadCountByStage, resourceTotals, fmtMinutes, fmtMinutesCN,
  getDefaultRemark, saveDefaultRemark, removeDefaultRemark, incrementReadCount, decrementReadCount,
  getReadCountByStage, getReadCounts, replaceReadCounts, migrateResourceKeysToId, migrateResourceRecords,
  migrateLegacyData, removeChildData, getChildSummary, getCurrentStagesMap, restoreCurrentStages,
  getCurrentStage, setCurrentStage, clearCurrentStage, getCurrentRouteId, setCurrentRouteId, getCurrentRoute,
  getCompletedStages, isStageDone, markStageDone, setCompletedStages, saveAll, isYouquPlanEnabled,
  setYouquPlanEnabled, isListeningEnabled, setListeningEnabled, getTargetMode, setTargetMode, getCustomTargets,
  getCustomTarget, setCustomTarget, clearCustomTarget, replaceCustomTargets, getTargetOption, effectiveMinutes,
  getStageMinutes, getAccumulatedMinutes
}
