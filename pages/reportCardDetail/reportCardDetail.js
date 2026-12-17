const { themedPage, toast } = require('../../utils/page')
const weeklySheet = require('../../utils/weeklySheet')
const sharePoster = require('../../utils/sharePoster')
const decoBox = require('../../utils/decoBox')

Page(themedPage({
  data: {
    ready: false, emptyText: '', weekLabel: '', rangeLabel: '', cols: [], rows: [], summary: null, preview: ''
  },
  onLoad(options) {
    const stageId = (options && options.stageId) || ''
    const y = Number(options && options.y), w = Number(options && options.w)
    const sheet = weeklySheet.collect(stageId, y, w)
    if (sheet.error) {
      this.setData({ emptyText: sheet.error })
      return
    }
    this._sheet = sheet
    this.setData({
      ready: true, weekLabel: sheet.weekLabel, rangeLabel: sheet.rangeLabel, cols: sheet.cols,
      rows: sheet.rows, mine: sheet.mine, deco: sheet.deco, summary: sheet.summary
    })
    if (sheet.deco && sheet.deco.seen === 0) {
      decoBox.markSeen(y, w)
      const hold = (sheet.deco.glow || sheet.deco.sglow) ? 4200 : 3000
      this._decoPopTimer = setTimeout(() => this.setData({ decoPop: null }), hold)
      this.setData({
        decoPop: {
          fruit: sheet.deco.fruit, name: sheet.deco.name, glow: sheet.deco.glow, sglow: sheet.deco.sglow,
          rarityName: decoBox.RARITY_NAME[sheet.deco.rarity] || '', rarity: sheet.deco.rarity, hold
        }
      })
    }
  },

  onDecoPopTap() {
    if (this._decoPopTimer) { clearTimeout(this._decoPopTimer); this._decoPopTimer = null }
    this.setData({ decoPop: null })
  },
  onUnload() {
    if (this._decoPopTimer) clearTimeout(this._decoPopTimer)
  },
  onReady() {
    if (!this._sheet || this._sheetBusy) return
    this._sheetBusy = true
    const query = wx.createSelectorQuery()
    query.select('#poster-canvas').fields({ node: true }).exec(res => {
      const node = res && res[0] && res[0].node
      if (!node) { this._sheetBusy = false; return }
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      sharePoster.buildWeeklySheet({
        canvas: node, sheet: this._sheet, windowWidth: info.windowWidth, pixelRatio: info.pixelRatio
      }, (path, err) => {
        this._sheetBusy = false
        if (!path) console.error('weekly sheet build failed:', err)
        this.setData({ preview: path || '' })
      })
    })
  },
  onForward() {
    if (!this.data.preview) return toast('分享图生成中，稍后再试')
    wx.showShareImageMenu({ path: this.data.preview, fail: () => {} })
  },

  onSave() {
    if (!this.data.preview) return toast('分享图生成中，稍后再试')
    wx.saveImageToPhotosAlbum({
      filePath: this.data.preview,
      success: () => toast('已保存到相册', 'success'),
      fail: res => {
        const msg = (res && res.errMsg) || ''
        if (/auth|deny|denied/i.test(msg)) {
          wx.showModal({
            title: '需要相册权限',
            content: '保存分享图需要相册权限，请在设置中开启',
            confirmText: '去设置',
            success: r => { if (r.confirm) wx.openSetting() }
          })
        }
      }
    })
  }
}))
