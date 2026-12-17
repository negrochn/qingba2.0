const formatDate = (day, today) => day === today ? day + '（今天）' : day
function validateDuration(value, tooLong = '时长过大，请确认') {
  const raw = String(value || '').trim()
  if (!raw) return { ok: false, msg: '请输入时长' }
  const num = Number(raw)
  if (!isFinite(num) || num <= 0) return { ok: false, msg: '时长需为正数' }
  if (num > 999) return { ok: false, msg: tooLong }
  const minutes = Math.round(num)
  if (minutes <= 0) return { ok: false, msg: '时长不足 1 分钟' }
  return { ok: true, minutes }
}

// 等成功提示显示后再返回，通知记录页定位刚刚保存的记录。
function backToList(result) {
  const pages = getCurrentPages(), prev = pages[pages.length - 2]
  setTimeout(() => wx.navigateBack({
    success() {
      if (prev && typeof prev.applyBackfill === 'function') prev.applyBackfill(result)
    }
  }), 600)
}
module.exports = { formatDate, validateDuration, backToList }
