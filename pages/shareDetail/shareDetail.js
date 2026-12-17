const { themedPage, toast } = require('../../utils/page')
const TYPE_DEFS = [{ key: 'daily', name: '每日统计' }, { key: 'trend', name: '投入趋势' }, { key: 'dist', name: '投入分布' }]

Page(themedPage({
  data: { typeList: TYPE_DEFS, type: 'daily', preview: '', generating: false, error: '', disabledTip: '' },
  onLoad() {
    this._items = {}
    wx.hideShareMenu({ menus: ['shareAppMessage', 'shareTimeline'] })
    const pages = getCurrentPages(), stats = pages[pages.length - 2]
    if (!stats || typeof stats.buildShareImages !== 'function') {
      wx.redirectTo({ url: '/pages/myStats/myStats' })
      return
    }
    this.setData({ generating: true })
    stats.buildShareImages(items => {
      this._items = items || {}
      this.setData({
        generating: false,
        typeList: TYPE_DEFS.map(d => ({...d, disabled: !!(this._items[d.key] && this._items[d.key].disabled) }))
      })
      this._applyPreview()
    })
  },
  onPickType(e) {
    const key = e.currentTarget.dataset.type
    if (!key || key === this.data.type) return
    const it = this._items[key]
    if (it && it.disabled) return toast('该统计还没有打卡记录')
    this.setData({ type: key })
    this._applyPreview()
  },

  _applyPreview() {
    const it = this._items[this.data.type] || {}
    this.setData({ preview: it.path || '', error: it.error || '', disabledTip: it.disabled ? '该统计还没有打卡记录' : '' })
  },
  onForward() {
    const it = this._items[this.data.type] || {}
    if (!it.path) return toast('分享图尚未生成')
    wx.showShareImageMenu({ path: it.path, fail: () => {} })
  },
  onSave() {
    const it = this._items[this.data.type] || {}
    if (!it.path) return toast('分享图尚未生成')
    wx.saveImageToPhotosAlbum({
      filePath: it.path,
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
