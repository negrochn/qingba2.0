// 开发和体验版用 d_ 前缀，正式版沿用旧键。getStorageInfoSync 返回真实键，读取时用 getRaw。
function isDev() {
  try {
    const env = wx.getAccountInfoSync().miniProgram.envVersion
    return env === 'develop' || env === 'trial'
  } catch (e) { return false }
}
const dev = isDev()
const realKey = key => dev ? 'd_' + key : key
const envTag = () => dev ? 'dev' : ''
function getRaw(key) {
  try { return wx.getStorageSync(key) } catch (e) { return '' }
}
function removeRaw(key) {
  try { wx.removeStorageSync(key) } catch (e) {}
}
function set(key, value) {
  try {
    wx.setStorageSync(realKey(key), value)
    return true
  } catch (e) { return false }
}
const get = key => getRaw(realKey(key))
const remove = key => removeRaw(realKey(key))
module.exports = { get, set, remove, getRaw, removeRaw, realKey, envTag }
