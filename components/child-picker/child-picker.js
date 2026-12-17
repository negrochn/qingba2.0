const children = require('../../utils/children.js')
const checkin = require('../../utils/checkin.js')
function fmtHours(minutes) {
  const v = Number(minutes) / 60
  if (!v) return '0'
  return v % 1 === 0 ? String(v) : v.toFixed(1)
}

Component({
  options: { styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false }, fontClass: { type: String, value: '' },
    darkClass: { type: String, value: '' }
  },
  data: { items: [] },
  observers: {
    show(v) {
      if (v) this._build()
    }
  },
  methods: {
    _build() {
      const list = children.getChildren(), activeId = children.getActiveChildId()
      const items = list.map(c => {
        const s = checkin.getChildSummary(c.id)
        return {
          id: c.id, name: c.name, initial: String(c.name || '').trim().charAt(0) || '·', color: c.color,
          summaryText: s.count > 0 ? `今日 ${s.todayCount} 次 · 累计 ${fmtHours(s.minutes)} 小时` : '还未开始打卡',
          active: c.id === activeId
        }
      })
      this.setData({ items })
    },
    onPick(e) {
      const id = e.currentTarget.dataset.id
      const hit = this.data.items.find(it => it.id === id)
      if (!hit) return
      if (hit.active) {
        this.triggerEvent('close')
        return
      }
      const res = children.switchChild(id)
      if (!res.ok) {
        wx.showToast({ title: res.error || '切换失败', icon: 'none' })
        return
      }
      wx.showToast({ title: `已切换到${hit.name}`, icon: 'none' })
      this.triggerEvent('changed', { id })
      this.triggerEvent('close')
    },
    onClose() { this.triggerEvent('close') }
  }
})
