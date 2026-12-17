const checkin = require('./checkin')
const decoBox = require('./decoBox')
const { isoWeekMonday } = require('./calendar')
const PALETTE = ['#f57c84', '#71b7f3', '#54d2b9', '#fca40d', '#b5a8e8']
const COL_LABELS = ['一', '二', '三', '四', '五', '六', '日']
const SEGS = 20

// 成绩单按首次打卡顺序配色。打勾只看记录是否存在，时长按熏听系数折算。
function indexStage(stageId) {
  const all = checkin.getAll(), byDay = {}, mins = {}, colors = new Map()
  for (const day of Object.keys(all).sort()) {
    for (const r of all[day] || []) {
      if (r.stageId !== stageId) continue
      const name = r.resourceName
      if (!byDay[day]) byDay[day] = new Set()
      byDay[day].add(name)
      if (!colors.has(name)) colors.set(name, PALETTE[colors.size % PALETTE.length])
      const key = day + '|' + name
      mins[key] = (mins[key] || 0) + checkin.effectiveMinutes(r)
    }
  }
  return { byDay, mins, colors }
}

// 列表截取前三项，详情使用全量。日期和资源排列共用同一份周索引。
function weekMatrix({ byDay, colors }, y, w, limit) {
  const date = isoWeekMonday(y, w), today = checkin.todayStr()
  const names = new Set()
  const dayStrs = COL_LABELS.map(() => {
    const day = checkin.todayStr(date)
    if (byDay[day]) byDay[day].forEach(name => names.add(name))
    date.setDate(date.getDate() + 1)
    return day
  })
  const label = day => day.slice(5).replace('-', '.')
  const rows = [...names].slice(0, limit).map(name => ({
    name, initial: name[0], color: colors.get(name),
    cells: dayStrs.map((day, i) => ({ i, done: byDay[day] && byDay[day].has(name) ? 1 : 0 }))
  }))
  return {
    dayStrs, total: names.size, rows, weekLabel: y + ' 第 ' + w + ' 周',
    rangeLabel: label(dayStrs[0]) + ' - ' + label(dayStrs[6]),
    cols: COL_LABELS.map((label, i) => ({ label, today: dayStrs[i] === today }))
  }
}

// 每格一小时，不满一小时的尾数用浅色格。
function hourSegs(minutes) {
  const full = Math.min(Math.floor(minutes / 60), SEGS), partial = full < SEGS && minutes % 60 > 0
  return Array.from({ length: SEGS }, (_, i) => ({
    i, on: i < full || (i === full && partial) ? 1 : 0, dim: i === full && partial ? 1 : 0
  }))
}
function durationParts(m) {
  m = Math.round(m)
  const h = Math.floor(m / 60), mm = m % 60
  if (h <= 0) return [{ v: mm, u: '分钟' }]
  return mm > 0 ? [{ v: h, u: '小时' }, { v: mm, u: '分钟' }] : [{ v: h, u: '小时' }]
}
function collect(stageId, y, w) {
  if (!stageId || !y || !w) return { error: '请从成绩单列表进入' }
  const index = indexStage(stageId)
  const { rows, dayStrs, weekLabel, rangeLabel, cols } = weekMatrix(index, y, w)
  if (!rows.length) return { error: '这一周还没有打卡记录' }
  const duration = m => ({ minutesLabel: checkin.fmtMinutesCN(m), parts: durationParts(m), segs: hourSegs(m) })
  let total = 0
  for (const row of rows) {
    const mins = dayStrs.reduce((sum, day) => sum + (index.mins[day + '|' + row.name] || 0), 0)
    total += mins
    Object.assign(row, duration(mins))
  }
  const cells = dayStrs.map((day, i) => ({ i, done: index.byDay[day] ? 1 : 0 }))
  const decoRec = decoBox.drawFor(y, w), decoSlots = decoBox.slotsOf(decoRec)
  return {
    weekLabel, rangeLabel, cols, rows, dayStrs,
    summary: { ...duration(total), daysChecked: cells.filter(c => c.done).length },
    mine: { name: '我的一周', initial: '周', color: '#07C160', cells },
    deco: {
      fruit: decoRec.fruit, rarity: decoRec.rarity, spins: decoRec.spins,
      name: decoBox.FRUIT_NAME[decoRec.fruit] || decoRec.fruit,
      rarityName: decoBox.RARITY_NAME[decoRec.rarity] || '', seen: decoRec.seen,
      glow: decoRec.rarity === 'hidden' ? 1 : 0, sglow: decoRec.rarity === 'seasonal' ? 1 : 0,
      top: decoSlots.top, foot: decoSlots.foot
    }
  }
}

module.exports = { collect, indexStage, weekMatrix, PALETTE }
