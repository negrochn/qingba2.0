const { formatDate, validateDuration, backToList } = require('../../utils/recordForm')
const { themedPage, toast } = require('../../utils/page')
const resources = require('../../utils/resources.js')
const checkin = require('../../utils/checkin.js')
const { listeningTip } = require('../../utils/data.js')

Page(themedPage({
  data: {
    todayStr: '', dateStr: '', dateText: '', stages: [], stageNames: [], stageIndex: 0, groups: [],
    multiRange: [[], []], multiValue: [0, 0], selectedStageId: '', selectedStageName: '', selectedGroupKey: '',
    selectedGroupLabel: '', selectedResourceId: '', selectedResourceName: '', durationInput: '',
    remarkInput: '', listeningTip: '', canSubmit: false, id: ''
  },
  onLoad(options) {
    const today = checkin.todayStr()
    const stages = (checkin.getCurrentRoute().stages || []).map(s => ({ id: s.stage_id, name: s.stage_name }))
    this.setData({ todayStr: today, stages, stageNames: stages.map(s => s.name) })
    const id = (options && options.id) || ''
    const rec = id ? checkin.getCheckinById(id) : null
    if (!rec) {
      toast('记录不存在')
      setTimeout(() => wx.navigateBack(), 800)
      return
    }
    this.setData({ id })
    wx.setNavigationBarTitle({ title: '编辑记录' })
    this._fillForm(rec)
  },

  // 记录可能指向已移除或隐藏的素材，保留名称快照，避免保存时静默换书。
  _fillForm(rec) {
    const day = rec.day || this.data.todayStr, stageId = rec.stageId || ''
    const groupKey = rec.groupKey || '', resourceId = rec.resourceId || ''
    this._selectStage(stageId)
    if (groupKey) {
      const groups = (this.data.groups || []).slice()
      let gi = groups.findIndex(g => g.key === groupKey)
      if (gi < 0) {
        groups.unshift({ key: groupKey, label: resources.getGroupLabel(groupKey) })
        this._groupItems.unshift(_loadItems(stageId, groupKey))
        gi = 0
      }
      const list = (this._groupItems[gi] || []).slice()
      let ri = resourceId ? list.findIndex(it => it.id === resourceId) : -1
      if (ri < 0) {
        list.unshift({ id: resourceId, name: rec.resourceName || '未知资源', custom: true })
        ri = 0
      }
      this._groupItems[gi] = list
      this.setData({
        groups,
        'multiRange[0]': groups.map(g => g.label),
        'multiRange[1]': list.map(_itemLabel),
        multiValue: [gi, ri],
        selectedGroupKey: groupKey,
        selectedGroupLabel: resources.getGroupLabel(groupKey),
        selectedResourceId: resourceId,
        selectedResourceName: rec.resourceName || '',
        listeningTip: listeningTip(stageId, groupKey, rec.durationMinutes)
      })
    }
    this.setData({
      dateStr: day, dateText: formatDate(day, this.data.todayStr),
      durationInput: rec.durationMinutes ? String(rec.durationMinutes) : '', remarkInput: rec.remark || ''
    })
    this._refreshSubmit()
  },

  onDateChange(e) {
    const day = e.detail.value || ''
    if (!day) return
    this.setData({ dateStr: day, dateText: formatDate(day, this.data.todayStr) })
    this._refreshSubmit()
  },
  onStageChange(e) {
    const s = (this.data.stages || [])[Number(e.detail.value)]
    if (!s) return
    this._selectStage(s.id)
  },
  _selectStage(stageId) {
    const stage = resources.getStageById(stageId)
    const nextId = stage ? stageId : ''
    const stages = this.data.stages || []
    this.setData({
      selectedStageId: nextId,
      selectedStageName: stage ? stage.stage_name : '',
      stageIndex: Math.max(0, stages.findIndex(s => s.id === nextId))
    })
    this._loadGroups(nextId)
    this._refreshSubmit()
  },
  _loadGroups(stageId) {
    const groups = stageId
      ? resources.getStageGroupKeys(stageId).map(k => ({ key: k, label: resources.getGroupLabel(k) }))
      : []
    this._groupItems = groups.map(g => _loadItems(stageId, g.key))
    const first = this._groupItems[0] || []
    this.setData({
      groups,
      multiRange: [groups.map(g => g.label), first.map(_itemLabel)],
      multiValue: [0, 0],
      selectedGroupKey: '',
      selectedGroupLabel: '',
      selectedResourceId: '',
      selectedResourceName: '',
      listeningTip: ''
    })
  },

  onColumnChange(e) {
    const { column, value } = e.detail
    if (column !== 0) return
    const list = this._groupItems[value] || []
    this.setData({ 'multiRange[1]': list.map(_itemLabel), multiValue: [value, 0] })
  },
  onMultiConfirm(e) {
    const [gi, ri] = e.detail.value || []
    const g = (this.data.groups || [])[gi], list = this._groupItems[gi] || []
    const r = list[ri]
    if (!g || !r) return toast('该分组暂无资源')
    this.setData({
      multiValue: [gi, ri], selectedGroupKey: g.key, selectedGroupLabel: g.label, selectedResourceId: r.id,
      selectedResourceName: r.name,
      listeningTip: listeningTip(this.data.selectedStageId, g.key, this.data.durationInput)
    })
    this._refreshSubmit()
  },
  onDurationInput(e) {
    const v = e.detail.value
    this.setData({ durationInput: v })
    if (this.data.selectedGroupKey) {
      this.setData({ listeningTip: listeningTip(this.data.selectedStageId, this.data.selectedGroupKey, v) })
    }
    this._refreshSubmit()
  },
  onRemarkInput(e) { this.setData({ remarkInput: e.detail.value }) },
  _refreshSubmit() {
    const dur = validateDuration(this.data.durationInput)
    const hasResource = !!this.data.selectedResourceId || !!this.data.selectedResourceName
    this.setData({ canSubmit: !!this.data.dateStr && hasResource && dur.ok })
  },

  submit() {
    if (this._submitting) return
    const d = this.data
    if (!d.id) return
    if (!d.dateStr) return toast('请选择日期')
    if (d.dateStr > d.todayStr) return toast('不能改为未来日期')
    if (!d.selectedResourceId && !d.selectedResourceName) return toast('请选择资源')
    const dur = validateDuration(this.data.durationInput)
    if (!dur.ok) return toast(dur.msg)
    this._submitting = true
    const payload = {
      day: d.dateStr, stageId: d.selectedStageId, stageName: d.selectedStageName, groupKey: d.selectedGroupKey,
      groupLabel: d.selectedGroupLabel, resourceId: d.selectedResourceId, resourceName: d.selectedResourceName,
      durationMinutes: dur.minutes, remark: String(d.remarkInput || '').trim()
    }
    const res = checkin.updateCheckin(d.id, payload)
    if (!res || !res.ok) {
      this._submitting = false
      toast('保存失败，请检查存储空间')
      return
    }
    toast('已保存', 'success')
    backToList({ day: res.day })
  },
}))
function _loadItems(stageId, groupKey) {
  const map = resources.getStageResources(stageId, { includeHidden: true })
  const list = map[groupKey]
  if (!Array.isArray(list)) return []
  return list.map(it => ({ id: it.id, name: it.name, custom: !!it.custom }))
}

function _itemLabel(it) { return it.custom ? `${it.name}（自定义）` : it.name }
