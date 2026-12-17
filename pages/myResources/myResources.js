const { themedPage, toast } = require('../../utils/page')
const swipeRows = require('../../utils/swipe')
const customResources = require('../../utils/customResources.js')
const resourcePrefs = require('../../utils/resourcePrefs.js')
const resources = require('../../utils/resources.js')
const checkin = require('../../utils/checkin.js')
const HIDE_W = 150, DEL_W = 150
const IDX_CHAR = {
  regular_1: '1', regular_2: '2', regular_3: '3', regular_4: '4', regular_5: '5', regular_6: '6',
  pre_bridge: '准', big_loop_pre: '前', big_loop_1: '一', big_loop_2_adjust_niu1: '1',
  big_loop_2_adjust_niu2: '2', big_loop_2_adjust_niu3: '3', big_loop_2_standard_niu4: '4',
  big_loop_2_standard_niu5: '5', big_loop_2_standard_niu6: '6', big_loop_3: '三'
}
const IDX_TIP = {
  regular_1: '常规1', regular_2: '常规2', regular_3: '常规3', regular_4: '常规4', regular_5: '常规5', regular_6: '常规6',
  pre_bridge: '准桥梁', big_loop_pre: '前置', big_loop_1: '一阶', big_loop_2_adjust_niu1: '调牛1',
  big_loop_2_adjust_niu2: '调牛2', big_loop_2_adjust_niu3: '调牛3', big_loop_2_standard_niu4: '标牛4',
  big_loop_2_standard_niu5: '标牛5', big_loop_2_standard_niu6: '标牛6', big_loop_3: '三阶'
}

Page(themedPage({
  data: {
    sections: [], totalCount: 0, isEmpty: true, expandedGroups: {}, maxNameLen: customResources.MAX_NAME_LEN,
    _curSwipePath: '', _idxHide: false, _touchStartX: 0, _touchStartY: 0, showSheet: false, sheetTitle: '添加资源',
    isEdit: false, editId: '', nameInput: '', stageOptions: [], stageNames: [], stageIndex: 0,
    groupOptions: [], groupNames: [], groupIndex: 0, pickStageId: '', pickGroupKey: '', idxBar: [],
    idxActive: -1, idxTip: '', idxTipTop: 0
  },
  onShow() {
    this.refresh()
    this._syncIdxSoon()
  },

  // 管理页保留隐藏资源和旧分组。每次重建列表后同步更新滑动路径与索引位置。
  refresh() {
    const hidden = resourcePrefs.getHiddenMap()
    const sections = []
    let total = 0
    ;(checkin.getCurrentRoute().stages || []).forEach(stage => {
      const full = resources.getStageResources(stage.stage_id, { includeHidden: true })
      const visible = resources.getStageGroupKeys(stage.stage_id)
      const keys = visible.slice()
      const byGroup = customResources.getByStage(stage.stage_id) || {}
      Object.keys(byGroup).forEach(k => {
        const l = byGroup[k]
        if (Array.isArray(l) && l.length && !full[k]) {
          full[k] = l.map(it => ({ id: it.id, name: it.name, custom: true }))
          keys.push(k)
        }
      })
      const groups = []
      keys.forEach(key => {
        const list = Array.isArray(full[key]) ? full[key] : []
        if (!list.length) return
        const groupsBefore = groups.length, sectionsBefore = sections.length
        let hidCount = 0
        const items = list.map((it, ii) => {
          const hid = !!hidden[it.id]
          if (hid) hidCount++
          return {
            id: it.id, name: it.name, custom: !!it.custom, _hid: hid, _w: it.custom ? HIDE_W + DEL_W : HIDE_W,
            _path: `sections[${sectionsBefore}].groups[${groupsBefore}].items[${ii}]`, _dx: 0, _anim: true
          }
        })
        groups.push({
          uid: `${stage.stage_id}|${key}`, key, label: resources.getGroupLabel(key),
          hidden: visible.indexOf(key) < 0, hidCount, items
        })
        total += list.length
      })
      if (groups.length) sections.push({ stageId: stage.stage_id, stageName: stage.stage_name, groups })
    })
    const expandedGroups = { ...this.data.expandedGroups }
    sections.forEach(sec => {
      sec.groups.forEach(grp => {
        if (expandedGroups[grp.uid] === undefined) expandedGroups[grp.uid] = true
      })
    })
    const idxBar = sections.map(sec => ({
      stageId: sec.stageId, char: IDX_CHAR[sec.stageId] || (sec.stageName || '').charAt(0),
      tip: IDX_TIP[sec.stageId] || sec.stageName
    }))
    this._secTops = null
    this.setData({ sections, totalCount: total, isEmpty: !sections.length, expandedGroups, idxBar, _idxHide: false })
    this._syncIdxSoon()
  },

  _initLocation(stageId, groupKey) {
    const stageOptions = (checkin.getCurrentRoute().stages || []).map(s => ({ id: s.stage_id, name: s.stage_name }))
    let si = stageOptions.findIndex(s => s.id === stageId)
    if (si < 0) si = 0
    const id = stageOptions[si] ? stageOptions[si].id : ''
    this.setData({ stageOptions, stageNames: stageOptions.map(s => s.name), stageIndex: si, pickStageId: id })
    this._loadGroupOptions(id, groupKey)
  },

  // 编辑时保留原来已关闭的分组，防止自动改归属。
  _loadGroupOptions(stageId, keepGroupKey) {
    const keys = stageId ? resources.getStageGroupKeys(stageId) : []
    const groupOptions = keys.map(k => ({ key: k, label: resources.getGroupLabel(k) }))
    let gi = 0
    if (keepGroupKey) {
      const i = groupOptions.findIndex(g => g.key === keepGroupKey)
      if (i >= 0) {
        gi = i
      } else {
        groupOptions.unshift({ key: keepGroupKey, label: resources.getGroupLabel(keepGroupKey) })
        gi = 0
      }
    }
    this.setData({
      groupOptions,
      groupNames: groupOptions.map(g => g.label),
      groupIndex: gi,
      pickGroupKey: groupOptions[gi] ? groupOptions[gi].key : ''
    })
  },
  onStageChange(e) {
    const si = Number(e.detail.value), st = (this.data.stageOptions || [])[si]
    if (!st) return
    this.setData({ stageIndex: si, pickStageId: st.id })
    this._loadGroupOptions(st.id, '')
  },
  onGroupChange(e) {
    const gi = Number(e.detail.value), g = (this.data.groupOptions || [])[gi]
    if (!g) return
    this.setData({ groupIndex: gi, pickGroupKey: g.key })
  },

  onToggleGroup(e) {
    const uid = e.currentTarget.dataset.uid
    if (!uid) return
    const expandedGroups = { ...this.data.expandedGroups }
    expandedGroups[uid] = !expandedGroups[uid]
    this._secTops = null
    this.setData({ expandedGroups })
    this._syncIdxSoon()
  },
  openAdd() {
    const cur = checkin.getCurrentStage()
    const stageId = (cur && resources.getStageById(cur.id))
      ? cur.id
      : (((checkin.getCurrentRoute().stages || [])[0] || {}).stage_id || '')
    this.setData({ showSheet: true, sheetTitle: '添加资源', isEdit: false, editId: '', nameInput: '' })
    this._initLocation(stageId, '')
  },
  openEdit(e) {
    if (!e.currentTarget.dataset.custom) return
    if (this._moved) {
      this._moved = false
      return
    }
    const id = e.currentTarget.dataset.id, found = customResources.findById(id)
    if (!found) return toast('资源不存在')
    this.setData({ showSheet: true, sheetTitle: '编辑资源', isEdit: true, editId: id, nameInput: found.resource.name })
    this._initLocation(found.stageId, found.groupKey)
  },
  closeSheet() { this.setData({ showSheet: false }) },
  onNameInput(e) { this.setData({ nameInput: e.detail.value }) },

  onNameBlur(e) {
    const chars = Array.from(String(e.detail.value || '').trim())
    if (chars.length > customResources.MAX_NAME_LEN) {
      this.setData({ nameInput: chars.slice(0, customResources.MAX_NAME_LEN).join('') })
      toast(`名称不超过 ${customResources.MAX_NAME_LEN} 字`)
    }
  },
  submitSheet() {
    if (this._submitting) return
    const { isEdit, editId, nameInput, pickStageId, pickGroupKey } = this.data
    if (!pickStageId || !pickGroupKey) return toast('请选择归属')
    this._submitting = true
    const payload = { stageId: pickStageId, groupKey: pickGroupKey, name: nameInput }
    const res = isEdit ? customResources.update(editId, payload) : customResources.add(payload)
    this._submitting = false
    if (!res || !res.ok) return toast((res && res.error) || '操作失败')
    this.setData({ showSheet: false })
    this.refresh()
    toast(isEdit ? '已保存' : '已添加', 'success')
  },
  ...swipeRows((data, visit) => {
    data.sections.forEach(s => s.groups.forEach(g => g.items.forEach(row => visit(row, row._path, row._w))))
  }, { hideIndex: true }),
  onHideItem(e) {
    const id = e.currentTarget.dataset.id, res = resourcePrefs.hide(id)
    if (!res || !res.ok) return toast((res && res.error) || '操作失败')
    this.refresh()
    toast('已隐藏，左滑可恢复')
  },

  onShowItem(e) {
    const id = e.currentTarget.dataset.id, res = resourcePrefs.unhide(id)
    if (!res || !res.ok) return toast('操作失败')
    this.refresh()
    toast('已恢复', 'success')
  },
  onDeleteItem(e) {
    const id = e.currentTarget.dataset.id, found = customResources.findById(id)
    if (!found) return toast('资源不存在')
    wx.showModal({
      title: '删除资源',
      content: `确认删除《${found.resource.name}》？已产生的打卡记录与统计会保留。`,
      confirmText: '删除',
      cancelText: '取消',
      confirmColor: '#e74c3c',
      success: (r) => {
        if (!r.confirm) return
        const res = customResources.remove(id)
        if (!res || !res.ok) return toast((res && res.error) || '删除失败')
        resourcePrefs.unhide(id)
        checkin.removeDefaultRemark(found.stageId, found.groupKey, id)
        this.refresh()
        toast('已删除', 'success')
      }
    })
  },
  openSort(e) {
    const { stage, key, label } = e.currentTarget.dataset
    wx.navigateTo({
      url: `../resourceSort/resourceSort?stageId=${encodeURIComponent(stage || '')}&groupKey=${encodeURIComponent(key || '')}&label=${encodeURIComponent(label || '')}`
    })
  },

  onPageScroll(e) {
    if (this._idxTouching || this._jumping || !this.data.idxBar.length) return
    if (this._secTops) { this._syncIdxActive(e.scrollTop); return }
    this._syncIdxSoon()
  },
  _syncIdxSoon() {
    if (!this.data.idxBar.length || this._secMeasuring) return
    this._secMeasuring = true
    wx.nextTick(() => {
      const q = wx.createSelectorQuery()
      q.selectAll('.sec-anchor').boundingClientRect()
      q.selectViewport().scrollOffset()
      q.exec(res => {
        this._secMeasuring = false
        const rects = res && res[0], vp = res && res[1]
        if (!rects || rects.length !== this.data.idxBar.length || !vp) return
        this._secTops = rects.map(r => r.top + vp.scrollTop)
        this._syncIdxActive(vp.scrollTop)
      })
    })
  },
  _syncIdxActive(scrollTop) {
    const tops = this._secTops
    if (!tops || !tops.length) return
    let i = -1
    if (scrollTop <= 1) {
      i = 0
    } else {
      const line = scrollTop + 13
      for (let k = tops.length - 1; k >= 0; k--) {
        if (tops[k] <= line) { i = k; break }
      }
    }
    if (i === this.data.idxActive) return
    this.setData({ idxActive: i })
  },

  onIdxTouchStart(e) {
    this._idxTouching = true
    wx.createSelectorQuery().selectAll('.idx-bar .idx-item').boundingClientRect(rects => {
      this._idxRects = rects && rects.length ? rects : null
      if (this._idxRects) this._idxHit(e.touches[0].clientY)
    }).exec()
  },
  onIdxTouchMove(e) {
    if (!this._idxTouching) return
    this._idxHit(e.touches[0].clientY)
  },
  onIdxTouchEnd() {
    this._idxTouching = false
    this._idxRects = null
    clearTimeout(this._idxTipTimer)
    this._idxTipTimer = setTimeout(() => {
      this.setData({ idxTip: '' })
      this._syncIdxSoon()
    }, 250)
  },
  _idxHit(y) {
    const rects = this._idxRects, bar = this.data.idxBar
    if (!rects || rects.length !== bar.length) return
    let i = rects.length - 1
    for (let k = 0; k < rects.length; k++) {
      if (y < rects[k].bottom) { i = k; break }
    }
    if (i === this.data.idxActive) return
    const item = bar[i]
    this.setData({ idxActive: i, idxTip: item.tip, idxTipTop: rects[i].top + rects[i].height / 2 })
    this._scrollToStage(item.stageId)
  },

  _scrollToStage(stageId, _retry) {
    if (!stageId) return
    this._lastJumpStage = stageId
    if (!_retry) this._jumping = true
    const q = wx.createSelectorQuery()
    q.select(`#sec-${stageId}`).boundingClientRect()
    q.selectViewport().scrollOffset()
    q.exec(res => {
      if (this._lastJumpStage !== stageId) return
      const rect = res && res[0], vp = res && res[1]
      if (!rect || !vp) { this._jumpRelease(); return }
      wx.pageScrollTo({ scrollTop: Math.max(0, vp.scrollTop + rect.top - 2), duration: _retry ? 0 : 200 })
      if (_retry) {
        setTimeout(() => this._jumpRelease(), 50)
        return
      }
      setTimeout(() => {
        if (this._lastJumpStage !== stageId) return
        const q2 = wx.createSelectorQuery()
        q2.select(`#sec-${stageId}`).boundingClientRect()
        q2.selectViewport().scrollOffset()
        q2.exec(r2 => {
          const rc = r2 && r2[0], v2 = r2 && r2[1]
          if (!rc || !v2) { this._jumpRelease(); return }
          if (Math.abs(rc.top - 2) > 4) {
            this._scrollToStage(stageId, true)
          } else {
            this._jumpRelease()
          }
        })
      }, 260)
    })
  },

  _jumpRelease() {
    this._jumping = false
    this._syncIdxSoon()
  },
}))
