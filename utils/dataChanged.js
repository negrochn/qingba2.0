// 存储层只广播变化，由云备份订阅，避免数据层与备份模块循环引用。
let _listeners = []
function notify(source) {
  for (let i = 0; i < _listeners.length; i++) {
    try { _listeners[i](source) } catch (e) { console.error('[dataChanged] listener error', e) }
  }
}
function subscribe(fn) {
  if (typeof fn === 'function') _listeners.push(fn)
  return function () {
    _listeners = _listeners.filter((f) => f !== fn)
  }
}
module.exports = { notify, subscribe }
