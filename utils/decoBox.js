const POOL = [
  { f: 'apple', r: 'common' }, { f: 'banana', r: 'common' }, { f: 'pear', r: 'common' },
  { f: 'grape', r: 'common' }, { f: 'pineapple', r: 'common' }, { f: 'peach', r: 'common' },
  { f: 'kiwi', r: 'common' }, { f: 'coconut', r: 'rare' }, { f: 'dragonfruit', r: 'rare' },
  { f: 'blueberry', r: 'rare' }, { f: 'avocado', r: 'rare' }, { f: 'cantaloupe', r: 'rare' },
  { f: 'cherry', r: 'hidden' }, { f: 'mangosteen', r: 'hidden' }, { f: 'strawberry', r: 'seasonal', m: 2 },
  { f: 'mango', r: 'seasonal', m: 5 }, { f: 'lychee', r: 'seasonal', m: 6 },
  { f: 'watermelon', r: 'seasonal', m: 7 }, { f: 'pomegranate', r: 'seasonal', m: 9 },
  { f: 'orange', r: 'seasonal', m: 12 }
]
const WEIGHT = { common: 12.5, rare: 2, hidden: 1, seasonal: 1.5 }
const dataChanged = require('./dataChanged.js')
const TIER_OF = {}
POOL.forEach(p => { TIER_OF[p.f] = p.r })
const FRUIT_NAME = {
  apple: '苹果', banana: '香蕉', orange: '橙子', pear: '梨', mango: '芒果', pineapple: '菠萝', grape: '葡萄', cherry: '樱桃',
  peach: '桃子', kiwi: '猕猴桃', coconut: '椰子', lychee: '荔枝', watermelon: '西瓜', strawberry: '草莓', blueberry: '蓝莓',
  avocado: '牛油果', cantaloupe: '哈密瓜', dragonfruit: '火龙果', mangosteen: '山竹', pomegranate: '石榴'
}
const RARITY_NAME = { common: '常见款', rare: '稀有款', hidden: '隐藏款', seasonal: '时令限定款' }
const SLOTS = [
  { zone: 'top', side: 'l', x: 36, y: 10 }, { zone: 'top', side: 'l', x: 100, y: 58 },
  { zone: 'top', side: 'l', x: 30, y: 104 }, { zone: 'top', side: 'r', x: 36, y: 10 },
  { zone: 'top', side: 'r', x: 98, y: 62 }, { zone: 'top', side: 'r', x: 32, y: 108 },
  { zone: 'foot', side: 'l', x: 36, y: 36 }, { zone: 'foot', side: 'l', x: 100, y: 64 },
  { zone: 'foot', side: 'l', x: 30, y: 92 }, { zone: 'foot', side: 'r', x: 36, y: 36 },
  { zone: 'foot', side: 'r', x: 98, y: 66 }, { zone: 'foot', side: 'r', x: 32, y: 92 }
]
const rnd = n => Math.round((Math.random() * 2 - 1) * n)
const keyOf = (y, w) => `deco:${y}-W${w}`
const { isoWeekMonday } = require('./calendar')

// 用 ISO 年和周号固定盲盒图案，限定款以周一所在月份为准。旧记录缺少 seen 时视为已打开。
function drawFor(y, w) {
  const k = keyOf(y, w), saved = wx.getStorageSync(k)
  if (saved && saved.fruit) {
    if (saved.seen === undefined) saved.seen = 1
    saved.rarity = TIER_OF[saved.fruit] || saved.rarity
    if (!Array.isArray(saved.spins) || saved.spins.length !== SLOTS.length) saved.spins = SLOTS.map(() => 0)
    if (!Array.isArray(saved.jitters) || saved.jitters.length !== SLOTS.length) saved.jitters = SLOTS.map(() => [0, 0])
    return saved
  }
  const month = isoWeekMonday(y, w).getMonth() + 1
  const pool = POOL.filter(p => !p.m || p.m === month)
  const total = pool.reduce((s, p) => s + WEIGHT[p.r], 0)
  let t = Math.random() * total, pick = pool[0]
  for (const p of pool) { t -= WEIGHT[p.r]; if (t <= 0) { pick = p; break } }
  const rec = {
    fruit: pick.f,
    rarity: pick.r,
    seen: 0,
    spins: SLOTS.map(() => rnd(12)),
    jitters: SLOTS.map(() => [rnd(8), rnd(8)])
  }
  wx.setStorageSync(k, rec)
  dataChanged.notify('deco')
  return rec
}
function markSeen(y, w) {
  const k = keyOf(y, w), rec = wx.getStorageSync(k)
  if (rec && rec.fruit && !rec.seen) {
    rec.seen = 1
    wx.setStorageSync(k, rec)
    dataChanged.notify('deco')
  }
}

function slotsOf(rec) {
  const item = (s, i) => {
    const jx = rec.jitters[i][0], jy = rec.jitters[i][1]
    const edge = s.zone === 'top' ? 'top' : 'bottom'
    const side = s.side === 'l' ? 'left' : 'right'
    return { style: `${side}:${s.x + jx}rpx;${edge}:${s.y + jy}rpx;transform:rotate(${rec.spins[i]}deg)` }
  }
  return {
    top: SLOTS.map((s, i) => (s.zone === 'top' ? item(s, i) : null)).filter(Boolean),
    foot: SLOTS.map((s, i) => (s.zone === 'foot' ? item(s, i) : null)).filter(Boolean)
  }
}
function weekLabel(y, w) {
  const d = isoWeekMonday(y, w)
  return (d.getMonth() + 1) + '月第' + (Math.floor((d.getDate() - 1) / 7) + 1) + '周'
}
const RARITY_ORDER = { common: 0, rare: 1, seasonal: 2, hidden: 3 }
function collection() {
  const countOf = {}, firstOf = {}
  try {
    wx.getStorageInfoSync().keys.forEach(k => {
      if (k.indexOf('deco:') !== 0) return
      const rec = wx.getStorageSync(k)
      if (!rec || !rec.fruit) return
      countOf[rec.fruit] = (countOf[rec.fruit] || 0) + 1
      const ps = k.slice(5).split('-'), yw = (+ps[0]) * 100 + (+ps[1].slice(1))
      if (!firstOf[rec.fruit] || yw < firstOf[rec.fruit]) firstOf[rec.fruit] = yw
    })
  } catch (e) {}
  const groups = [], byTier = {}
  POOL.forEach(p => {
    if (!byTier[p.r]) {
      byTier[p.r] = { key: p.r, name: RARITY_NAME[p.r] || p.r, slots: [] }
      groups.push(byTier[p.r])
    }
    const count = countOf[p.f] || 0, fw = firstOf[p.f]
    byTier[p.r].slots.push({
      f: p.f, name: FRUIT_NAME[p.f] || p.f, month: p.m || 0, count, got: count > 0 ? 1 : 0,
      firstWeek: fw ? weekLabel(Math.floor(fw / 100), fw % 100) : ''
    })
  })
  groups.sort((a, b) => {
    const oa = RARITY_ORDER[a.key] !== undefined ? RARITY_ORDER[a.key] : 9
    const ob = RARITY_ORDER[b.key] !== undefined ? RARITY_ORDER[b.key] : 9
    return oa - ob
  })
  groups.forEach(g => { g.got = g.slots.filter(s => s.got).length })
  const got = groups.reduce((n, g) => n + g.got, 0)
  return { got, total: POOL.length, groups }
}

function allRecords() {
  const out = {}
  try {
    wx.getStorageInfoSync().keys.forEach(k => {
      if (k.indexOf('deco:') !== 0) return
      const rec = wx.getStorageSync(k)
      if (rec && rec.fruit) out[k] = rec
    })
  } catch (e) {}
  return out
}
function restoreRecords(records, mode) {
  if (!records || typeof records !== 'object') return
  const keys = () => {
    try { return wx.getStorageInfoSync().keys } catch (e) { return [] }
  }
  if (mode === 'overwrite') {
    keys().forEach(k => {
      if (k.indexOf('deco:') === 0) {
        try { wx.removeStorageSync(k) } catch (e) {}
      }
    })
  }
  Object.keys(records).forEach(k => {
    if (k.indexOf('deco:') !== 0) return
    const rec = records[k]
    if (!rec || !rec.fruit) return
    if (mode !== 'overwrite' && wx.getStorageSync(k)) return
    try { wx.setStorageSync(k, rec) } catch (e) {}
  })
}

module.exports = { drawFor, slotsOf, markSeen, collection, allRecords, restoreRecords, FRUIT_NAME, RARITY_NAME }
