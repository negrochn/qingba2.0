const { themedPage, returnSelection } = require('../../utils/page')
const checkin = require('../../utils/checkin.js')

Page(themedPage({
  data: { scopes: [], selectedKey: '' },
  onLoad() {
    const route = checkin.getCurrentRoute()
    const counts = {}
    checkin.forEachRecord(checkin.getAll(), r => { counts[r.stageId] = (counts[r.stageId] || 0) + 1 })
    let total = 0
    const options = (route.stages || []).map(s => {
      const count = counts[s.stage_id] || 0
      total += count
      return { key: s.stage_id, label: s.stage_name, meta: count > 0 ? `${count} 条` : '' }
    })
    options.unshift({ key: 'route', label: `整条路线（${route.name}）`, meta: total > 0 ? `共 ${total} 条` : '' })
    this.setData({ scopes: options })
  },
  onPick(e) {
    const option = this.data.scopes.find(o => o.key === e.detail.key)
    if (option) returnSelection(this, 'startClear', option.key, option)
  }
}))
