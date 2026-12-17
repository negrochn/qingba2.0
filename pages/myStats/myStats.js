const { themedPage, toast } = require('../../utils/page')
const checkin = require('../../utils/checkin')
const resources = require('../../utils/resources.js')
const theme = require('../../utils/theme')
const share = require('../../utils/share.js')
const sharePoster = require('../../utils/sharePoster.js')
const echarts = require('../../utils/echarts')
const WxCanvas = require('../../utils/wx-canvas')
const decoBox = require('../../utils/decoBox')
const { stageFilter, ALL_STAGES_ID } = require('../../utils/stageFilter')
const { isoWeek, isoWeekMonday } = require('../../utils/calendar')
const { PALETTE } = require('../../utils/weeklySheet')
const CHARTS = { daily: '_renderDaily', trend: '_renderTrend', dist: '_renderDist', ring: '_renderRing' }
const WEEK_CN = ['周日', '周一', '周二', '周三', '周四', '周五', '周六']
function isoWeekLabel(d) { return '第' + isoWeek(d).w + '周' }
function pad2(n) { return String(n).padStart(2, '0') }
function addDays(dayStr, n) {
  const t = new Date(dayStr + 'T00:00:00')
  t.setDate(t.getDate() + n)
  return checkin.todayStr(t)
}
function weekCn(dayStr) { return WEEK_CN[new Date(dayStr + 'T00:00:00').getDay()] }
function fmtHoursNum(min) {
  const h = min / 60
  return String(Number(h.toFixed(1)))
}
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

Page(themedPage({
  data: {
    kpi: {}, daily: { label: '', canNext: false, legend: [] }, trend: { mode: 'day7' }, stageNames: [],
    stageIndex: 0, stageName: '', isAllStages: false,
    dist: { scope: 'all', periodLabel: '', canNext: false, top: null, tail: [] }, dex: null,
    dexStrip: { items: [], more: 0, collapsed: false }
  },
  onLoad() {
    this._trendMode = 'day7'
    this._distScope = 'all'
    this._distPeriod = {}
    this._initStageOptions()
  },
  onShow() {
    if (this._loadedRouteId !== checkin.getCurrentRouteId()) this._initStageOptions()
    this._refresh()
    this._refreshDex()
  },
  onReady() {
    prepareEcharts()
    this._ensureCharts()
  },
  onUnload() { this._disposeCharts() },
  ...stageFilter(true),
  _aggregate(filter) {
    const byDay = this._byDay || {}, agg = {}
    let total = 0
    for (const day in byDay) {
      if (filter && !filter(day)) continue
      for (const name in byDay[day]) {
        agg[name] = (agg[name] || 0) + byDay[day][name]
        total += byDay[day][name]
      }
    }
    const items = Object.keys(agg).map(name => ({ name, value: Math.round(agg[name]) }))
      .sort((a, b) => b.value - a.value)
    const segs = items.map(s => ({ name: s.name, value: s.value, color: this._colorOf(s.name) }))
    return { total: Math.round(total), segs }
  },

  // 一次读取建立日期与资源矩阵。全部阶段按当前路线的阶段 ID 过滤，零折算不计入统计。
  _stageSummary() {
    const stages = new Set(this._selStageId === ALL_STAGES_ID ? this._routeStageIds : [this._selStageId])
    const days = {}, resources = {}, groups = {}
    let totalRecords = 0, totalMinutes = 0
    checkin.forEachRecord(checkin.getAll(), (r, day) => {
      if (!stages.has(r.stageId)) return
      const m = checkin.effectiveMinutes(r)
      if (m <= 0) return
      totalRecords++
      totalMinutes += m
      const name = r.resourceName || '未命名', key = r.groupKey || r.groupLabel || '未分组'
      if (!days[day]) days[day] = {}
      days[day][name] = (days[day][name] || 0) + m
      resources[name] = (resources[name] || 0) + m
      groups[key] = (groups[key] || 0) + m
    })
    const dates = Object.keys(days).sort()
    const byResource = Object.keys(resources).sort((a, b) => Math.round(resources[b]) - Math.round(resources[a]))
    const byGroup = Object.keys(groups).map(key => ({ key, value: Math.round(groups[key]) }))
    return {
      totalRecords, totalMinutes: Math.round(totalMinutes), days, byResource, byGroup,
      firstDay: dates[0] || '', lastDay: dates[dates.length - 1] || ''
    }
  },
  _totalReads() {
    if (this._selStageId !== ALL_STAGES_ID) return checkin.totalReadCountByStage(this._selStageId)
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

  _refresh() {
    const sum = this._stageSummary()
    this._sum = sum
    this._dailyDay = sum.lastDay || checkin.todayStr()
    this._byDay = sum.days
    this._colorMap = this._buildColorMap()
    this._ringData = sum.byGroup
    const kpi = {
      records: String(sum.totalRecords), hours: fmtHoursNum(sum.totalMinutes),
      days: String(Object.keys(sum.days || {}).length), reads: String(this._totalReads())
    }
    this._distPeriod = {}
    const years = this._periodYears(sum)
    this._distPeriod.year = years[years.length - 1]
    const daily = this._buildDaily(this._dailyDay)
    const dist = this._buildDistVM()
    this._buildTrendVM(this._trendMode)
    this.setData({ kpi, daily, trend: { mode: this._trendMode }, dist })
    this._renderTrend()
    this._renderDaily()
    this._renderDist()
    this._renderRing()
  },
  _periodYears(sum) {
    const end = sum.lastDay ? Number(sum.lastDay.slice(0, 4)) : new Date().getFullYear()
    const start = sum.firstDay ? Number(sum.firstDay.slice(0, 4)) : end
    const years = []
    for (let y = start; y <= end; y++) years.push(y)
    return years
  },

  _buildDaily(dayStr) {
    const agg = this._aggregate(d => d === dayStr)
    const legend = this._legend(agg)
    this._daily = { segs: agg.segs, total: agg.total }
    return {
      label: this._dayLabel(dayStr), canNext: dayStr < (this._sum.lastDay || checkin.todayStr()),
      canPrev: this._sum ? dayStr > (this._sum.firstDay || dayStr) : false, legend
    }
  },
  _legend(agg) {
    return agg.segs.map(s => ({
      name: s.name, initial: (s.name || ' ')[0], color: s.color,
      pct: agg.total ? Math.round(s.value / agg.total * 100) : 0, valText: checkin.fmtMinutes(s.value)
    }))
  },
  _donutVM(agg, sub) { return { segments: agg.segs, total: agg.total, sub: agg.total > 0 ? sub : '' } },
  _dayLabel(dayStr) {
    const d = new Date(dayStr + 'T00:00:00')
    return `${d.getMonth() + 1}月${d.getDate()}日`
  },

  // 时间窗口对齐最后打卡日，按首次打卡顺序固定配色。
  _buildTrendVM(mode) {
    const byDay = this._byDay || {}, names = this._sum.byResource
    const keys = [], labels = []
    if (mode === 'day7') {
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
      : mode === 'month' ? d => d.slice(0, 7) : d => d.slice(0, 4)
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
    const src = this._sum && this._sum.lastDay ? new Date(this._sum.lastDay + 'T00:00:00') : new Date()
    const k = isoWeek(src)
    return { year: k.y, week: k.w }
  },
  _buildDistVM() {
    const scope = this._distScope
    let filter = null, periodLabel = '', canNext = false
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
    let totalDays = 0
    if (scope === 'all') totalDays = Object.keys(this._sum.days || {}).length
    const agg = this._aggregate(filter), rank = this._legend(agg)
    const vm = { scope, totalDays, periodLabel, canNext, canPrev, legend: rank, donut: this._donutVM(agg, '累计总投入') }
    this._dist = vm
    return vm
  },

  _defaultMonth() {
    const d = this._sum && this._sum.lastDay ? new Date(this._sum.lastDay + 'T00:00:00') : new Date()
    return { year: d.getFullYear(), month: d.getMonth() + 1 }
  },
  onReportTap() {
    if (this._selStageId === ALL_STAGES_ID) return
    wx.navigateTo({ url: '/pages/reportCard/reportCard?stageId=' + (this._selStageId || '') })
  },
  _refreshDex() {
    const dex = decoBox.collection(), items = []
    dex.groups.forEach(g => g.slots.forEach(s => { if (s.got) items.push(s) }))
    const collapsed = items.length > 8
    const more = collapsed ? items.length - 7 : 0
    if (collapsed) items.length = 7
    this.setData({ dex, dexStrip: { items, more, collapsed } })
  },
  onDexTap() { wx.navigateTo({ url: '/pages/decoDex/decoDex' }) },
  onDexReport() {
    if (this._selStageId === ALL_STAGES_ID) return toast('请先切换到单个阶段')
    this.onReportTap()
  },
  onShareTap() { wx.navigateTo({ url: '/pages/shareDetail/shareDetail' }) },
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
      const common = { dark: theme.isDarkNow(), windowWidth: info.windowWidth, pixelRatio: info.pixelRatio }
      const out = { daily: null, trend: null, dist: null }
      // 三张分享图顺序导出，共用同一个合成画布，单张失败不影响后续任务。
      const tasks = []
      function enqueue(key, index, enabled, label, compose, options) {
        const canvas = node(index)
        if (!enabled) out[key] = { disabled: true }
        else if (!canvas) out[key] = { error: label + '未就绪，请返回重试' }
        else tasks.push(next => {
          function complete(result) {
            out[key] = result
            next()
          }
          wx.canvasToTempFilePath({
            canvas,
            success: r => compose({ ...common, canvas: poster, ...options, chartImg: r.tempFilePath },
              (fp, err) => complete(fp ? { path: fp } : { error: err || '合成失败' })),
            fail: err => complete({ error: (err && err.errMsg) || '导出失败' })
          })
        })
      }
      const daily = this.data.daily.legend || []
      enqueue('daily', 0, daily.length, '环形图', sharePoster.buildDailyPoster, { dayBlock: this._dailyDay, legend: daily })
      const td = this._trendData
      const trendSum = td && td.series.reduce((a, s) => a + s.data.reduce((x, v) => x + v, 0), 0)
      const mode = ['day7', 'week', 'month', 'year'].indexOf(this._trendMode)
      enqueue('trend', 1, trendSum, '趋势图', sharePoster.buildTrendPoster, {
        title: '投入趋势', subText: this.data.isAllStages ? '全部阶段' : '',
        tabs: { items: ['最近7天', '按周', '按月', '按年'], active: mode }
      })
      const dist = this.data.dist || {}, legend = dist.legend || []
      const scope = ['all', 'year', 'month', 'week'].indexOf(dist.scope)
      const period = scope === 0 ? '在 QingBa2.0 记录时间的 ' + dist.totalDays + ' 天' : dist.periodLabel
      enqueue('dist', 2, legend.length, '分布图', sharePoster.buildDailyPoster, {
        title: '投入分布', legend, subText: (this.data.isAllStages ? '全部阶段 · ' : '') + period,
        tabs: { items: ['全部', '年', '月', '周'], active: scope }
      })
      let i = 0
      const run = () => {
        if (i >= tasks.length) { done(out); return }
        tasks[i++](() => setTimeout(run, 60))
      }
      run()
    })
  },
  onShareAppMessage() { return share.appMessage('myStats') },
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
    if (scope === 'week' && !this._distPeriod.week) this._distPeriod.week = this._defaultWeek()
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
      const last = this._sum.lastDay ? new Date(this._sum.lastDay + 'T00:00:00') : new Date()
      if (year > last.getFullYear() || (year === last.getFullYear() && month > last.getMonth() + 1)) return
      const min = this._sum.firstDay
      if (min) {
        const minY = Number(min.slice(0, 4)), minM = Number(min.slice(5, 7))
        if (year < minY || (year === minY && month < minM)) return
      }
      this._distPeriod.month = { year, month }
    }
    const dist = this._buildDistVM()
    this.setData({ dist })
    this._renderDist()
  },

  _buildColorMap() {
    const names = new Set()
    for (const day of Object.keys(this._byDay).sort()) {
      for (const name in this._byDay[day]) names.add(name)
    }
    const map = {}
    ;[...names].forEach((name, i) => { map[name] = PALETTE[i % PALETTE.length] })
    return map
  },
  _colorOf(name) { return (this._colorMap && this._colorMap[name]) || PALETTE[0] },

  // 画布节点异步就绪，图表创建后按各自最新数据绘制。
  _ensureCharts() {
    if (this._chartReady) return
    this._chartReady = true
    Object.keys(CHARTS).forEach(name => {
      this._createChart('chart-' + name, (canvas, width, height, devicePixelRatio) => {
        const chart = echarts.init(canvas, null, { width, height, devicePixelRatio })
        canvas.setChart(chart)
        this['_' + name + 'Chart'] = chart
        this[CHARTS[name]]()
      })
    })
  },
  _disposeCharts() {
    for (const name of Object.keys(CHARTS)) {
      const key = '_' + name + 'Chart'
      if (!this[key]) continue
      try { this[key].dispose() } catch (e) {}
      this[key] = null
    }
    this._chartReady = false
  },
  _createChart(domId, onInit) {
    const query = wx.createSelectorQuery()
    query.select('#' + domId).fields({ node: true, size: true }).exec(res => {
      if (!res || !res[0] || !res[0].node) return
      const canvasNode = res[0].node, width = res[0].width
      const height = res[0].height
      const dpr = (wx.getWindowInfo ? wx.getWindowInfo() : wx.getSystemInfoSync()).pixelRatio
      const ctx = canvasNode.getContext('2d')
      const canvas = new WxCanvas(ctx, domId, true, canvasNode)
      if (echarts.setPlatformAPI) {
        echarts.setPlatformAPI({ createCanvas: () => canvas })
      } else if (echarts.setCanvasCreator) echarts.setCanvasCreator(() => canvas)
      if (typeof onInit === 'function') onInit(canvas, width, height, dpr)
    })
  },

  _renderDaily() {
    if (this._daily) this._drawDonut(this._dailyChart, this._daily.segs, this._daily.total, '今日总投入')
  },
  _renderDist() {
    if (!this._dist) return
    const { segments, total, sub } = this._dist.donut
    this._drawDonut(this._distChart, segments, total, sub)
  },
  _drawDonut(chart, segs, total, sub) {
    if (!chart) return
    const isDark = theme.isDarkNow()
    const sColor = isDark ? 'rgba(255,255,255,.5)' : '#737373'
    const track = isDark ? 'rgba(255,255,255,.08)' : 'rgba(0,0,0,.06)'
    let numText = '暂无记录', unitText = ''
    if (total > 0) {
      if (total < 60) { numText = String(total); unitText = '分钟' }
      else {
        const h = total / 60
        numText = String(Number.isInteger(h) ? h : Number(h.toFixed(1)))
        unitText = '小时'
      }
    }
    const borderColor = isDark ? '#191919' : '#ffffff'
    const data = segs.length
      ? segs.map(s => ({ name: s.name, value: s.value, itemStyle: { color: s.color, borderColor, borderWidth: 2, borderRadius: 6 } }))
      : [{ name: '', value: 1, itemStyle: { color: track } }]
    const title = (text, top, textVerticalAlign, fontSize) => ({
      text, left: 'center', top, textVerticalAlign, textStyle: { fontSize, color: sColor }
    })
    chart.setOption({
      title: [
        title(total > 0 ? sub : '', '42%', 'bottom', 12), title(numText, '50%', 'middle', total > 0 ? 30 : 16),
        title(unitText, '58%', 'top', 11)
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
        label: { show: true, color: sColor, fontSize: 11, alignTo: 'edge', edgeDistance: 8, bleedMargin: 5 },
        labelLine: {
          show: true, length: 12, length2: 0, maxSurfaceAngle: 80,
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
    const borderColor = isDark ? '#191919' : '#ffffff'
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
          const lines = params.filter(p => p.value > 0)
            .map(p => p.marker + `${p.seriesName} ${checkin.fmtMinutes(p.value)}`)
          return [params[0].axisValue].concat(lines.length ? lines : ['无记录']).join('\n')
        }
      },
      xAxis: {
        type: 'category', data: labels, axisTick: { show: false }, axisLine: { show: false },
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

  // 全部阶段用各阶段分组的并集，顺序与资源列表一致。
  _ringAxisKeys() {
    const stageId = this._selStageId
    const valByKey = {}
    ;(this._ringData || []).forEach(d => { if (d && d.key) valByKey[d.key] = d.value })
    let candidate = []
    if (stageId === ALL_STAGES_ID) {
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
    } else if (stageId) candidate = resources.getStageGroupKeys(stageId).slice()
    Object.keys(valByKey).forEach(k => {
      if (candidate.indexOf(k) < 0) candidate.push(k)
    })
    const keys = candidate.filter(k => (valByKey[k] || 0) > 0)
    ;['main_picture_books', 'main_graded_readers', 'main_animations'].forEach(k => {
      if (keys.length >= 3) return
      if (keys.indexOf(k) < 0) keys.push(k)
    })
    return keys
  },

  _ringValues() {
    const valByKey = {}
    ;(this._ringData || []).forEach(d => { valByKey[d.key] = d.value })
    return this._ringAxisKeys().map(k => valByKey[k] || 0)
  },
  _renderRing() {
    if (!this._ringChart || !this._ringData) return
    const axisKeys = this._ringAxisKeys()
    if (axisKeys.length < 3) return
    const vals = this._ringValues(), isDark = theme.isDarkNow()
    const subTextColor = isDark ? 'rgba(255,255,255,0.5)' : '#737373'
    const splitColor = isDark ? 'rgba(255,255,255,0.10)' : 'rgba(0,0,0,0.06)'
    const hasAny = vals.some(v => v > 0)
    const maxVal = Math.max.apply(null, vals) || 1
    const option = {
      title: {
        text: hasAny ? '' : '暂无记录', left: 'center', top: '52%', textVerticalAlign: 'middle',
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
          areaStyle: {
            color: {
              type: 'linear', x: 0, y: 0, x2: 0, y2: 1,
              colorStops: [{ offset: 0, color: 'rgba(245,167,66,.26)' }, { offset: 1, color: 'rgba(245,167,66,.05)' }]
            }
          },
          lineStyle: { color: 'rgba(245,167,66,.85)', width: 2 },
          itemStyle: { color: 'rgba(245,167,66,.9)' }
        }]
      }]
    }
    const axisChanged = this._ringAxisCount !== axisKeys.length
    this._ringAxisCount = axisKeys.length
    this._ringChart.setOption(option, axisChanged)
  },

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
      const touch = e.touches[0], handler = chart.getZr().handler
      handler.dispatch('mousedown', { zrX: touch.x, zrY: touch.y, preventDefault: () => {}, stopImmediatePropagation: () => {}, stopPropagation: () => {} })
      handler.dispatch('mousemove', { zrX: touch.x, zrY: touch.y, preventDefault: () => {}, stopImmediatePropagation: () => {}, stopPropagation: () => {} })
      handler.processGesture(this._wrapTouch(e), 'start')
    }
  },
  onChartTouchMove(e) {
    const chart = this._chartByTouch(e)
    if (chart && e.touches.length > 0) {
      const touch = e.touches[0], handler = chart.getZr().handler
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
}))
