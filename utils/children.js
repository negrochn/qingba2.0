const storage = require('./storage.js')
const dataChanged = require('./dataChanged.js')
const CHILDREN_KEY = 'qingba_children'
const ACTIVE_CHILD_KEY = 'qingba_active_child_id'
const MAX_CHILDREN = 5, MAX_NAME_LEN = 8, DEFAULT_NAME = '宝宝'
const AVATAR_COLORS = ['green', 'blue', 'orange', 'purple', 'pink']
function _readList() {
  const list = storage.get(CHILDREN_KEY)
  return Array.isArray(list) ? list.filter(c => c && c.id) : []
}
function _saveList(list) {
  const ok = storage.set(CHILDREN_KEY, list || [])
  if (ok) dataChanged.notify('child')
  return ok
}
function genChildId() { return 'ch_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8) }
function ensureInit() {
  let list = _readList()
  if (list.length === 0) {
    list = [{ id: genChildId(), name: DEFAULT_NAME, color: AVATAR_COLORS[0], createdAt: Date.now() }]
    _saveList(list)
  }
  const active = getActiveChildId()
  if (!active || !list.some(c => c.id === active)) {
    storage.set(ACTIVE_CHILD_KEY, list[0].id)
  }
  return list
}

function getChildren() { return _readList() }
function getActiveChildId() { return storage.get(ACTIVE_CHILD_KEY) || '' }
function getPrimaryChildId() {
  const list = _readList()
  return list.length ? list[0].id : ''
}
function getActiveChild() {
  const list = _readList(), id = getActiveChildId()
  return list.find(c => c.id === id) || list[0] || null
}
function isMultiChild() { return _readList().length > 1 }

// 与输入框截断规则一致，西文占半格，汉字占一格。
function nameWidth(str) {
  let w = 0
  for (const ch of String(str || '')) {
    w += ch.codePointAt(0) > 0xff ? 1 : 0.5
  }
  return w
}
function clipName(str) {
  let w = 0, out = ''
  for (const ch of String(str || '')) {
    w += ch.codePointAt(0) > 0xff ? 1 : 0.5
    if (w > MAX_NAME_LEN) break
    out += ch
  }
  return out
}
function _validateName(nm) {
  if (!nm) return '请输入昵称'
  if (nameWidth(nm) > MAX_NAME_LEN) return '昵称最多8个汉字或16个字母'
  return ''
}
function addChild(name) {
  const nm = String(name || '').trim(), err = _validateName(nm)
  if (err) return { ok: false, error: err }
  const list = _readList()
  if (list.length >= MAX_CHILDREN) return { ok: false, error: `最多添加 ${MAX_CHILDREN} 个孩子` }
  const child = {
    id: genChildId(), name: nm, color: AVATAR_COLORS[list.length % AVATAR_COLORS.length],
    createdAt: Date.now()
  }
  list.push(child)
  if (!_saveList(list)) return { ok: false, error: '保存失败' }
  storage.set(ACTIVE_CHILD_KEY, child.id)
  return { ok: true, child }
}

function renameChild(id, name) {
  const nm = String(name || '').trim(), err = _validateName(nm)
  if (err) return { ok: false, error: err }
  const list = _readList()
  const hit = list.find(c => c.id === id)
  if (!hit) return { ok: false, error: '孩子不存在' }
  if (hit.name === nm) return { ok: true }
  hit.name = nm
  if (!_saveList(list)) return { ok: false, error: '保存失败' }
  return { ok: true }
}

// 最后一个孩子不可删。先清理关联数据，再更新名单和当前孩子。
function removeChild(id) {
  const list = _readList()
  const idx = list.findIndex(c => c.id === id)
  if (idx < 0) return { ok: false, error: '孩子不存在' }
  if (list.length <= 1) return { ok: false, error: '至少保留一个孩子' }
  try {
    require('./checkin.js').removeChildData(id)
    require('./customResources.js').removeChildData(id)
    require('./resourcePrefs.js').removeChildData(id)
  } catch (e) {
    console.error('removeChild cascade failed:', e)
    return { ok: false, error: '数据清理失败，请重试' }
  }
  list.splice(idx, 1)
  if (!_saveList(list)) return { ok: false, error: '保存失败' }
  const active = getActiveChildId()
  if (active === id || !list.some(c => c.id === active)) {
    storage.set(ACTIVE_CHILD_KEY, list[0].id)
  }
  return { ok: true }
}
function switchChild(id) {
  const list = _readList()
  const hit = list.find(c => c.id === id)
  if (!hit) return { ok: false, error: '孩子不存在' }
  if (getActiveChildId() === id) return { ok: true, child: hit }
  try { storage.set(ACTIVE_CHILD_KEY, id) } catch (e) { return { ok: false, error: '保存失败' } }
  return { ok: true, child: hit }
}

module.exports = {
  CHILDREN_KEY, ACTIVE_CHILD_KEY, MAX_CHILDREN, MAX_NAME_LEN, DEFAULT_NAME, AVATAR_COLORS, clipName,
  genChildId, ensureInit, getChildren, getActiveChildId, getPrimaryChildId, getActiveChild, isMultiChild,
  addChild, renameChild, removeChild, switchChild
}
