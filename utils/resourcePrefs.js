const { getActiveChildId } = require('./children')
const storage = require('./storage')
const HIDDEN = 'qingba_hidden_resources_', ORDER = 'qingba_resource_order_'
function read(prefix) {
  const v = storage.get(prefix + getActiveChildId())
  return v && typeof v === 'object' && !Array.isArray(v) ? v : {}
}
function save(prefix, map) {
  const key = prefix + getActiveChildId()
  if (Object.keys(map).length) storage.set(key, map)
  else storage.remove(key)
  return { ok: true }
}
const getHiddenMap = () => read(HIDDEN)
const getOrderMap = () => read(ORDER)
function hide(id) {
  if (!id) return { ok: false, error: '参数缺失' }
  return save(HIDDEN, { ...getHiddenMap(), [id]: true })
}
function unhide(id) {
  if (!id) return { ok: false }
  const map = getHiddenMap()
  if (!map[id]) return { ok: true }
  delete map[id]
  return save(HIDDEN, map)
}
function saveGroupOrder(stageId, groupKey, ids) {
  if (!stageId || !groupKey) return { ok: false, error: '参数缺失' }
  const unique = [...new Set((Array.isArray(ids) ? ids : []).filter(id => typeof id === 'string' && id))]
  const all = getOrderMap(), groups = all[stageId] || {}
  if (unique.length) groups[groupKey] = unique
  else delete groups[groupKey]
  if (Object.keys(groups).length) all[stageId] = groups
  else delete all[stageId]
  return save(ORDER, all)
}

function removeChildData(id) {
  if (!id) return
  storage.remove(HIDDEN + id)
  storage.remove(ORDER + id)
}
module.exports = { getHiddenMap, getOrderMap, hide, unhide, saveGroupOrder, removeChildData }
