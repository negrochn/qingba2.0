// 我的统计：跨阶段个人总览（模仿 iHour「我的统计」页，WeUI 白卡分组）
// 个人统计页：总览（KPI）+ 每日统计（环形图）+ 时间趋势 + 投入分布。
// 聚合：默认按顶部所选阶段统计；「全部阶段」= 当前路线全部阶段之和（靠 stageId 白名单限定路线），
// 二者均由 _stageSummary 一次 getAll；「天 × 资源」矩阵页面内自建一次，
// 趋势堆叠 / 每日统计 / 范围分布全由矩阵派生，不逐项读存储。
// 图表：每日/分布环形图、趋势堆叠柱与分组时长雷达走 ECharts（utils/echarts 定制构建，含 pie/bar/radar）。
// 口径：全部按有效分钟（durationMinutes × factor，熏听折算），与统计页 / 晋级一致。

const checkin = require('../../utils/checkin')
const resources = require('../../utils/resources.js')
const theme = require('../../utils/theme')
const share = require('../../utils/share.js')
const sharePoster = require('../../utils/sharePoster.js')
const echarts = require('../../utils/echarts')
const WxCanvas = require('../../utils/wx-canvas')
const decoBox = require('../../utils/decoBox')

// ===== 常量 =====

// 阶段选择器哨兵：「全部阶段」= 当前路线全部阶段之和
// 记录不带 routeId，两条路线仅靠 stage_id 前缀隔离，故聚合时须用当前路线 stageId 白名单限定
const ALL_STAGES_ID = '__all_stages__'

// 图表色板（iHour 口径）：按资源「首次打卡顺序」循环赋色——
// 第 1 个出现的资源=红、第 2 个=蓝……第 6 个循环回红，同一资源在所有图表永远同色。
// 色值为最终定稿（柔和粉彩调）：红 / 蓝 / 青 / 橙 / 紫；
// 「其他」用弱灰（canvas 吃不到 CSS 变量，深浅色在 JS 侧选择后传入）
const PALETTE = ['#f57c84', '#71b7f3', '#54d2b9', '#fca40d', '#b5a8e8']
const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
// 趋势口径中文（分享图卡头右侧文本与转发标题用）

// ISO 周号（周一为一周之始）
function isoWeek(d) {
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate())
  const dow = (t.getDay() + 6) % 7                       // 周一 = 0
  const thu = new Date(t)
  thu.setDate(thu.getDate() - dow + 3)                   // 本周四（决定所属年份）
  const firstThu = new Date(thu.getFullYear(), 0, 4)
  const fd = (firstThu.getDay() + 6) % 7
  firstThu.setDate(firstThu.getDate() - fd + 3)          // 当年首个周四所在周的周一
  return { y: thu.getFullYear(), w: Math.round((thu - firstThu) / 6048e5) + 1 }
}
function isoWeekLabel(d) {
  return '第' + isoWeek(d).w + '周'
}
// 由 ISO 年+周号反推该周周一（第1周周一 = 1月4日所在周的周一）
function isoWeekMonday(y, w) {
  const jan4 = new Date(y, 0, 4)
  const jd = (jan4.getDay() + 6) % 7
  const mon1 = new Date(jan4)
  mon1.setDate(jan4.getDate() - jd)
  const m = new Date(mon1)
  m.setDate(mon1.getDate() + (w - 1) * 7)
  return m
}

// ===== 工具 =====

function pad2(n) { return String(n).padStart(2, '0') }

function dayStrOf(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` }
function addDays(dayStr, n) {
  const t = new Date(dayStr + 'T00:00:00')
  t.setDate(t.getDate() + n)
  return dayStrOf(t)
}
function weekCn(dayStr) { return WEEK_CN[new Date(dayStr + 'T00:00:00').getDay()] }

// iHour 风格小时数（纯数字，KPI 大字用）：90 -> '1.5'，120 -> '2'
function fmtHoursNum(min) {
  const h = min / 60
  return String(Number(h.toFixed(1)))
}
// ECharts 全局预处理只需注册一次（与 stats 页同因：小程序 drawImage 不支持 DOM 参数）
let _echartsPrepared = false
function prepareEcharts() {
  if (_echartsPrepared) return
  _echartsPrepared = true
  echarts.registerPreprocessor(opt => {
    if (opt && opt.series) {
      const arr = Array.isArray(opt.series) ? opt.series : [opt.series]
      arr.forEach(s => { s.progressive = 0 })
    }
  })
}

Page({
  data: {
    fontClass: '',
    darkClass: '',
    kpi: {},
    daily: { label: '', canNext: false, legend: [] },
    trend: { mode: 'day7' },
    stageNames: [],     // picker 的 range（首位为「全部阶段」）
    stageIndex: 0,
    stageName: '',
    isAllStages: false, // 当前是否为「全部阶段」口径（成绩单入口等据此隐藏）
    dist: { scope: 'all', periodLabel: '', canNext: false, top: null, tail: [] },
    dex: null,                          // 我的图鉴（卡6）：decoBox.collection() 聚合结果
    dexStrip: { items: [], more: 0, collapsed: false }    // 精简橱窗：已收集图标 +（>8 个时折叠出的）+N 格
  },

  onLoad() {
    const app = getApp()
    if (app && app.applyFontLevel) app.applyFontLevel(this)
    this.setData({ darkClass: theme.getDarkClass() })
    // 视图状态：每日回顾的日期在 _refresh 里重置为所选阶段最后打卡日；热力格/分布周期同按数据初始化
    this._trendMode = 'day7'
    this._distScope = 'all'
    this._distPeriod = {}    // { year } 或 { year, month }
    this._initStageOptions()
  },

  onShow() {
    const app = getApp()
    if (app && app.applyFontLevel) app.applyFontLevel(this)
    this.setData({ darkClass: theme.getDarkClass() })
    // 路线可能在设置页被切换：整体重建选择器与选中态（stats 同款）
    if (this._loadedRouteId !== checkin.getCurrentRouteId()) {
      this._initStageOptions()
    }
    // 数据可能在其它页变更，每次展示重算
    this._refresh()
    // 图鉴随成绩单开盒变化，进页即刷新（开销：扫一遍 deco:* storage 键）
    this._refreshDex()
  },

  onReady() {
    prepareEcharts()
    this._ensureCharts()
  },

  // 离开页面销毁 echarts 实例（照 stats 页：实例引用不会随 canvas 自动释放）
  onUnload() {
    this._disposeCharts()
  },

  // ===== 数据聚合 =====

  // 当前口径是否纳入该条记录：单阶段精确匹配；「全部阶段」按当前路线 stageId 白名单匹配
  // （矩阵与阶段汇总两处必须走同一判断，否则各卡数字会打架）
  _matchStage(r) {
    if (!r) return false
    if (this._selStageId === ALL_STAGES_ID) {
      return (this._routeStageIds || []).indexOf(r.stageId) >= 0
    }
    return r.stageId === this._selStageId
  },

  // 「天 × 资源」有效分钟矩阵：每日回顾 / 趋势堆叠 / 范围分布全由它派生
  // （阶段汇总的 days 只有天总量，堆叠柱需要资源维度）
  _buildMatrix() {
    const byDay = {}
    try {
      const all = checkin.getAll()
      for (const day in all) {
        const list = all[day]
        if (!Array.isArray(list)) continue
        for (const r of list) {
          if (!this._matchStage(r)) continue
          const f = typeof r.factor === 'number' ? r.factor : 1
          const m = (Number(r.durationMinutes) || 0) * f
          if (m <= 0) continue
          const name = r.resourceName || '未命名'
          byDay[day] = byDay[day] || {}
          byDay[day][name] = (byDay[day][name] || 0) + m
        }
      }
    } catch (e) {
      console.error('myStats matrix failed:', e)
    }
    return byDay
  },

  // 范围聚合通用：按 filter 选天聚合资源，Top N + 其他（环形图 / 排行共用）
  _aggregate(filter) {
    const byDay = this._byDay || {}
    const agg = {}
    let total = 0
    for (const day in byDay) {
      if (filter && !filter(day)) continue
      for (const name in byDay[day]) {
        agg[name] = (agg[name] || 0) + byDay[day][name]
        total += byDay[day][name]
      }
    }
    const items = Object.keys(agg)
      .map(name => ({ name, value: Math.round(agg[name]) }))
      .sort((a, b) => b.value - a.value)
    const segs = items.map(s => ({
      name: s.name,
      value: s.value,
      color: this._colorOf(s.name)   // 全部显示，色板循环
    }))
    return { total: Math.round(total), segs }
  },

  // ===== 阶段选择（全页按所选阶段统计；「全部阶段」按当前路线全部阶段聚合） =====

  _initStageOptions() {
    this._loadedRouteId = checkin.getCurrentRouteId()
    const routeStages = (checkin.getCurrentRoute().stages || [])
    this._routeStageIds = routeStages.map(x => x.stage_id)
    // 第 0 项为哨兵，其余是当前路线的真实阶段
    const stageOptions = [{ stage_id: ALL_STAGES_ID, stage_name: '全部阶段' }].concat(
      routeStages.map(x => ({ stage_id: x.stage_id, stage_name: x.stage_name }))
    )
    let idx = -1
    const cur = checkin.getCurrentStage()
    if (cur) idx = stageOptions.findIndex(x => x.stage_id === cur.id)
    if (idx < 0) {                          // 当前阶段无数据：取首个有数据的阶段
      const all = checkin.getAll()
      const hasData = {}
      for (const day in all) {
        const list = all[day]
        if (!Array.isArray(list)) continue
        for (const r of list) { if (r && r.stageId) hasData[r.stageId] = true }
      }
      idx = stageOptions.findIndex(x => hasData[x.stage_id])
    }
    if (idx < 0) idx = stageOptions.length > 1 ? 1 : 0   // 第 0 项是哨兵，回退到首个真实阶段
    const sel = stageOptions[idx] || null
    this._selStageId = sel ? sel.stage_id : ''
    this.setData({
      stageOptions,
      stageNames: stageOptions.map(x => x.stage_name),
      stageIndex: idx,
      stageName: sel ? sel.stage_name : '',
      isAllStages: this._selStageId === ALL_STAGES_ID
    })
  },

  onStageChange(e) {
    const idx = Number(e.detail.value)
    const opts = this.data.stageOptions || []
    if (!opts[idx] || opts[idx].stage_id === this._selStageId) return
    this._selStageId = opts[idx].stage_id
    this.setData({
      stageIndex: idx,
      stageName: opts[idx].stage_name,
      isAllStages: this._selStageId === ALL_STAGES_ID
    })
    this._refresh()
  },

  // 按当前口径汇总（结构与 getOverallSummary 对齐：KPI / 分布周期直接复用）
  // stageId 参数保留兼容调用，实际口径由 _selStageId / _matchStage 决定
  _stageSummary(stageId) {
    const days = {}
    const daySet = {}
    const byRes = {}
    const byGroup = {}   // groupKey -> { name, minutes }（雷达图「分组时长对比」数据源）
    let totalRecords = 0
    let totalMinutes = 0
    try {
      const all = checkin.getAll()
      for (const day in all) {
        const list = all[day]
        if (!Array.isArray(list)) continue
        for (const r of list) {
          if (!this._matchStage(r)) continue
          const eff = checkin.effectiveMinutes(r)
          if (eff <= 0) continue   // 与 _buildMatrix 同口径：熏听 0 分钟不计入记录数 / 打卡天数
          totalRecords += 1
          totalMinutes += eff
          days[day] = (days[day] || 0) + eff
          daySet[day] = true
          const k = r.resourceName || '未命名'
          byRes[k] = (byRes[k] || 0) + eff
          // 分组聚合（记录自带 groupKey / groupLabel，与旧数据统计页同口径）
          const gk = r.groupKey || r.groupLabel || '未分组'
          if (!byGroup[gk]) byGroup[gk] = { name: r.groupLabel || gk, minutes: 0 }
          byGroup[gk].minutes += eff
        }
      }
    } catch (e) {
      console.error('stage summary failed:', e)
    }
    const dayKeys = Object.keys(daySet).sort()
    return {
      totalRecords,
      totalMinutes: Math.round(totalMinutes),
      days,
      streak: this._calcStreak(daySet),
      firstDay: dayKeys[0] || '',
      lastDay: dayKeys[dayKeys.length - 1] || '',
      byResource: Object.keys(byRes)
        .map(name => ({ name, minutes: Math.round(byRes[name]) }))
        .sort((a, b) => b.minutes - a.minutes),
      byGroup: Object.keys(byGroup)
        .map(key => ({ key, name: byGroup[key].name, minutes: Math.round(byGroup[key].minutes) }))
    }
  },

  // 读完次数 KPI：单阶段走现成接口；「全部阶段」只累加当前路线各阶段（读次数 key = stageId|groupKey|resourceId）
  _totalReads() {
    if (this._selStageId !== ALL_STAGES_ID) {
      return checkin.totalReadCountByStage(this._selStageId)
    }
    const counts = checkin.getReadCounts() || {}
    let n = 0
    ;(this._routeStageIds || []).forEach(sid => {
      const prefix = sid + '|'
      Object.keys(counts).forEach(k => {
        if (k.indexOf(prefix) === 0) n += Number(counts[k]) || 0
      })
    })
    return n
  },

  // 连续打卡天数（按阶段统计：以该阶段最后一条记录日为基准往回连算，而非当日——
  // 回填 / 压测数据停在过去的某天时，不因「今天没打」误判中断；时效感由「最近 7 天」承担）
  _calcStreak(daySet) {
    const last = Object.keys(daySet).sort()[Object.keys(daySet).length - 1] || ''
    let current = 0
    if (last) { let o = 0; while (daySet[addDays(last, o)]) { current += 1; o -= 1 } }
    let longest = 0
    for (const d in daySet) {
      if (daySet[addDays(d, -1)]) continue
      let n = 1
      let o = 1
      while (daySet[addDays(d, o)]) { n += 1; o += 1 }
      if (n > longest) longest = n
    }
    return { current, longest }
  },

  _refresh() {
    const sum = this._stageSummary(this._selStageId)
    this._sum = sum
    // 每日回顾默认停在所选阶段最后打卡日（数据停在过去时不落在今天的空档）
    this._dailyDay = sum.lastDay || checkin.todayStr()
    this._byDay = this._buildMatrix()
    this._colorMap = this._buildColorMap()
    // 雷达图数据：分组维度（key + 有效分钟），轴顺序由 _ringAxisKeys 决定
    this._ringData = (sum.byGroup || []).map(g => ({ key: g.key, value: g.minutes }))

    // ---- 卡1 KPI（最近 7 天含今天） ----
    const kpi = {
      records: String(sum.totalRecords),
      hours: fmtHoursNum(sum.totalMinutes),
      // 打卡天数 = 当前口径下有记录的日子数（非连续段）
      days: String(Object.keys(sum.days || {}).length),
      reads: String(this._totalReads())
    }

    // ---- 分布周期：每次刷新按当前阶段重置（默认停在最后打卡所在年；月/周在 _buildDistVM 惰性默认）----
    this._distPeriod = {}
    const years = this._periodYears(sum)
    this._distPeriod.year = years[years.length - 1]

    // ---- 各卡视图模型 ----
    const daily = this._buildDaily(this._dailyDay)
    const dist = this._buildDistVM()
    this._buildTrendVM(this._trendMode)

    this.setData({
      kpi,
      daily,
      trend: { mode: this._trendMode },
      dist
    })
    this._renderTrend()
    this._renderDaily()
    this._renderDist()
    this._renderRing()
  },

  // 有数据的年份区间（firstDay 年 ~ 今年），分布「年」与趋势「按年」的桶范围
  _periodYears(sum) {
    // 年份区间以数据为准：首记录年 ~ 最后打卡所在年（不往后拉到今年的空档，趋势/分布共用）
    const end = sum.lastDay ? Number(sum.lastDay.slice(0, 4)) : new Date().getFullYear()
    const start = sum.firstDay ? Number(sum.firstDay.slice(0, 4)) : end
    const years = []
    for (let y = start; y <= end; y++) years.push(y)
    return years
  },

  // ---- 卡2 每日统计 ----
  _buildDaily(dayStr) {
    const agg = this._aggregate(d => d === dayStr)
    const legend = agg.segs.map(s => ({
      name: s.name,
      initial: (s.name || ' ')[0],   // 头像字：资源首字
      color: s.color,
      pct: agg.total ? Math.round(s.value / agg.total * 100) : 0,
      valText: checkin.fmtMinutes(s.value)
    }))
    this._daily = { segs: agg.segs, total: agg.total }   // 环形图渲染数据
    return {
      label: this._dayLabel(dayStr),
      canNext: dayStr < (this._sum.lastDay || checkin.todayStr()),
      canPrev: this._sum ? dayStr > (this._sum.firstDay || dayStr) : false,
      legend
    }
  },

  // 分布环形图 view model（ECharts 渲染，与每日统计同款）
  _donutVM(agg, sub) {
    return {
      segments: agg.segs,
      total: agg.total,
      sub: agg.total > 0 ? sub : ''
    }
  },

  _dayLabel(dayStr) {
    const d = new Date(dayStr + 'T00:00:00')
    return `${d.getMonth() + 1}月${d.getDate()}日`
  },

  // ---- 卡3 趋势（堆叠柱：全部资源平铺，颜色按色板循环） ----
  _buildTrendVM(mode) {
    const byDay = this._byDay || {}
    const names = this._sum.byResource.map(x => x.name)

    // 桶序列与轴标签
    const keys = []
    const labels = []
    if (mode === 'day7') {
      // 窗口尾部对齐所选阶段最后打卡日（数据停在过去时不显示尾部空档）
      const anchor = this._sum.lastDay || checkin.todayStr()
      for (let i = -6; i <= 0; i++) {
        const ds = addDays(anchor, i)
        keys.push(ds)
        labels.push(weekCn(ds))
      }
    } else if (mode === 'week') {
      const anchor = this._sum.lastDay ? new Date(this._sum.lastDay.replace(/-/g, '/')) : new Date()
      const mon = new Date(anchor.getFullYear(), anchor.getMonth(), anchor.getDate() - ((anchor.getDay() + 6) % 7))
      for (let wi = -6; wi <= 0; wi++) {
        const d = new Date(mon)
        d.setDate(d.getDate() + wi * 7)
        const lb = isoWeekLabel(d)
        keys.push(lb)
        labels.push(lb)
      }
    } else if (mode === 'month') {
      const anchor = this._sum.lastDay ? new Date(this._sum.lastDay.replace(/-/g, '/')) : new Date()
      for (let i = -6; i <= 0; i++) {
        const d = new Date(anchor.getFullYear(), anchor.getMonth() + i, 1)
        keys.push(`${d.getFullYear()}-${pad2(d.getMonth() + 1)}`)
        labels.push(d.getFullYear() !== anchor.getFullYear()
          ? `${String(d.getFullYear()).slice(2)}/${d.getMonth() + 1}`
          : `${d.getMonth() + 1}月`)
      }
    } else {
      this._periodYears(this._sum).forEach(y => { keys.push(String(y)); labels.push(String(y)) })
    }

    const keyOf = mode === 'day7'
      ? d => d
      : mode === 'week'
        ? d => isoWeekLabel(new Date(d + 'T00:00:00'))
      : mode === 'month'
        ? d => d.slice(0, 7)
        : d => d.slice(0, 4)
    const idxOf = {}
    keys.forEach((k, i) => { idxOf[k] = i })

    const series = names.map(n => ({ name: n, color: this._colorOf(n), data: keys.map(() => 0) }))

    for (const day in byDay) {
      const idx = idxOf[keyOf(day)]
      if (idx === undefined) continue
      for (const name in byDay[day]) {
        const si = names.indexOf(name)
        if (si >= 0) series[si].data[idx] += byDay[day][name]
      }
    }
    this._trendData = { labels, series }
    return { mode }
  },
  _defaultWeek() {
    // 默认停在所选阶段最后打卡日所在周
    const src = this._sum && this._sum.lastDay ? new Date(this._sum.lastDay + 'T00:00:00') : new Date()
    const k = isoWeek(src)
    return { year: k.y, week: k.w }
  },

  // ---- 卡4 投入分布 ----
  _buildDistVM() {
    const scope = this._distScope
    let filter = null
    let periodLabel = ''
    let canNext = false
    let canPrev = false
    if (scope === 'year') {
      const years = this._periodYears(this._sum)
      const y = this._distPeriod.year
      periodLabel = `${y} 年`
      canNext = y < years[years.length - 1]
      canPrev = y > years[0]
      filter = d => d.slice(0, 4) === String(y)
    } else if (scope === 'month') {
      const p = this._distPeriod.month || this._defaultMonth()
      this._distPeriod.month = p
      periodLabel = `${p.year} 年 ${p.month} 月`
      const mk = this._sum.lastDay ? new Date(this._sum.lastDay + 'T00:00:00') : new Date()
      canNext = !(p.year === mk.getFullYear() && p.month === mk.getMonth() + 1)
      const min = this._sum.firstDay
      canPrev = !(min && p.year === Number(min.slice(0, 4)) && p.month === Number(min.slice(5, 7)))
      filter = d => d.slice(0, 7) === `${p.year}-${pad2(p.month)}`
    } else if (scope === 'week') {
      const p = this._distPeriod.week || this._defaultWeek()
      this._distPeriod.week = p
      periodLabel = `${p.year} 年 第${p.week}周`
      const ck = this._sum.lastDay ? isoWeek(new Date(this._sum.lastDay + 'T00:00:00')) : isoWeek(new Date())
      canNext = !(p.year === ck.y && p.week === ck.w)
      const mk = this._sum.firstDay ? isoWeek(new Date(this._sum.firstDay + 'T00:00:00')) : null
      canPrev = !(mk && p.year === mk.y && p.week === mk.w)
      filter = d => {
        const k = isoWeek(new Date(d + 'T00:00:00'))
        return k.y === p.year && k.w === p.week
      }
    }
    // 「全部」范围：显示该阶段的打卡天数（有记录的日子数）
    let totalDays = 0
    if (scope === 'all') totalDays = Object.keys(this._sum.days || {}).length
    const agg = this._aggregate(filter)
    const rank = agg.segs.map(s => ({
      name: s.name,
      initial: (s.name || ' ')[0],
      color: s.color,
      pct: agg.total ? Math.round(s.value / agg.total * 100) : 0,
      valText: checkin.fmtMinutes(s.value)
    }))
    const vm = {
      scope,
      totalDays,
      periodLabel,
      canNext,
      canPrev,
      legend: rank,
      donut: this._donutVM(agg, '累计总投入')
    }
    this._dist = vm   // 供 _renderDist 渲染使用
    return vm
  },

  _defaultMonth() {
    // 默认停在所选阶段最后打卡日所在月（数据停在过去时不落空档）
    const d = this._sum && this._sum.lastDay ? new Date(this._sum.lastDay + 'T00:00:00') : new Date()
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  },


  // ===== 分享：供分享详情页（pages/shareDetail）调用，生成三张统计图 =====
  // 三张图均为 ECharts canvas 导出 + 屏外 canvas 合成（utils/sharePoster.js）：
  // 每日统计 = iHour 式日期块卡头 + 图例；趋势 / 分布 = 还原页面卡头（标题 + tabs + 期号行）
  // 不用 snapshot 整页截图：webview 渲染器不支持（仅 skyline），takeSnapshot 直接报错。
  // 回传 out：{ daily/trend/dist: { path, title } | { error } | { disabled: true } }

  // 进入成绩单页（周打卡矩阵），沿用当前所选阶段；「全部阶段」无对应成绩单，入口隐藏
  onReportTap() {
    if (this._selStageId === ALL_STAGES_ID) return
    wx.navigateTo({ url: '/pages/reportCard/reportCard?stageId=' + (this._selStageId || '') })
  },

  // ===== 我的图鉴（卡6 精简橱窗，完整分组列表在 pages/decoDex 详情页）=====

  // 橱窗数据：已收集 ≤ 8 个 → 全部平铺、不出现「+N」格；> 8 个 → 前 7 个图标 + 末格
  // 「+N」（N = 已收集但未展示的款数 = 已收集数 − 7）；明细进详情页看
  _refreshDex() {
    const dex = decoBox.collection()
    const items = []
    dex.groups.forEach(g => g.slots.forEach(s => { if (s.got) items.push(s) }))
    const collapsed = items.length > 8
    const more = collapsed ? items.length - 7 : 0
    if (collapsed) items.length = 7
    this.setData({ dex, dexStrip: { items, more, collapsed } })
  },

  // 整卡可点：进图鉴详情页
  onDexTap() {
    wx.navigateTo({ url: '/pages/decoDex/decoDex' })
  },

  // 空态引导：去成绩单开第一盒（沿用当前所选阶段；「全部阶段」无成绩单，提示先切回单阶段）
  onDexReport() {
    if (this._selStageId === ALL_STAGES_ID) {
      wx.showToast({ title: '请先切换到单个阶段', icon: 'none' })
      return
    }
    this.onReportTap()
  },

  // 进入分享详情页
  onShareTap() {
    wx.navigateTo({ url: '/pages/shareDetail/shareDetail' })
  },

  buildShareImages(done) {
    const query = this.createSelectorQuery()
    query.select('#chart-daily').fields({ node: true })
    query.select('#chart-trend').fields({ node: true })
    query.select('#chart-dist').fields({ node: true })
    query.select('#poster-canvas').fields({ node: true })
    query.exec(res => {
      const node = i => (res && res[i] && res[i].node) || null
      const poster = node(3)
      const info = wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()
      const common = {
        dark: theme.isDarkNow(),
        windowWidth: info.windowWidth,
        pixelRatio: info.pixelRatio
      }
      const out = { daily: null, trend: null, dist: null }
      const tasks = []   // 合成共用屏外 canvas，需串行；导出在各自任务内进行

      // ---- 每日统计：当日无记录置灰 ----
      const dl = this.data.daily.legend || []
      if (!dl.length) {
        out.daily = { disabled: true }
      } else if (!node(0)) {
        out.daily = { error: '环形图未就绪，请返回重试' }
      } else {
        tasks.push(next => wx.canvasToTempFilePath({
          canvas: node(0),
          success: r => sharePoster.buildDailyPoster({
            ...common,
            canvas: poster,
            dayBlock: this._dailyDay,
            chartImg: r.tempFilePath,
            legend: dl
          }, (fp, err) => {
            out.daily = fp ? { path: fp } : { error: err || '合成失败' }
            next()
          }),
          fail: err => { out.daily = { error: (err && err.errMsg) || '导出失败' }; next() }
        }))
      }

      // ---- 投入趋势：所有桶均为 0 视为无数据置灰 ----
      const td = this._trendData
      const trendSum = td
        ? td.series.reduce((a, s) => a + s.data.reduce((x, v) => x + v, 0), 0)
        : 0
      if (!trendSum) {
        out.trend = { disabled: true }
      } else if (!node(1)) {
        out.trend = { error: '趋势图未就绪，请返回重试' }
      } else {
        const modeIdx = ['day7', 'week', 'month', 'year'].indexOf(this._trendMode)
        tasks.push(next => wx.canvasToTempFilePath({
          canvas: node(1),
          success: r => sharePoster.buildTrendPoster({
            ...common,
            canvas: poster,
            title: '投入趋势',
            subText: this.data.isAllStages ? '全部阶段' : '',
            tabs: { items: ['最近7天', '按周', '按月', '按年'], active: modeIdx },
            chartImg: r.tempFilePath
          }, (fp, err) => {
            out.trend = fp ? { path: fp } : { error: err || '合成失败' }
            next()
          }),
          fail: err => { out.trend = { error: (err && err.errMsg) || '导出失败' }; next() }
        }))
      }

      // ---- 投入分布：当前范围无记录置灰；「全部」卡头为记录天数纯文本 ----
      const dist = this.data.dist || {}
      const rg = dist.legend || []
      if (!rg.length) {
        out.dist = { disabled: true }
      } else if (!node(2)) {
        out.dist = { error: '分布图未就绪，请返回重试' }
      } else {
        const isAll = dist.scope === 'all'
        tasks.push(next => wx.canvasToTempFilePath({
          canvas: node(2),
          success: r => sharePoster.buildDailyPoster({
            ...common,
            canvas: poster,
            title: '投入分布',
            tabs: { items: ['全部', '年', '月', '周'], active: ['all', 'year', 'month', 'week'].indexOf(dist.scope) },
            subText: (this.data.isAllStages ? '全部阶段 · ' : '')
              + (isAll ? `在 QingBa2.0 记录时间的 ${dist.totalDays} 天` : dist.periodLabel),
            chartImg: r.tempFilePath,
            legend: rg
          }, (fp, err) => {
            out.dist = fp ? { path: fp } : { error: err || '合成失败' }
            next()
          }),
          fail: err => { out.dist = { error: (err && err.errMsg) || '导出失败' }; next() }
        }))
      }

      // 串行执行，全部完成后回传
      let i = 0
      const run = () => {
        if (i >= tasks.length) { done(out); return }
        tasks[i++](() => setTimeout(run, 60))
      }
      run()
    })
  },

  // 右上角菜单转发：默认无图卡片（带图转发走分享详情页）
  onShareAppMessage() {
    return share.appMessage('myStats')
  },

  // ===== 交互 =====

  onDailyPrev() { this._shiftDaily(-1) },
  onDailyNext() { this._shiftDaily(1) },
  _shiftDaily(n) {
    if (!this._sum) return
    const next = addDays(this._dailyDay, n)
    const max = this._sum.lastDay || checkin.todayStr()
    const min = this._sum.firstDay || max
    if (next < min || next > max) return
    this._dailyDay = next
    this.setData({ daily: this._buildDaily(next) })
    this._renderDaily()
  },

  onTrendMode(e) {
    const mode = e.currentTarget.dataset.mode
    if (!mode || mode === this._trendMode) return
    this._trendMode = mode
    this.setData({ trend: this._buildTrendVM(mode) })
    this._renderTrend()
  },

  onDistScope(e) {
    const scope = e.currentTarget.dataset.scope
    if (!scope || scope === this._distScope) return
    this._distScope = scope
    if (scope === 'week' && !this._distPeriod.week) {
      this._distPeriod.week = this._defaultWeek()
    }
    if (scope === 'year' && !this._distPeriod.year) {
      const years = this._periodYears(this._sum)
      this._distPeriod.year = years[years.length - 1]
    }
    const dist = this._buildDistVM()
    this.setData({ dist })
    this._renderDist()
  },

  onDistPrev() { this._shiftDist(-1) },
  onDistNext() { this._shiftDist(1) },
  _shiftDist(n) {
    if (!this._sum) return
    if (this._distScope === 'year') {
      const years = this._periodYears(this._sum)
      const idx = years.indexOf(this._distPeriod.year)
      const next = years[idx + n]
      if (next === undefined) return
      this._distPeriod.year = next
    } else if (this._distScope === 'week') {
      const p = this._distPeriod.week || this._defaultWeek()
      const m = isoWeekMonday(p.year, p.week)
      m.setDate(m.getDate() + n * 7)
      const k = isoWeek(m)
      // 范围：firstDay 所在周 ~ 最后打卡日所在周（后面没数据的周不可翻）
      const ck = this._sum.lastDay ? isoWeek(new Date(this._sum.lastDay + 'T00:00:00')) : isoWeek(new Date())
      if (k.y > ck.y || (k.y === ck.y && k.w > ck.w)) return
      const min = this._sum.firstDay
      if (min) {
        const mk = isoWeek(new Date(min + 'T00:00:00'))
        if (k.y < mk.y || (k.y === mk.y && k.w < mk.w)) return
      }
      this._distPeriod.week = { year: k.y, week: k.w }
    } else {
      const p = this._distPeriod.month || this._defaultMonth()
      let { year, month } = p
      month += n
      if (month < 1) { month = 12; year -= 1 }
      if (month > 12) { month = 1; year += 1 }
      // 范围：firstDay 所在月 ~ 最后打卡日所在月（后面没数据的月不可翻）
      const last = this._sum.lastDay ? new Date(this._sum.lastDay + 'T00:00:00') : new Date()
      if (year > last.getFullYear() || (year === last.getFullYear() && month > last.getMonth() + 1)) return
      const min = this._sum.firstDay
      if (min) {
        const minY = Number(min.slice(0, 4))
        const minM = Number(min.slice(5, 7))
        if (year < minY || (year === minY && month < minM)) return
      }
      this._distPeriod.month = { year, month }
    }
    const dist = this._buildDistVM()
    this.setData({ dist })
    this._renderDist()
  },

  // 资源 → 颜色映射（iHour 规律）：按资源首次打卡日期从早到晚排序，循环取 PALETTE 色。
  // 只由打卡数据决定，数据不变颜色不变；同日内多个新资源按当日记录顺序。
  // 边界：补打更早日期的记录会让后续资源整体轮换一位（可接受，iHour 原生是创建时写死）
  _buildColorMap() {
    const byDay = this._byDay || {}
    const seen = []
    const seenSet = {}
    Object.keys(byDay).sort().forEach(day => {
      for (const name in byDay[day]) {
        if (!seenSet[name]) { seenSet[name] = true; seen.push(name) }
      }
    })
    const map = {}
    seen.forEach((name, i) => { map[name] = PALETTE[i % PALETTE.length] })
    return map
  },

  // 单资源取色：查映射，查不到（防御）回退第 1 色
  _colorOf(name) {
    return (this._colorMap && this._colorMap[name]) || PALETTE[0]
  },

  // ===== 图表 =====
  // 每日统计环形图 / 趋势堆叠柱：ECharts（定制 utils/echarts，含 pie/bar）
  // 投入分布环形图：ECharts（与每日统计同款）

  _ensureCharts() {
    if (this._chartReady) return
    this._chartReady = true
    this._createChart('chart-daily', (canvas, w, h, dpr) => {
      const chart = echarts.init(canvas, null, { width: w, height: h, devicePixelRatio: dpr })
      canvas.setChart(chart)
      this._dailyChart = chart
      this._renderDaily()
    })
    this._createChart('chart-trend', (canvas, w, h, dpr) => {
      const chart = echarts.init(canvas, null, { width: w, height: h, devicePixelRatio: dpr })
      canvas.setChart(chart)
      this._trendChart = chart
      this._renderTrend()
    })
    this._createChart('chart-dist', (canvas, w, h, dpr) => {
      const chart = echarts.init(canvas, null, { width: w, height: h, devicePixelRatio: dpr })
      canvas.setChart(chart)
      this._distChart = chart
      this._renderDist()
    })
    this._createChart('chart-ring', (canvas, w, h, dpr) => {
      const chart = echarts.init(canvas, null, { width: w, height: h, devicePixelRatio: dpr })
      canvas.setChart(chart)
      this._ringChart = chart
      this._renderRing()
    })
  },

  _disposeCharts() {
    if (this._dailyChart) {
      try { this._dailyChart.dispose() } catch (e) {}
      this._dailyChart = null
    }
    if (this._trendChart) {
      try { this._trendChart.dispose() } catch (e) {}
      this._trendChart = null
    }
    if (this._distChart) {
      try { this._distChart.dispose() } catch (e) {}
      this._distChart = null
    }
    if (this._ringChart) {
      try { this._ringChart.dispose() } catch (e) {}
      this._ringChart = null
    }
    this._chartReady = false
  },

  _createChart(domId, onInit) {
    const query = wx.createSelectorQuery()
    query.select('#' + domId).fields({ node: true, size: true }).exec(res => {
      if (!res || !res[0] || !res[0].node) return
      const canvasNode = res[0].node
      const width = res[0].width
      const height = res[0].height
      const dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio
      const ctx = canvasNode.getContext('2d')
      const canvas = new WxCanvas(ctx, domId, true, canvasNode)
      if (echarts.setPlatformAPI) {
        echarts.setPlatformAPI({ createCanvas: () => canvas })
      } else if (echarts.setCanvasCreator) {
        echarts.setCanvasCreator(() => canvas)
      }
      if (typeof onInit === 'function') onInit(canvas, width, height, dpr)
    })
  },

  // 每日统计环形图（ECharts pie）：无数据画灰环 + 中心「暂无记录」；
  // 中心三行：今日总投入（小）/ 投入数（大粗）/ 单位（小），单位随口径切换（<1h 用分钟）；
  // 图内不显示 label / legend（名字与占比看卡底图例），详情靠触摸 tooltip
  _renderDaily() {
    if (!this._dailyChart || !this._daily) return
    const { segs, total } = this._daily
    const isDark = theme.isDarkNow()
    const tColor = isDark ? 'rgba(255,255,255,.9)' : 'rgba(0,0,0,.9)'
    const sColor = isDark ? 'rgba(255,255,255,.5)' : '#737373'
    const track = isDark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)'
    let numText = '暂无记录'
    let unitText = ''
    if (total > 0) {
      if (total < 60) { numText = String(total); unitText = '分钟' }
      else {
        const h = total / 60
        numText = String(Number.isInteger(h) ? h : Number(h.toFixed(1)))
        unitText = '小时'
      }
    }
    // 扇区间隙：边框色 = 卡片背景（浅 #fff / 深 #191919），视觉上挖出缝隙；
    // 空环不加（单块整环会被 borderRadius 切出豁口）
    const borderColor = isDark ? '#191919' : '#ffffff'
    const data = segs.length
      ? segs.map(s => ({ name: s.name, value: s.value, itemStyle: { color: s.color, borderColor, borderWidth: 2, borderRadius: 6 } }))
      : [{ name: '', value: 1, itemStyle: { color: track } }]
    this._dailyChart.setOption({
      // 中心三行：以容器垂直中心对称分布——中行中轴对饼心（middle），
      // 上行字底 / 下行字顶分别贴 44% / 56%（关于 50% 对称），与各行字号解耦
      title: [
        {
          text: total > 0 ? '今日总投入' : '',
          left: 'center', top: '42%',
          textVerticalAlign: 'bottom',
          textStyle: { fontSize: 12, color: sColor }
        },
        {
          text: numText,
          left: 'center', top: '50%',
          textVerticalAlign: 'middle',
          textStyle: total > 0
            ? { fontSize: 30, color: sColor }
            : { fontSize: 16, color: sColor }
        },
        {
          text: unitText,
          left: 'center', top: '58%',
          textVerticalAlign: 'top',
          textStyle: { fontSize: 11, color: sColor }
        }
      ],
      tooltip: {
        show: segs.length > 0,
        trigger: 'item',
        confine: true,
        formatter: p => (p.name ? p.marker + `${p.name}：${checkin.fmtMinutes(p.value)}（${p.percent}%）` : '')
      },
      series: [{
        type: 'pie',
        radius: ['48%', '78%'],
        center: ['50%', '50%'],
        // 标签贴画布左右边缘（利用全部横向宽度），防裁剪；重叠的自动隐藏
        label: {
          show: true,
          color: sColor,
          fontSize: 11,
          alignTo: 'edge',
          edgeDistance: 8,
          bleedMargin: 5
        },
        labelLine: {
          show: true,
          length: 12,
          length2: 0,
          maxSurfaceAngle: 80,
          lineStyle: { color: isDark ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.2)' }
        },
        labelLayout: { hideOverlap: true },
        emphasis: { scale: false },
        animationDuration: 200,
        data
      }]
    }, true)
  },

_renderDist() {
    if (!this._distChart || !this._dist) return
    const d = this._dist.donut || {}
    const segs = d.segments || []
    const total = d.total || 0
    const sub = d.sub || ''
    const isDark = theme.isDarkNow()
    const tColor = isDark ? 'rgba(255,255,255,.9)' : 'rgba(0,0,0,.9)'
    const sColor = isDark ? 'rgba(255,255,255,.5)' : '#737373'
    const track = isDark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)'
    let numText = '暂无记录'
    let unitText = ''
    if (total > 0) {
      if (total < 60) { numText = String(total); unitText = '分钟' }
      else {
        const h = total / 60
        numText = String(Number.isInteger(h) ? h : Number(h.toFixed(1)))
        unitText = '小时'
      }
    }
    // 扇区间隙：边框色 = 卡片背景（浅 #fff / 深 #191919），视觉上挖出缝隙；
    // 空环不加（单块整环会被 borderRadius 切出豁口）
    const borderColor = isDark ? '#191919' : '#ffffff'
    const data = segs.length
      ? segs.map(s => ({ name: s.name, value: s.value, itemStyle: { color: s.color, borderColor, borderWidth: 2, borderRadius: 6 } }))
      : [{ name: '', value: 1, itemStyle: { color: track } }]
    this._distChart.setOption({
      // 中心三行：以容器垂直中心对称分布——中行中轴对饼心（middle），
      // 上行字底 / 下行字顶分别贴 44% / 56%（关于 50% 对称），与各行字号解耦
      title: [
        {
          text: total > 0 ? sub : '',
          left: 'center', top: '42%',
          textVerticalAlign: 'bottom',
          textStyle: { fontSize: 12, color: sColor }
        },
        {
          text: numText,
          left: 'center', top: '50%',
          textVerticalAlign: 'middle',
          textStyle: total > 0
            ? { fontSize: 30, color: sColor }
            : { fontSize: 16, color: sColor }
        },
        {
          text: unitText,
          left: 'center', top: '58%',
          textVerticalAlign: 'top',
          textStyle: { fontSize: 11, color: sColor }
        }
      ],
      tooltip: {
        show: segs.length > 0,
        trigger: 'item',
        confine: true,
        formatter: p => (p.name ? p.marker + `${p.name}：${checkin.fmtMinutes(p.value)}（${p.percent}%）` : '')
      },
      series: [{
        type: 'pie',
        radius: ['48%', '78%'],
        center: ['50%', '50%'],
        // 标签贴画布左右边缘（利用全部横向宽度），防裁剪；重叠的自动隐藏
        label: {
          show: true,
          color: sColor,
          fontSize: 11,
          alignTo: 'edge',
          edgeDistance: 8,
          bleedMargin: 5
        },
        labelLine: {
          show: true,
          length: 12,
          length2: 0,
          maxSurfaceAngle: 80,
          lineStyle: { color: isDark ? 'rgba(255,255,255,.3)' : 'rgba(0,0,0,.2)' }
        },
        labelLayout: { hideOverlap: true },
        emphasis: { scale: false },
        animationDuration: 200,
        data
      }]
    }, true)
  },

  _renderTrend() {
    if (!this._trendChart || !this._trendData) return
    const isDark = theme.isDarkNow()
    const lineColor = isDark ? 'rgba(255,255,255,.10)' : 'rgba(0,0,0,.06)'
    const labelColor = isDark ? 'rgba(255,255,255,.5)' : '#8e8e93'
    const borderColor = isDark ? '#191919' : '#ffffff'   // 段间挖空缝 = 卡片背景色
    const { labels, series } = this._trendData
    this._trendChart.setOption({
      grid: { left: 44, right: 14, top: 24, bottom: 26 },
      tooltip: {
        show: true,
        trigger: 'axis',
        confine: true,
        axisPointer: { type: 'shadow' },
        formatter: params => {
          if (!params || !params.length) return ''
          const lines = params
            .filter(p => p.value > 0)
            .map(p => p.marker + `${p.seriesName} ${checkin.fmtMinutes(p.value)}`)
          return [params[0].axisValue].concat(lines.length ? lines : ['无记录']).join('\n')
        }
      },
      xAxis: {
        type: 'category',
        data: labels,
        axisTick: { show: false },
        axisLine: { show: false },   // 柱底 border 溢出会打断轴线，直接隐藏（柱列即基线）
        axisLabel: { color: labelColor, fontSize: 10, interval: this._trendMode === 'week' ? 0 : 'auto' }
      },
      yAxis: {
        type: 'value',
        axisLabel: {
          color: labelColor,
          fontSize: 10,
          formatter: v => (v >= 60 ? `${Math.round(v / 60 * 10) / 10}h` : v)
        },
        splitLine: { lineStyle: { color: lineColor } }
      },
      // 堆叠柱圆角：顶端段上圆、底端段下圆、单段柱四角全圆；中间段不加（否则段间露豁口）
      series: series.map((s, si) => ({
        name: s.name,
        type: 'bar',
        stack: 'total',
        barMaxWidth: 22,
        barCategoryGap: '45%',
        data: s.data.map((v, bi) => {
          if (!(v > 0)) return v
          const isTop = !series.some((t, ti) => ti > si && t.data[bi] > 0)
          const isBottom = !series.some((t, ti) => ti < si && t.data[bi] > 0)
          const radius = isTop && isBottom ? 4 : isTop ? [4, 4, 0, 0] : isBottom ? [0, 0, 4, 4] : 0
          return radius
            ? { value: v, itemStyle: { color: s.color, borderRadius: radius, borderColor, borderWidth: 1 } }
            : { value: v, itemStyle: { borderColor, borderWidth: 1 } }
        }),
        itemStyle: { color: s.color, borderColor, borderWidth: 1 }
      }))
    }, true)
  },

  // ---- 分组投入对比（雷达图，旧「数据统计」页同款图形，随本页替代后应反馈加回） ----

  // 雷达图的分组轴集合：只保留有投入（有效分钟 > 0）的分组，避免大量零值空轴撑场面。
  // 候选仍是「当前阶段显示的分组 ∪ 记录里出现过的分组」——后者兜住官方分组调整后的
  // 历史数据（若只按当前分组取轴，会「有数据但没轴」而画不出来）；
  // 熏听轴依旧随设置页开关出现（关闭时不在候选里）。
  // 有数据的组不足 3 个时按 主线绘本/分级/动画 顺序补齐到 3 轴（雷达至少 3 轴才成形，
  // 补的轴允许零值；全零时 _renderRing 照旧画「暂无记录」占位）
  _ringAxisKeys() {
    const stageId = this._selStageId
    const valByKey = {}
    ;(this._ringData || []).forEach(d => { if (d && d.key) valByKey[d.key] = d.value })
    let candidate = []
    if (stageId === ALL_STAGES_ID) {
      // 「全部阶段」：当前路线各阶段分组的并集；按 GROUP_ORDER 稳定排序，
      // 非标准 key（大循环中文分组）按首次出现顺序殿后，避免切换口径时轴序跳动
      ;(this._routeStageIds || []).forEach(sid => {
        candidate = candidate.concat(resources.getStageGroupKeys(sid) || [])
      })
      const order = {}
      resources.GROUP_ORDER.forEach((k, i) => { order[k] = i })
      const seen = {}
      candidate = candidate.filter(k => {
        if (seen[k]) return false
        seen[k] = true
        return true
      })
      let extra = resources.GROUP_ORDER.length
      const rank = {}
      candidate.forEach(k => { if (order[k] === undefined) rank[k] = extra++ })
      candidate.sort((a, b) =>
        (order[a] !== undefined ? order[a] : rank[a]) - (order[b] !== undefined ? order[b] : rank[b]))
    } else if (stageId) {
      candidate = resources.getStageGroupKeys(stageId).slice()
    }
    Object.keys(valByKey).forEach(k => {
      if (candidate.indexOf(k) < 0) candidate.push(k)
    })
    const keys = candidate.filter(k => (valByKey[k] || 0) > 0)
    ;[
      'main_picture_books',    // 主线绘本
      'main_graded_readers',   // 主线分级
      'main_animations'        // 主线动画
    ].forEach(k => {
      if (keys.length >= 3) return
      if (keys.indexOf(k) < 0) keys.push(k)
    })
    return keys
  },

  // 各分组时长值：按 _ringAxisKeys 顺序取，无数据的轴保留为 0
  _ringValues() {
    const valByKey = {}
    ;(this._ringData || []).forEach(d => { valByKey[d.key] = d.value })
    return this._ringAxisKeys().map(k => valByKey[k] || 0)
  },

  _renderRing() {
    if (!this._ringChart || !this._ringData) return
    const axisKeys = this._ringAxisKeys()
    // 3 轴以下画不出雷达形状，直接不画（避免 ECharts 报错；官方分组最少 7 个，仅极端兜底）
    if (axisKeys.length < 3) return
    const vals = this._ringValues()
    const isDark = theme.isDarkNow()   // canvas 走不了 CSS 媒体查询，需含「跟随系统」的真实深色
    const subTextColor = isDark ? 'rgba(255,255,255,0.5)' : '#737373'
    const splitColor = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)'
    const hasAny = vals.some(v => v > 0)
    const maxVal = Math.max.apply(null, vals) || 1
    const option = {
      // 全零（该阶段无记录）：轴线仍在、数据面缩为中心点，加「暂无记录」占位（与环形图同套路）
      title: {
        text: hasAny ? '' : '暂无记录',
        left: 'center', top: '52%',
        textVerticalAlign: 'middle',
        textStyle: { fontSize: 14, color: subTextColor }
      },
      radar: {
        center: ['50%', '54%'],
        radius: '62%',
        indicator: axisKeys.map(k => ({ name: resources.getGroupLabel(k), max: maxVal })),
        axisName: { color: subTextColor, fontSize: 12 },
        splitLine: { lineStyle: { color: splitColor } },
        axisLine: { lineStyle: { color: splitColor } },
        splitArea: { show: false }
      },
      series: [{
        type: 'radar',
        symbol: 'circle',
        symbolSize: 4,
        data: [{
          value: vals,
          name: '分组投入',
          // iHour 粉彩同族暖橙（#F5A742）：面积顶部 .26 渐隐到底 .05（对象式渐变，不依赖 graphic 命名空间），
          // 描边/数据点实色——与整页色板统一（旧数据统计页为品牌绿，与本页粉彩系不搭）
          areaStyle: {
            color: {
              type: 'linear',
              x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [
                { offset: 0, color: 'rgba(245,167,66,.26)' },
                { offset: 1, color: 'rgba(245,167,66,.05)' }
              ]
            }
          },
          lineStyle: { color: 'rgba(245,167,66,.85)', width: 2 },
          itemStyle: { color: 'rgba(245,167,66,.9)' }
        }]
      }]
    }
    // 轴数变化时必须 notMerge：ECharts 对 indicator 数组是按下标合并的，
    // 轴数变少时会残留旧轴 / 标签错位（切阶段、开关熏听都会改变轴数）
    const axisChanged = this._ringAxisCount !== axisKeys.length
    this._ringAxisCount = axisKeys.length
    this._ringChart.setOption(option, axisChanged)
  },

  // ===== canvas 触摸转发（原生 canvas 收不到手势，手动 dispatch 给 zrender） =====
  _chartByTouch(e) {
    const id = e.currentTarget.id
    if (id === 'chart-daily') return this._dailyChart
    if (id === 'chart-trend') return this._trendChart
    return null
  },

  _wrapTouch(event) {
    for (let i = 0; i < event.touches.length; ++i) {
      const touch = event.touches[i]
      touch.offsetX = touch.x
      touch.offsetY = touch.y
    }
    return event
  },

  onChartTouchStart(e) {
    const chart = this._chartByTouch(e)
    if (chart && e.touches.length > 0) {
      const touch = e.touches[0]
      const handler = chart.getZr().handler
      handler.dispatch('mousedown', { zrX: touch.x, zrY: touch.y, preventDefault: () => {}, stopImmediatePropagation: () => {}, stopPropagation: () => {} })
      handler.dispatch('mousemove', { zrX: touch.x, zrY: touch.y, preventDefault: () => {}, stopImmediatePropagation: () => {}, stopPropagation: () => {} })
      handler.processGesture(this._wrapTouch(e), 'start')
    }
  },

  onChartTouchMove(e) {
    const chart = this._chartByTouch(e)
    if (chart && e.touches.length > 0) {
      const touch = e.touches[0]
      const handler = chart.getZr().handler
      handler.dispatch('mousemove', { zrX: touch.x, zrY: touch.y, preventDefault: () => {}, stopPropagation: () => {} })
      handler.processGesture(this._wrapTouch(e), 'change')
    }
  },

  onChartTouchEnd(e) {
    const chart = this._chartByTouch(e)
    if (chart) {
      const touch = e.changedTouches ? e.changedTouches[0] : {}
      const handler = chart.getZr().handler
      handler.dispatch('mouseup', { zrX: touch.x, zrY: touch.y, preventDefault: () => {}, stopImmediatePropagation: () => {}, stopPropagation: () => {} })
      handler.dispatch('click', { zrX: touch.x, zrY: touch.y, preventDefault: () => {}, stopPropagation: () => {} })
      handler.processGesture(this._wrapTouch(e), 'end')
    }
  }
})
