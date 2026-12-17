const { formatDate, validateDuration, backToList } = require('../../utils/recordForm')
const { themedPage, toast } = require('../../utils/page')
const resources = require('../../utils/resources.js')
const checkin = require('../../utils/checkin.js')
const { LISTENING_GROUP_KEY, listeningFactor, listeningTip } = require('../../utils/data.js')
const MAX_ROWS = 10
let _ridSeq = 0
function _newRid() {
  _ridSeq++
  return 'r' + Date.now().toString(36) + '_' + _ridSeq
}
function _parseDuration(value) { return validateDuration(value).minutes || 0 }

Page(themedPage({
  data: {
    todayStr: '', dateStr: '', dateText: '', stages: [], stageNames: [], stageIndex: 0, selectedStageId: '',
    selectedStageName: '', rows: [], focusRowKey: '', pickerShow: false, pickerRowKey: '', pickerValue: '',
    totalCount: 0, totalMinutes: 0, totalEffective: 0, totalText: '', listeningTip: '', canSubmit: false
  },
  onLoad() {
    const today = checkin.todayStr()
    const stages = (checkin.getCurrentRoute().stages || []).map(s => ({ id: s.stage_id, name: s.stage_name }))
    const cur = checkin.getCurrentStage()
    const stageId = (cur && resources.getStageById(cur.id)) ? cur.id : (stages[0] ? stages[0].id : '')
    const stage = resources.getStageById(stageId)
    const idx = stages.findIndex(s => s.id === stageId)
    this.setData({
      todayStr: today,
      dateStr: today,
      dateText: formatDate(today, today),
      stages,
      stageNames: stages.map(s => s.name),
      stageIndex: idx >= 0 ? idx : 0,
      selectedStageId: stageId,
      selectedStageName: stage ? stage.stage_name : '',
      rows: [this._blankRow()]
    })
    this._refreshTotals()
  },
  onUnload() {
    if (this._totalsTimer) clearTimeout(this._totalsTimer)
    this._totalsTimer = null
    if (this._kbTimer) clearTimeout(this._kbTimer)
    this._kbTimer = null
  },

  _blankRow() {
    return { rid: _newRid(), resourceId: '', resourceName: '', groupKey: '', groupLabel: '', durationInput: '' }
  },
  onDateChange(e) {
    const day = e.detail.value || ''
    if (!day) return
    this.setData({ dateStr: day, dateText: formatDate(day, this.data.todayStr) })
  },

  // 行内的资源属于原阶段，切换阶段必须同步清掉旧选择。
  onStageChange(e) {
    const idx = Number(e.detail.value), stage = (this.data.stages || [])[idx]
    if (!stage || stage.id === this.data.selectedStageId) return
    const apply = () => {
      this.setData({
        stageIndex: idx, selectedStageId: stage.id, selectedStageName: stage.name, rows: [this._blankRow()],
        focusRowKey: ''
      })
      this._refreshTotals()
    }
    const filled = (this.data.rows || []).filter(r => r.resourceId).length
    if (filled > 0) {
      wx.showModal({
        title: '切换阶段',
        content: `已填写的 ${filled} 条记录会被清空，确认切换？`,
        success: (res) => { if (res.confirm) apply() }
      })
      return
    }
    apply()
  },
  onAddRow() {
    if (this.data.rows.length >= MAX_ROWS) return toast(`单日最多 ${MAX_ROWS} 条`)
    const rows = this.data.rows.concat([this._blankRow()])
    this.setData({ rows })
    this._openPicker(rows[rows.length - 1].rid)
  },

  onRemoveRow(e) {
    const rid = e.currentTarget.dataset.rid
    if (!rid) return
    this.setData({ rows: this.data.rows.filter(r => r.rid !== rid), focusRowKey: '' })
    this._refreshTotals()
  },
  openPicker(e) {
    const rid = e.currentTarget.dataset.rid
    if (rid) this._openPicker(rid)
  },
  _openPicker(rid) {
    const row = (this.data.rows || []).find(r => r.rid === rid) || null
    this._pickerRid = rid
    if (this._kbTimer) clearTimeout(this._kbTimer)
    this.setData({ focusRowKey: '' })
    this._hideKeyboard()
    this.setData({ pickerShow: true, pickerRowKey: rid, pickerValue: row ? row.resourceId : '' })
    this._kbTimer = setTimeout(() => {
      this._kbTimer = null
      if (!this.data.pickerShow) return
      this._hideKeyboard()
    }, 120)
  },
  _hideKeyboard() {
    if (wx.hideKeyboard) wx.hideKeyboard({ fail: () => {} })
  },
  onPickerClose() { this.setData({ pickerShow: false, pickerRowKey: '' }) },
  onResourceChange(e) {
    const d = e.detail || {}, rid = this._pickerRid
    const idx = (this.data.rows || []).findIndex(r => r.rid === rid)
    if (idx < 0) {
      this.setData({ pickerShow: false, pickerRowKey: '' })
      return
    }
    const updates = { pickerShow: false, pickerRowKey: '', pickerValue: d.resourceId || '' }
    updates[`rows[${idx}].resourceId`] = d.resourceId || ''
    updates[`rows[${idx}].resourceName`] = d.resourceName || ''
    updates[`rows[${idx}].groupKey`] = d.groupKey || ''
    updates[`rows[${idx}].groupLabel`] = d.groupLabel || ''
    this.setData(updates)
    this._refreshTotals()
    this._focusRow(rid)
  },

  _focusRow(rid) {
    if (rid && rid === this.data.focusRowKey) {
      this.setData({ focusRowKey: '' })
      setTimeout(() => this.setData({ focusRowKey: rid }), 60)
      return
    }
    this.setData({ focusRowKey: rid })
  },
  onDurationFocus(e) {
    const rid = e.currentTarget.dataset.rid
    if (rid && rid !== this.data.focusRowKey) this.setData({ focusRowKey: rid })
  },
  onDurationInput(e) {
    const rid = e.currentTarget.dataset.rid
    const idx = (this.data.rows || []).findIndex(r => r.rid === rid)
    if (idx < 0) return
    this.setData({ [`rows[${idx}].durationInput`]: e.detail.value })
    this._scheduleTotals()
  },
  onDurationConfirm(e) {
    const rid = e.currentTarget.dataset.rid, rows = this.data.rows || []
    const idx = rows.findIndex(r => r.rid === rid)
    let next = ''
    for (let i = idx + 1; i < rows.length; i++) {
      if (rows[i].resourceId) { next = rows[i].rid; break }
    }
    this._focusRow(next)
  },

  _scheduleTotals() {
    if (this._totalsTimer) clearTimeout(this._totalsTimer)
    this._totalsTimer = setTimeout(() => {
      this._totalsTimer = null
      this._refreshTotals()
    }, 200)
  },
  _refreshTotals() {
    const stageId = this.data.selectedStageId
    let count = 0, minutes = 0, effective = 0
    let hasListening = false
    let listeningMinutes = 0
    ;(this.data.rows || []).forEach(r => {
      const m = _parseDuration(r.durationInput)
      if (!r.resourceId || m <= 0) return
      count++
      minutes += m
      if (r.groupKey === LISTENING_GROUP_KEY) {
        hasListening = true
        listeningMinutes += m
      }
      effective += Math.round(m * listeningFactor(stageId, r.groupKey))
    })
    const tip = hasListening ? listeningTip(stageId, LISTENING_GROUP_KEY, listeningMinutes) : ''
    let totalText = '还没填内容'
    if (count) {
      totalText = `共 ${count} 条 · ${checkin.fmtMinutes(minutes)}`
      if (hasListening) totalText += `（有效 ${checkin.fmtMinutes(effective)}）`
    }
    this.setData({
      totalCount: count, totalMinutes: minutes, totalEffective: effective, totalText, listeningTip: tip,
      canSubmit: count > 0
    })
  },

  submit() {
    if (this._submitting) return
    const d = this.data
    if (!d.dateStr) return toast('请选择日期')
    if (d.dateStr > d.todayStr) return toast('不能补录未来日期')
    if (!d.selectedStageId) return toast('请选择阶段')
    const records = []
    let partial = 0
    let badDuration = 0
    ;(d.rows || []).forEach(r => {
      const hasRes = !!r.resourceId
      const durRaw = String(r.durationInput == null ? '' : r.durationInput).trim()
      const hasDur = !!durRaw
      if (!hasRes && !hasDur) return
      if (!hasRes || !hasDur) {
        partial++
        return
      }
      const m = _parseDuration(durRaw)
      if (!m) {
        badDuration++
        return
      }
      records.push({
        stageId: d.selectedStageId, stageName: d.selectedStageName, groupKey: r.groupKey,
        groupLabel: r.groupLabel, resourceId: r.resourceId, resourceName: r.resourceName, durationMinutes: m
      })
    })
    if (partial) return toast('有未填完的记录，请补全或删除')
    if (badDuration) return toast('时长需为 1~999 分钟')
    if (!records.length) return toast('请至少填写一条记录')
    this._submitting = true
    const res = checkin.addCheckinsOnDay(d.dateStr, records)
    if (!res || !res.ok) {
      this._submitting = false
      toast('保存失败，请检查存储空间')
      return
    }
    toast(`已补录 ${res.count} 条`, 'success')
    backToList({ day: d.dateStr, stageId: d.selectedStageId })
  },
}))
