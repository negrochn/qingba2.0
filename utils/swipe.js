// visit(data, callback) 逐行传入行数据、setData 路径和操作区宽度。拖动期间只更新当前行。
module.exports = function swipeRows(visit, { indexed = false, stage = false, hideIndex = false } = {}) {
  function reset(patch, row, path) {
    if (!row._dx) return
    patch[path + '._dx'] = 0
    patch[path + '._anim'] = true
  }
  function start(e) {
    const { idx, path, swipeable } = e.currentTarget.dataset
    const key = indexed ? 'records[' + Number(idx) + ']' : path
    this._drag = null
    if (!key || (stage && !swipeable)) return
    const { clientX: x, clientY: y } = e.touches[0]
    const patch = { _touchStartX: x }
    if (!stage) patch._touchStartY = y
    if (indexed) patch._curSwipeIdx = Number(idx)
    else {
      patch._curSwipePath = key
      this._moved = false
      this._lastDx = 0
    }
    visit(this.data, (row, rowPath, width) => {
      if (rowPath !== key) reset(patch, row, rowPath)
      else this._drag = { key, width, dx: row._dx || 0, x, y }
    })
    if (this._drag) patch[key + '._anim'] = false
    this.setData(patch)
  }
  function move(e) {
    const drag = this._drag
    if (!drag) return
    const t = e.touches[0], delta = t.clientX - drag.x
    const dx = Math.min(10, Math.max(-drag.width - 20, delta * 2))
    if (Math.abs(dx) > 10) {
      this._moved = true
      if (hideIndex && !this.data._idxHide && Math.abs(delta) > Math.abs(t.clientY - drag.y)) {
        this.setData({ _idxHide: true })
      }
    }
    if (this._swipePath === drag.key && Math.abs(dx - this._lastDx) < 2) return
    this._swipePath = drag.key
    this._lastDx = drag.dx = dx
    this.setData({ [drag.key + '._dx']: dx })
  }

  // 手指越过操作区半宽时吸附展开。资源页的索引条在滑开期间隐藏。
  function end() {
    if (!this._drag) return
    const { dx, key, width } = this._drag
    this._drag = null
    const target = dx <= -width / 2 ? -width : 0
    const patch = { [key + '._dx']: target, [key + '._anim']: true }
    if (indexed) patch._curSwipeIdx = -1
    else patch._curSwipePath = ''
    if (hideIndex) patch._idxHide = target !== 0
    this.setData(patch)
  }
  function close() {
    const patch = {}
    visit(this.data, (row, path) => reset(patch, row, path))
    if (Object.keys(patch).length) this.setData(patch)
  }
  return stage
    ? { onSwipeStart: start, onSwipeMove: move, onSwipeEnd: end, _closeSwipe: close }
    : { onTouchStart: start, onTouchMove: move, onTouchEnd: end }
}
