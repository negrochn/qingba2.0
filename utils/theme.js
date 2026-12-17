// 优先用微信字体倍率，旧基础库用平台基准字号折算。深色随系统，画布单独读取主题。
function getFontScale() {
  try {
    const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync()
    if (!info) return 1
    if (typeof info.fontSizeScaleFactor === 'number' && info.fontSizeScaleFactor > 0) {
      return info.fontSizeScaleFactor
    }
    const px = Number(info.fontSizeSetting)
    if (px > 0) {
      const device = wx.getDeviceInfo ? wx.getDeviceInfo() : info
      const base = device && device.platform === 'ios' ? 17 : 16
      return px / base
    }
  } catch (e) {}
  return 1
}
function getFontLevel() {
  const scale = getFontScale()
  if (scale < 1) return 'small'
  if (scale <= 1.05) return 'normal'
  if (scale <= 1.2) return 'large'
  return 'xlarge'
}
function getFontClass() { return 'fs-' + getFontLevel() }
function getDarkClass() { return 'dm-auto' }
function isDarkNow() {
  try {
    const info = wx.getAppBaseInfo ? wx.getAppBaseInfo() : wx.getSystemInfoSync()
    return !!(info && info.theme === 'dark')
  } catch (e) {
    return false
  }
}

module.exports = { getFontLevel, getFontClass, getDarkClass, isDarkNow }
