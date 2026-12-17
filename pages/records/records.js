const { themedPage, toast } = require('../../utils/page')
const swipeRows = require('../../utils/swipe')
const { stageFilter } = require('../../utils/stageFilter')
const checkin = require('../../utils/checkin.js')
const share = require('../../utils/share.js')
const SWIPE_W = 300

Page(themedPage({
  data: {
    records: [], stageOptions: [], stageNames: [], stageIndex: 0, stageName: '', summary: '', _touchStartX: 0,
    _touchStartY: 0, _curSwipeIdx: -1
  },
  onLoad() { this._initStageOptions() },
  onShow() {
    if (this._loadedRouteId !== checkin.getCurrentRouteId()) this._initStageOptions()
    this._refresh()
  },
  onShareAppMessage() { return share.appMessage('records') },
  ...stageFilter(),
  _refresh() {
    const selId = this._selStageId, rows = []
    let totalMinutes = 0
    checkin.forEachRecord(checkin.getAll(), r => {
      if (r.stageId !== selId) return
      totalMinutes += checkin.effectiveMinutes(r)
      rows.push(r)
    })
    const count = rows.length
    rows.sort((a, b) => b.timestamp - a.timestamp)
    const records = rows.map(r => {
      const factor = typeof r.factor === 'number' ? r.factor : 1
      return {
        id: r.id, groupKey: r.groupKey, groupLabel: r.groupLabel, resourceName: r.resourceName,
        firstChar: (r.resourceName || '').trim().charAt(0) || '📖', remark: r.remark || '',
        backfilled: !!r.backfilled, durationText: checkin.fmtMinutes(r.durationMinutes),
        factorText: factor === 1 ? '' : (factor > 0 ? `×${factor}` : '不计入'),
        dateText: this._fmtDate(r.timestamp), _dx: 0, _anim: false
      }
    })
    const summary = count ? `${count}条，${this._fmtHours(totalMinutes)}` : ''
    this.setData({ records, summary })
  },

  _fmtDate(ts) {
    const d = new Date(ts)
    const m = String(d.getMonth() + 1).padStart(2, '0')
    const day = String(d.getDate()).padStart(2, '0')
    const hh = String(d.getHours()).padStart(2, '0')
    const mm = String(d.getMinutes()).padStart(2, '0')
    const md = `${m}/${day} ${hh}:${mm}`
    return d.getFullYear() === new Date().getFullYear() ? md : `${d.getFullYear()}/${md}`
  },
  _fmtHours(minutes) {
    const h = Math.round((Number(minutes) || 0) / 6) / 10
    return `${Number.isInteger(h) ? h : h.toFixed(1)}小时`
  },
  goBackfill() { wx.navigateTo({ url: '/pages/backfill/backfill' }) },
  applyBackfill(opt) {
    const stageId = opt && opt.stageId ? String(opt.stageId) : ''
    const opts = this.data.stageOptions || []
    const idx = opts.findIndex(x => x.stage_id === stageId)
    if (idx >= 0 && idx !== this.data.stageIndex) {
      this._selStageId = stageId
      this.setData({ stageIndex: idx, stageName: opts[idx].stage_name })
    }
    this._refresh()
  },
  ...swipeRows((data, visit) => { data.records.forEach((row, i) => visit(row, 'records[' + i + ']', SWIPE_W)) }, { indexed: true }),
  editRecord(e) {
    const { id } = e.currentTarget.dataset
    if (!id) return
    wx.navigateTo({ url: `/pages/editRecord/editRecord?id=${id}` })
  },

  deleteRecord(e) {
    const { id } = e.currentTarget.dataset
    wx.showModal({
      title: '删除记录',
      content: '确认删除这条打卡记录？',
      success: (res) => {
        if (!res.confirm) return
        const ok = checkin.deleteCheckin(id)
        if (!ok) return toast('删除失败')
        toast('已删除', 'success')
        this._refresh()
      }
    })
  }
}))
