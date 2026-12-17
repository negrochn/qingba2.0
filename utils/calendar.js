// ISO 周所属年取本周四的年份。1 月 4 日所在周是第一周，按本地日历跨年。
function isoWeekMonday(y, w) {
  const jan4 = new Date(y, 0, 4)
  jan4.setDate(4 - (jan4.getDay() + 6) % 7 + (w - 1) * 7)
  return jan4
}
function isoWeek(d) {
  const thu = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  thu.setDate(thu.getDate() - (thu.getDay() + 6) % 7 + 3)
  const y = thu.getFullYear(), first = isoWeekMonday(y, 1)
  first.setDate(first.getDate() + 3)
  return { y, w: Math.round((thu - first) / 6048e5) + 1 }
}
module.exports = { isoWeek, isoWeekMonday }
