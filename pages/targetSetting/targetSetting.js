const { themedPage, toast } = require('../../utils/page')
const checkin = require('../../utils/checkin.js')
const { parseTargetHours, getRequiredHours } = require('../../utils/data.js')
const HOURS_MIN = 1, HOURS_MAX = 999
function fmtHours(h) {
  const n = Number(h) || 0
  if (!(n > 0)) return '—'
  return Number.isInteger(n) ? String(n) : String(+n.toFixed(1))
}

Page(themedPage({
  data: {
    mode: 'upper',
    modeItems: [
      { key: 'upper', label: '建议区间上限', desc: '如常规1 的「60-80H」按 80H 计算（默认）' },
      { key: 'lower', label: '建议区间下限', desc: '如常规1 的「60-80H」按 60H 计算，进度更快' }
    ],
    stages: [],
    showSheet: false,
    editingId: '',
    editingName: '',
    editingSuggestion: '',
    editingCustom: false,
    hoursInput: '',
    quickHours: [],
  },
  onShow() { this.refresh() },
  refresh() {
    const mode = checkin.getTargetMode(), customMap = checkin.getCustomTargets()
    const stages = checkin.getCurrentRoute().stages.map(s => {
      const customHours = customMap[s.stage_id]
      const required = getRequiredHours(s, { mode, custom: customHours })
      return {
        id: s.stage_id, name: s.stage_name, suggestion: s.time_investment || '—',
        hoursText: fmtHours(required.hours) + (required.hours > 0 ? 'H' : ''),
        custom: typeof customHours === 'number'
      }
    })
    this.setData({ mode, stages })
  },

  onModeChange(e) {
    if (checkin.setTargetMode(e.detail.key)) this.refresh()
  },
  onStageTap(e) {
    const { id, name } = e.currentTarget.dataset
    const stage = checkin.getCurrentRoute().stages.find(s => s.stage_id === id)
    const item = this.data.stages.find(s => s.id === id)
    if (!stage || !item) return
    const target = parseTargetHours(stage.time_investment)
    const quickHours = target
      ? (target.min === target.max ? [target.min] : [target.min, target.max]).map(n => ({
          str: String(n),
          label: `${n}H`
        }))
      : []
    const customHours = checkin.getCustomTarget(id)
    const hasCustom = typeof customHours === 'number'
    const current = hasCustom ? customHours : getRequiredHours(stage, { mode: this.data.mode }).hours
    this.setData({
      showSheet: true, editingId: id, editingName: name, editingSuggestion: item.suggestion,
      editingCustom: hasCustom, hoursInput: current > 0 ? String(current) : '', quickHours
    })
  },
  closeSheet() { this.setData({ showSheet: false }) },
  onHoursInput(e) { this.setData({ hoursInput: e.detail.value }) },
  quickHours(e) { this.setData({ hoursInput: String(e.currentTarget.dataset.val) }) },
  submitSheet() {
    const id = this.data.editingId
    if (!id) return
    const raw = String(this.data.hoursInput || '').trim()
    if (!/^\d{1,3}$/.test(raw)) return toast(`请输入 ${HOURS_MIN}-${HOURS_MAX} 的整数`)
    const hours = Number(raw)
    if (hours < HOURS_MIN || hours > HOURS_MAX) return toast(`请输入 ${HOURS_MIN}-${HOURS_MAX} 的整数`)
    if (!checkin.setCustomTarget(id, hours)) return toast('保存失败,请检查存储空间')
    this.setData({ showSheet: false })
    this.refresh()
    toast('已保存', 'success')
  },

  onRestore() {
    const id = this.data.editingId
    if (!id) return
    if (!checkin.clearCustomTarget(id)) return toast('保存失败,请检查存储空间')
    this.setData({ showSheet: false })
    this.refresh()
    toast('已恢复默认', 'success')
  }
}))
