const { themedPage, toast } = require('../../utils/page')
const resourcePrefs = require('../../utils/resourcePrefs.js')
const resources = require('../../utils/resources.js')
const customResources = require('../../utils/customResources.js')

Page(themedPage({
  data: { stageId: '', groupKey: '', label: '', items: [], svTop: 0, svLocked: false },
  onLoad(options) {
    const stageId = decodeURIComponent(options.stageId || '')
    const groupKey = decodeURIComponent(options.groupKey || '')
    const label = decodeURIComponent(options.label || '')
    this.setData({ stageId, groupKey, label })
    if (label) wx.setNavigationBarTitle({ title: label })
    this._loadItems()
  },
  onReady() { this._measureSortSv() },
  onHide() { this._teardownDrag() },
  onUnload() { this._teardownDrag() },
  _loadItems() {
    const { stageId, groupKey } = this.data
    const full = resources.getStageResources(stageId, { includeHidden: true })
    let list = full[groupKey]
    if (!list || !list.length) {
      const byGroup = customResources.getByStage(stageId) || {}
      list = (byGroup[groupKey] || []).map(it => ({ id: it.id, name: it.name, custom: true }))
    }
    list = Array.isArray(list) ? list : []
    if (list.length < 2) {
      toast('该分组暂无可排序的资源')
      setTimeout(() => wx.navigateBack(), 600)
      return
    }
    this._sortOrder = list.map((_, i) => i)
    const hidden = resourcePrefs.getHiddenMap()
    this.setData({
      items: list.map(it => ({ id: it.id, name: it.name, custom: !!it.custom, _hid: !!hidden[it.id], _y: 0, _drag: false, _anim: true })),
      svTop: 0
    })
    this._svCurTop = 0
  },

  _measureSortSv() {
    const tick = wx.nextTick ? wx.nextTick.bind(wx) : (fn) => setTimeout(fn, 50)
    tick(() => {
      wx.createSelectorQuery().in(this).select('.sort-sv')
        .boundingClientRect(rect => {
          if (rect) {
            this._svRectTop = rect.top
            this._svHeight = rect.height
          }
        })
        .exec()
    })
  },
  onSortScroll(e) {
    if (!this._dragging) this._svCurTop = e.detail.scrollTop
  },
  onSortReset() {
    const { stageId, groupKey } = this.data
    resourcePrefs.saveGroupOrder(stageId, groupKey, [])
    const full = resources.getStageResources(stageId, { includeHidden: true })
    const list = (full[groupKey] && full[groupKey].length) ? full[groupKey] : this.data.items
    this._sortOrder = list.map((_, i) => i)
    const hidden = resourcePrefs.getHiddenMap()
    this.setData({
      items: list.map(it => ({ id: it.id, name: it.name, custom: !!it.custom, _hid: !!hidden[it.id], _y: 0, _drag: false, _anim: true })),
      svTop: 0
    })
    this._svCurTop = 0
    toast('已恢复默认顺序')
  },

  onSortHandleStart(e) {
    const idx = Number(e.currentTarget.dataset.idx)
    const t = e.touches[0]
    this._dragIdx = idx
    this._targetIdx = idx
    this._startClientY = t.clientY
    this._grabOffset = this._fingerContentY(t.clientY) - idx * this._rowH()
    this._lastClientY = t.clientY
    this._dragging = false
  },
  onSortHandleMove(e) {
    const t = e.touches[0]
    if (!this._dragging) {
      if (Math.abs(t.clientY - this._startClientY) < 5) return
      this._dragging = true
      try { wx.vibrateShort() } catch (e2) {}
      this.setData({ ['items[' + this._dragIdx + ']._drag']: true })
      this._startAutoScroll()
    }
    this._lastClientY = t.clientY
    this._applyDrag()
  },
  onSortHandleEnd() {
    if (!this._dragging) {
      this._dragIdx = -1
      return
    }
    this._settle()
  },

  onRowLongPress(e) {
    if (this._dragging) return
    const idx = Number(e.currentTarget.dataset.idx)
    const t = e.touches && e.touches[0]
    if (!t) return
    this._armed = true
    this._dragIdx = idx
    this._targetIdx = idx
    this._startClientY = t.clientY
    this._grabOffset = this._fingerContentY(t.clientY) - idx * this._rowH()
    this._lastClientY = t.clientY
    this._dragging = true
    try { wx.vibrateShort() } catch (e2) {}
    this.setData({ ['items[' + idx + ']._drag']: true, svLocked: true })
    this._applyDrag()
    this._startAutoScroll()
  },
  onRowTouchMove(e) {
    if (!this._armed) return
    this._lastClientY = e.touches[0].clientY
    this._applyDrag()
  },
  onRowTouchEnd() {
    if (!this._armed) return
    this._armed = false
    this._settle()
  },
  _fingerContentY(clientY) { return (this._svCurTop || 0) + (clientY - (this._svRectTop || 0)) },

  _rowH() {
    if (!this._rowHp) {
      let ww = 375
      try { ww = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).windowWidth || 375 } catch (e) {}
      this._rowHp = Math.round(ww / 750 * 88 * 100) / 100
    }
    return this._rowHp
  },

  // 拖动期间用位置映射让位，松手后再提交组内顺序。
  _applyDrag() {
    const H = this._rowH(), items = this.data.items
    if (!items || !items.length || this._dragIdx < 0) return
    const draggedTop = this._fingerContentY(this._lastClientY) - this._grabOffset
    this._lastDraggedTop = draggedTop
    const n = items.length
    let target = Math.round(draggedTop / H)
    if (target < 0) target = 0
    if (target > n - 1) target = n - 1
    const patch = { ['items[' + this._dragIdx + ']._y']: Math.round(draggedTop - this._dragIdx * H) }
    if (target !== this._targetIdx) {
      const order = this._sortOrder.slice()
      order.splice(order.indexOf(this._dragIdx), 1)
      order.splice(target, 0, this._dragIdx)
      this._sortOrder = order
      this._targetIdx = target
      order.forEach((itemIdx, slot) => {
        if (itemIdx !== this._dragIdx) patch['items[' + itemIdx + ']._y'] = (slot - itemIdx) * H
      })
    }
    this.setData(patch)
  },
  _settle() {
    this._stopAutoScroll()
    const H = this._rowH(), items = this.data.items
    const order = this._sortOrder
    const next = order.map(itemIdx => {
      const it = items[itemIdx]
      return { id: it.id, name: it.name, custom: it.custom, _y: 0, _drag: false, _anim: true }
    })
    const residual = Math.round((this._lastDraggedTop || 0) - this._targetIdx * H)
    if (next[this._targetIdx]) next[this._targetIdx]._y = residual
    this._dragging = false
    this._dragIdx = -1
    this.setData({ items: next, svLocked: false })
    const slot = this._targetIdx
    clearTimeout(this._settleTimer)
    this._settleTimer = setTimeout(() => {
      const cur = this.data.items[slot]
      if (cur && !cur._drag) this.setData({ ['items[' + slot + ']._y']: 0 })
    }, 50)
    const { stageId, groupKey } = this.data
    resourcePrefs.saveGroupOrder(stageId, groupKey, next.map(it => it.id))
  },

  // 靠近视口边缘时滚动列表，离开页面和松手时都要清除定时器。
  _startAutoScroll() {
    this._stopAutoScroll()
    this._autoTimer = setInterval(() => {
      if (!this._dragging) return
      const EDGE = 56, y = this._lastClientY, top = this._svRectTop || 0
      const h = this._svHeight || 0
      if (!h) return
      let delta = 0
      if (y < top + EDGE) delta = -Math.ceil((top + EDGE - y) / 6)
      else if (y > top + h - EDGE) delta = Math.ceil((y - (top + h - EDGE)) / 6)
      if (!delta) return
      const max = this.data.items.length * this._rowH() - h
      let nt = (this._svCurTop || 0) + delta
      if (nt < 0) nt = 0
      if (nt > max) nt = Math.max(0, max)
      if (nt === this._svCurTop) return
      this._svCurTop = nt
      this.setData({ svTop: nt })
      this._applyDrag()
    }, 60)
  },
  _stopAutoScroll() {
    if (this._autoTimer) {
      clearInterval(this._autoTimer)
      this._autoTimer = null
    }
  },

  _teardownDrag() {
    this._stopAutoScroll()
    clearTimeout(this._settleTimer)
    this._armed = false
    this._dragging = false
    this._dragIdx = -1
    if (this.data.svLocked) this.setData({ svLocked: false })
  }
}))
