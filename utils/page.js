// 微信没有字号变化监听，页面加载和返回前台时重读字号。保留页面实例和原生命周期参数。
function themedPage(options) {
  const { onLoad, onShow } = options
  function withTheme(handler) {
    return function (...args) {
      const app = getApp()
      if (app && app.applyFontLevel) app.applyFontLevel(this)
      if (handler) return handler.apply(this, args)
    }
  }
  options.data = { fontClass: '', darkClass: '', ...options.data }
  options.onLoad = withTheme(onLoad)
  options.onShow = withTheme(onShow)
  return options
}
function toast(title, icon = 'none') { wx.showToast({ title, icon }) }

// 在选择页退出后，再由上一个页面启动导入或清空的确认流程。
function returnSelection(page, method, key, value = key) {
  const pages = getCurrentPages(), prev = pages[pages.length - 2]
  page.setData({ selectedKey: key })
  wx.navigateBack({
    success() { if (prev && typeof prev[method] === 'function') prev[method](value) }
  })
}
module.exports = { themedPage, toast, returnSelection }
