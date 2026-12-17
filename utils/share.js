// 好友分享默认回到首页。只有两篇纯内容的路线介绍页提供朋友圈分享。
const HOME_PATH = '/pages/home/home', NO_SPLASH_AD = 'isShowSplashAd=false'
function _withoutSplashAd(path) {
  if (!path) return path
  if (path.indexOf('isShowSplashAd') >= 0) return path
  return path + (path.indexOf('?') >= 0 ? '&' : '?') + NO_SPLASH_AD
}
const DEFAULT_TITLE = '庆爸2.0 · 3-4岁英语听力路线与打卡记录'
const TITLES = {
  home: DEFAULT_TITLE, route: '庆爸听力线 · 7 个阶段的进阶路线图', stage: '陪孩子练英语听力 · 阶段资源清单',
  records: '陪孩子练英语听力 · 每天的打卡都在这里', stats: '陪孩子练英语听力 · 用数据看时间投入', myStats: '陪孩子练英语听力 · 用数据看时间投入',
  mine: DEFAULT_TITLE, about: DEFAULT_TITLE, aboutBigloop: '庆爸2.0 · 大循环路线（虚构类）介绍'
}
function appMessage(key, options) {
  const opt = options || {}
  const res = { title: opt.title || TITLES[key] || DEFAULT_TITLE, path: _withoutSplashAd(opt.path || HOME_PATH) }
  if (opt.imageUrl) res.imageUrl = opt.imageUrl
  return res
}
function timeline(key, options) {
  const opt = options || {}
  const res = { title: opt.title || TITLES[key] || DEFAULT_TITLE }
  if (opt.query) res.query = opt.query
  if (opt.imageUrl) res.imageUrl = opt.imageUrl
  return res
}
module.exports = { appMessage, timeline, HOME_PATH, DEFAULT_TITLE }
