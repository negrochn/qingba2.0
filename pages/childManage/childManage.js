const { themedPage, toast } = require('../../utils/page')
const swipeRows = require('../../utils/swipe')
const children = require('../../utils/children.js')
const checkin = require('../../utils/checkin.js')
const ACT_W = 150
function fmtHours(minutes) {
  const v = Number(minutes) / 60
  if (!v) return '0'
  return v % 1 === 0 ? String(v) : v.toFixed(1)
}

Page(themedPage({
  data: {
    items: [], childCount: 0, maxChildren: children.MAX_CHILDREN, isFull: false, _curSwipePath: '',
    _touchStartX: 0, _touchStartY: 0, sheetVisible: false, sheetMode: 'add', sheetTitle: '添加孩子', editId: '',
    nameInput: '', deleteVisible: false, deleteId: '', deleteName: '', deleteInput: '', deleteReady: false
  },
  onShow() { this._refresh() },
  _refresh() {
    const list = children.getChildren(), activeId = children.getActiveChildId()
    const canDelete = list.length > 1
    const items = list.map((c, i) => {
      const s = checkin.getChildSummary(c.id)
      return {
        id: c.id, name: c.name, initial: String(c.name || '').trim().charAt(0) || '·', color: c.color,
        descText: s.count > 0 ? `打卡 ${s.count} 条 · 累计 ${fmtHours(s.minutes)} 小时` : '还未开始打卡',
        active: c.id === activeId, canDelete, _limit: canDelete ? -(ACT_W * 2) : -ACT_W, _dx: 0, _anim: true,
        _path: `items[${i}]`
      }
    })
    this.setData({ items, childCount: items.length, isFull: items.length >= children.MAX_CHILDREN })
  },
  onPickChild(e) {
    const id = e.currentTarget.dataset.id
    const hit = this.data.items.find(it => it.id === id)
    if (!hit) return
    if (hit._dx) {
      this.setData({ [hit._path + '._dx']: 0, [hit._path + '._anim']: true })
      return
    }
    if (hit.active) return
    const res = children.switchChild(id)
    if (!res.ok) return toast(res.error || '切换失败')
    toast(`已切换到${hit.name}`)
    this._refresh()
  },
  ...swipeRows((data, visit) => { data.items.forEach(row => visit(row, row._path, -row._limit)) }),

  onSwipeRename(e) {
    const id = e.currentTarget.dataset.id
    const hit = this.data.items.find(it => it.id === id)
    if (!hit) return
    this.setData({ sheetVisible: true, sheetMode: 'rename', sheetTitle: '改名', editId: id, nameInput: hit.name })
  },
  onSwipeDelete(e) {
    const id = e.currentTarget.dataset.id
    const hit = this.data.items.find(it => it.id === id)
    if (!hit) return
    if (!hit.canDelete) return toast('至少保留一个孩子')
    this.setData({ deleteVisible: true, deleteId: id, deleteName: hit.name, deleteInput: '', deleteReady: false })
  },
  openAdd() {
    if (this.data.isFull) return toast(`最多 ${children.MAX_CHILDREN} 个孩子`)
    this.setData({ sheetVisible: true, sheetMode: 'add', sheetTitle: '添加孩子', editId: '', nameInput: '' })
  },
  closeSheet() { this.setData({ sheetVisible: false }) },
  onNameInput(e) { this.setData({ nameInput: e.detail.value }) },
  onNameBlur(e) {
    const v = String(e.detail.value || '').trim()
    const clipped = children.clipName(v)
    if (clipped !== v) {
      this.setData({ nameInput: clipped })
      toast('最多8个汉字或16个字母')
    }
  },
  submitSheet() {
    const isEdit = this.data.sheetMode === 'rename'
    const res = isEdit
      ? children.renameChild(this.data.editId, this.data.nameInput)
      : children.addChild(this.data.nameInput)
    if (!res.ok) return toast(res.error || '保存失败')
    this.setData({ sheetVisible: false })
    this._refresh()
  },

  onDeleteInput(e) {
    const v = String(e.detail.value || '').trim()
    this.setData({ deleteInput: v, deleteReady: v !== '' && v === this.data.deleteName })
  },
  closeDelete() { this.setData({ deleteVisible: false }) },
  confirmDelete() {
    if (!this.data.deleteReady) return
    const wasActive = children.getActiveChildId() === this.data.deleteId
    const res = children.removeChild(this.data.deleteId)
    if (!res.ok) return toast(res.error || '删除失败')
    this.setData({ deleteVisible: false })
    this._refresh()
    toast(wasActive ? '已删除，切换为剩余孩子' : '已删除')
  }
}))
