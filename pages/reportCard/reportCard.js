const { themedPage } = require('../../utils/page')
const decoBox = require('../../utils/decoBox')
const { indexStage, weekMatrix } = require('../../utils/weeklySheet')
const { isoWeek } = require('../../utils/calendar')
const MAX_ROWS = 3

Page(themedPage({
  data: { ready: false, emptyText: '', cheer: false, weeks: [] },
  onLoad(options) {
    const stageId = (options && options.stageId) || ''
    if (!stageId) {
      this.setData({ emptyText: '请从「我的统计」页进入' })
      return
    }
    this._stageId = stageId
    this.setData({ cheer: true })
    this._refresh()
  },
  onShow() {
    if (this._stageId) this._refresh()
  },

  // 本周结束后才生成成绩单。已抽取的图标在用户查看详情后才点亮。
  _refresh() {
    const index = indexStage(this._stageId), days = Object.keys(index.byDay).sort()
    if (!days.length) {
      this.setData({ ready: true, weeks: [], emptyText: '只要坚持一周就有成绩单喔' })
      return
    }
    const current = isoWeek(new Date()), weeksByKey = new Map()
    days.forEach(day => {
      const { y, w } = isoWeek(new Date(day + 'T00:00:00'))
      if (y === current.y && w === current.w) return
      const key = y + '-' + w
      weeksByKey.set(key, { key, y, w })
    })
    const weeks = [...weeksByKey.values()].reverse().map(({ key, y, w }) => {
      const { rows, cols, weekLabel, rangeLabel, total } = weekMatrix(index, y, w, MAX_ROWS)
      const rec = decoBox.drawFor(y, w)
      return {
        key, y, w, rows, cols, weekLabel, rangeLabel, total, more: Math.max(0, total - MAX_ROWS),
        decoIcon: {
          fruit: rec.fruit, spin: rec.spins[0], open: rec.seen === 1 ? 1 : 0,
          glow: rec.rarity === 'hidden' ? 1 : 0, sglow: rec.rarity === 'seasonal' ? 1 : 0
        }
      }
    })
    this.setData({ ready: true, weeks, emptyText: weeks.length ? '' : '本周还没结束，下周就能看到成绩单喔' })
  },
  goDetail(e) {
    const { y, w } = e.currentTarget.dataset
    wx.navigateTo({ url: `/pages/reportCardDetail/reportCardDetail?stageId=${this._stageId}&y=${y}&w=${w}` })
  }
}))
