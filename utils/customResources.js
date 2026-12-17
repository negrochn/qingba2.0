const checkin = require('./checkin.js')
const storage = require('./storage.js')
const dataChanged = require('./dataChanged.js')
const { getStageById, resourceLabels } = require('./data.js')
const { getActiveChildId, getPrimaryChildId } = require('./children.js')
const STORAGE_KEY = 'qingba_custom_resources'
const MAX_NAME_LEN = 20, MAX_PER_STAGE = 50
const FORBIDDEN_CHAR = '|'
function _storageKey() { return STORAGE_KEY + '_' + (getActiveChildId() || '') }
function _isPrimary() {
  const pid = getPrimaryChildId()
  return !!pid && pid === getActiveChildId()
}
function genId() { return 'u_' + Date.now().toString(36) + Math.random().toString(36).slice(2, 7) }
function _normalizeName(name) {
  if (name === undefined || name === null) return ''
  return String(name).trim()
}
function isGroupAvailable(stageId, groupKey) {
  const stage = getStageById(stageId)
  if (!stage) return false
  return Array.isArray((stage.resources || {})[groupKey])
}
function getAll() {
  const key = _storageKey()
  let value = storage.get(key)
  const valid = v => v && typeof v === 'object' && !Array.isArray(v)
  if ((value === '' || value == null) && _isPrimary()) {
    value = storage.get(STORAGE_KEY)
    if (valid(value) && storage.set(key, value)) storage.remove(STORAGE_KEY)
  }
  return valid(value) ? value : {}
}

function _saveAll(data) {
  const ok = storage.set(_storageKey(), data || {})
  if (ok) dataChanged.notify('resource')
  return ok
}
function migrateLegacyData() { getAll() }
function removeChildData(id) { if (id) storage.remove(STORAGE_KEY + '_' + id) }
const getByStage = id => getAll()[id] || {}
function countByStage(stageId) {
  const byGroup = getByStage(stageId)
  let n = 0
  for (const g in byGroup) {
    if (Array.isArray(byGroup[g])) n += byGroup[g].length
  }
  return n
}
function findById(id) {
  if (!id) return null
  const all = getAll()
  for (const stageId in all) {
    const byGroup = all[stageId] || {}
    for (const groupKey in byGroup) {
      const list = byGroup[groupKey]
      if (!Array.isArray(list)) continue
      const index = list.findIndex(it => it && it.id === id)
      if (index >= 0) return { stageId, groupKey, index, resource: list[index] }
    }
  }
  return null
}

function _validateName(nm) {
  if (!nm) return '请输入资源名称'
  if ([...nm].length > MAX_NAME_LEN) return `名称不超过 ${MAX_NAME_LEN} 字`
  if (nm.indexOf(FORBIDDEN_CHAR) >= 0) return `名称不能包含 ${FORBIDDEN_CHAR} 符号`
  return ''
}

// 新增与改名、迁组共用校验。移动前先迁移记录、读完次数和备注。
function saveResource(opts, found) {
  const { stageId, groupKey, name } = opts || {}
  const nm = _normalizeName(name), error = _validateName(nm)
  if (error) return { ok: false, error }
  if (!isGroupAvailable(stageId, groupKey)) return { ok: false, error: '归属分组不存在' }
  const sameStage = found && stageId === found.stageId
  const samePlace = sameStage && groupKey === found.groupKey
  if (!samePlace && countByStage(stageId) - (sameStage ? 1 : 0) >= MAX_PER_STAGE) {
    return { ok: false, error: '每个阶段最多 ' + MAX_PER_STAGE + ' 个自定义资源' }
  }
  const all = getAll()
  if (!all[stageId]) all[stageId] = {}
  if (!Array.isArray(all[stageId][groupKey])) all[stageId][groupKey] = []
  const list = all[stageId][groupKey]
  if (list.some(it => it && (!found || it.id !== found.resource.id) && it.name === nm)) {
    return { ok: false, error: '该分组下已有同名资源' }
  }
  if (found && (!samePlace || nm !== found.resource.name)) {
    const migrated = checkin.migrateResourceRecords({
      resourceId: found.resource.id, resourceName: found.resource.name, fromStageId: found.stageId,
      fromGroupKey: found.groupKey, toStageId: stageId, toGroupKey: groupKey, toResourceName: nm,
      toStageName: getStageById(stageId).stage_name, toGroupLabel: resourceLabels[groupKey] || groupKey
    })
    if (!migrated.ok) return { ok: false, error: '历史数据迁移失败，请重试' }
  }
  if (found) all[found.stageId][found.groupKey].splice(found.index, 1)
  const id = found ? found.resource.id : genId()
  const resource = { id, name: nm, createdAt: (found && found.resource.createdAt) || Date.now() }
  list.push(resource)
  if (!_saveAll(all)) return { ok: false, error: '保存失败' }
  return found ? { ok: true } : { ok: true, resource }
}
const add = opts => saveResource(opts)

function update(id, opts) {
  const found = findById(id)
  return found ? saveResource(opts, found) : { ok: false, error: '资源不存在' }
}
function remove(id) {
  const found = findById(id)
  if (!found) return { ok: false, error: '资源不存在' }
  const all = getAll()
  const list = all[found.stageId] && all[found.stageId][found.groupKey]
  if (Array.isArray(list)) {
    const idx = list.findIndex(it => it && it.id === id)
    if (idx >= 0) list.splice(idx, 1)
    if (list.length === 0) delete all[found.stageId][found.groupKey]
  }
  if (all[found.stageId] && Object.keys(all[found.stageId]).length === 0) delete all[found.stageId]
  if (!_saveAll(all)) return { ok: false, error: '保存失败' }
  return { ok: true }
}
function replaceAll(data) {
  const src = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {}
  return _saveAll(src)
}

// 合并按同阶段同分组的资源名去重，历史快照中的资源 ID 要保留。
function mergeAll(data) {
  const src = (data && typeof data === 'object' && !Array.isArray(data)) ? data : {}
  const all = getAll()
  let added = 0
  for (const stageId in src) {
    const byGroup = src[stageId] || {}
    for (const groupKey in byGroup) {
      if (!isGroupAvailable(stageId, groupKey)) continue
      const incoming = byGroup[groupKey]
      if (!Array.isArray(incoming)) continue
      if (!all[stageId]) all[stageId] = {}
      if (!Array.isArray(all[stageId][groupKey])) all[stageId][groupKey] = []
      const list = all[stageId][groupKey]
      incoming.forEach(it => {
        if (!it || !it.name) return
        const nm = _normalizeName(it.name)
        if (!nm || nm.length > MAX_NAME_LEN || nm.indexOf(FORBIDDEN_CHAR) >= 0) return
        if (list.some(x => x && x.name === nm)) return
        if (countByStage(stageId) >= MAX_PER_STAGE) return
        list.push({ id: it.id || genId(), name: nm, createdAt: it.createdAt || Date.now() })
        added++
      })
      if (list.length === 0) delete all[stageId][groupKey]
    }
  }
  _saveAll(all)
  return { added }
}

module.exports = {
  MAX_NAME_LEN, getAll, getByStage, findById, add, update, remove,
  replaceAll, mergeAll, migrateLegacyData, removeChildData
}
