const { getStageById, resourceLabels, LISTENING_GROUP_KEY } = require('./data.js')
const { GROUP_KEY_ALIAS } = require('./bigloop_route.js')
const customResources = require('./customResources.js')
const resourcePrefs = require('./resourcePrefs.js')
const checkin = require('./checkin.js')
const GROUP_ORDER = Object.keys(resourceLabels)

// 已知分组按标签表排序，历史分组保留原顺序。
function orderedGroups(resources) {
  const keys = Object.keys(resources).filter(k => Array.isArray(resources[k]))
  return GROUP_ORDER.filter(k => keys.includes(k)).concat(keys.filter(k => !GROUP_ORDER.includes(k)))
}
function getStageGroupKeys(stageId) {
  const stage = getStageById(stageId)
  if (!stage) return []
  const keys = orderedGroups(stage.resources)
  return checkin.isListeningEnabled() ? keys : keys.filter(k => k !== LISTENING_GROUP_KEY)
}
function getGroupLabel(groupKey) { return resourceLabels[groupKey] || groupKey }

// 已排序的资源排在前面，快照之外的新增资源按默认顺序追加。
function _applyOrder(list, orderIds) {
  const pos = {}
  orderIds.forEach((id, i) => {
    if (typeof id === 'string' && id && pos[id] === undefined) pos[id] = i
  })
  const known = list.filter(it => pos[it.id] !== undefined).sort((a, b) => pos[a.id] - pos[b.id])
  const rest = list.filter(it => pos[it.id] === undefined)
  return known.concat(rest)
}
function getStageResources(stageId, opts) {
  const includeHidden = !!(opts && opts.includeHidden)
  const stage = getStageById(stageId)
  if (!stage) return {}
  const out = {}, res = stage.resources || {}
  getStageGroupKeys(stageId).forEach(k => {
    out[k] = (res[k] || []).map(it => ({ id: it.id, name: it.name, custom: false }))
  })
  const custom = customResources.getByStage(stageId) || {}
  for (const groupKey in custom) {
    let gk = groupKey
    if (!out[gk]) {
      const aliased = GROUP_KEY_ALIAS[groupKey]
      if (aliased && out[aliased]) gk = aliased
    }
    if (!out[gk]) continue
    const list = custom[groupKey]
    if (!Array.isArray(list)) continue
    list.forEach(it => {
      if (!it || !it.id || !it.name) return
      out[gk].push({ id: it.id, name: it.name, custom: true })
    })
  }
  const hidden = includeHidden ? {} : resourcePrefs.getHiddenMap()
  const orderMap = resourcePrefs.getOrderMap()[stageId] || {}
  for (const gk in out) {
    let list = out[gk]
    if (!includeHidden && list.length) list = list.filter(it => !hidden[it.id])
    const orderIds = orderMap[gk]
    if (Array.isArray(orderIds) && orderIds.length) list = _applyOrder(list, orderIds)
    out[gk] = list
  }
  return out
}

// 保留原本为空的分组占位，资源全部隐藏后才去掉分组。
function getStageGroups(stageId) {
  const full = getStageResources(stageId, { includeHidden: true })
  const hidden = resourcePrefs.getHiddenMap()
  const groups = []
  for (const key of Object.keys(full)) {
    const items = full[key].filter(it => !hidden[it.id])
    if (items.length || !full[key].length) groups.push({ key, label: getGroupLabel(key), items, clickable: true })
  }
  return groups
}
module.exports = { GROUP_ORDER, orderedGroups, getStageById, getStageGroupKeys, getGroupLabel, getStageResources, getStageGroups }
