const { themedPage } = require('../../utils/page')
const decoBox = require('../../utils/decoBox')

Page(themedPage({
  data: { got: 0, groups: [] },
  onShow() { this._refresh() },
  _statusOf(s, tierKey) {
    if (s.got) return '×' + s.count
    if (s.month) return '仅' + s.month + '月开出'
    return tierKey === 'hidden' ? '开盒极稀有' : '开盒可得'
  },
  _refresh() {
    const dex = decoBox.collection()
    const groups = dex.groups
      .map(g => ({
        key: g.key,
        name: g.name,
        got: g.got,
        total: g.slots.length,
        items: g.slots.map(s => ({
          f: s.f, name: s.got ? s.name : '？？？', got: s.got, sub: s.got ? s.firstWeek + '入册' : '',
          status: this._statusOf(s, g.key)
        }))
      }))
    this.setData({ got: dex.got, groups })
  }
}))
