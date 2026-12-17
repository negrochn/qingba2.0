const { themedPage } = require('../../utils/page')
const checkin = require('../../utils/checkin.js')
const children = require('../../utils/children.js')
const { getRequiredHours, isRouteCompleted } = require('../../utils/data.js')
const share = require('../../utils/share.js')
const backup = require('../../utils/backup.js')
const cloudBackup = require('../../utils/cloudBackup.js')
const DAY_LABELS = ['Mon', 'Tue', 'Wed', 'Thu', 'Fri', 'Sat', 'Sun']
const GRAD_TEXTS = {
  bigloop: { title: '大循环路线圆满收官', subtitle: '从慢半拍的孩子，变成并肩的同伴' },
  regular: { title: '常规路线圆满完成', subtitle: '从听故事的人，变成读故事的人' }
}
const MONTH_EN = ['January', 'February', 'March', 'April', 'May', 'June',
  'July', 'August', 'September', 'October', 'November', 'December']
function greetByHour(h) {
  if (h < 6) return 'Early morning'
  if (h < 11) return 'Good morning'
  if (h < 13) return 'Good noon'
  if (h < 18) return 'Good afternoon'
  if (h < 22) return 'Good evening'
  return 'Good night'
}
function fmtHours(minutes) {
  const v = Number(minutes) / 60
  if (!v) return '0'
  return v % 1 === 0 ? String(v) : v.toFixed(1)
}
function splitDuration(minutes) {
  const m = Math.max(0, Math.round(Number(minutes) || 0))
  return { h: Math.floor(m / 60), m: m % 60 }
}

function fmtHoursFixed(minutes) { return (Math.max(0, Number(minutes) || 0) / 60).toFixed(1) }

Page(themedPage({
  data: {
    dateText: '', greetText: '', todayCount: 0, weekTime: { h: 0, m: 0 }, weekDeltaText: '—',
    weekDeltaValue: '', weekDeltaState: '', weekBars: [], activeBar: -1, barScaleText: '1小时',
    todayTime: { h: 0, m: 0 }, totalHoursText: '0.0', stagePercent: 0, stageDays: 0, hasStage: false,
    sheetVisible: false, sheetMode: 'minutes', sheetTime: { h: 0, m: 0 }, sheetTitle: '', sheetSummaryMain: '',
    sheetItems: [], journeyText: '', graduated: false, gradTitle: '', gradSubtitle: '', companionDays: 0,
    allHours: '0', allDays: 0, isMultiChild: false, activeChildInitial: '', activeChildColor: 'green',
    activeChildName: '', childSheetVisible: false, ringPct: 0, guideVisible: false, backupTipVisible: false
  },
  onShow() {
    this._refreshChild()
    this._refresh()
    this._playRing()
    this._refreshBackupState()
  },
  onHide() {
    if (this.data.childSheetVisible || this.data.sheetVisible || this.data.guideVisible) {
      this.setData({ childSheetVisible: false, sheetVisible: false, guideVisible: false })
    }
    if (this._barTipTimer) { clearTimeout(this._barTipTimer); this._barTipTimer = null }
    if (this._ringTimer) { clearTimeout(this._ringTimer); this._ringTimer = null }
    this._barTouching = false
    if (this.data.activeBar !== -1) this.setData({ activeBar: -1 })
  },
  _refreshBackupState() {
    try {
      if (backup.shouldShowGuide()) {
        backup.markGuideShown()
        this.setData({ guideVisible: true, backupTipVisible: false })
        return
      }
      const tipVisible = backup.shouldShowHomeTip()
      this.setData({ backupTipVisible: tipVisible })
      if (tipVisible && backup.getLastBackupTime() === 0 && !this._cloudStateRefreshed) {
        this._cloudStateRefreshed = true
        cloudBackup.refreshCloudState(() => { this.setData({ backupTipVisible: backup.shouldShowHomeTip() }) })
      }
    } catch (e) {}
  },

  goDataBackup() {
    this.setData({ backupTipVisible: false, guideVisible: false })
    wx.navigateTo({ url: '/pages/dataBackup/dataBackup' })
  },
  dismissBackupTip() {
    backup.dismissReminder()
    this.setData({ backupTipVisible: false })
  },
  closeGuide() { this.setData({ guideVisible: false }) },
  _refreshChild() {
    const active = children.getActiveChild() || {}
    this.setData({
      isMultiChild: children.isMultiChild(),
      activeChildInitial: String(active.name || '').trim().charAt(0) || '·',
      activeChildColor: active.color || 'green', activeChildName: String(active.name || '').trim() || '宝宝'
    })
  },
  _playRing() {
    const play = this.data.hasStage && !this.data.stageNoTarget && !this.data.graduated
    const pct = play ? this.data.stagePercent : 0
    this.setData({ ringPct: 0 })
    if (!pct) return
    if (this._ringTimer) clearTimeout(this._ringTimer)
    this._ringTimer = setTimeout(() => {
      this._ringTimer = null
      this.setData({ ringPct: pct })
    }, 50)
  },

  goStage() {
    const cur = checkin.getCurrentStage()
    const stages = checkin.getCurrentRoute().stages || []
    const index = cur ? stages.findIndex(s => s.stage_id === cur.id) : -1
    if (index < 0) return
    wx.navigateTo({ url: `/pages/stage/stage?index=${index}` })
  },
  onShareAppMessage() {
    const hours = Number(this.data.totalHours) || 0
    return share.appMessage('home', { title: hours > 0 ? `陪孩子练英语听力，已累计 ${this.data.totalHours} 小时` : '' })
  },

  // 周环比只比较两周中已经过的同一段日期。毕业卡使用整条路线的记录。
  _refresh() {
    const now = new Date(), h = now.getHours()
    const wd = now.getDay()
    const dateText = `${MONTH_EN[now.getMonth()]} ${now.getDate()}, ${now.getFullYear()}`
    const cur = checkin.getCurrentStage()
    const stageId = cur ? cur.id : ''
    const route = checkin.getCurrentRoute()
    const daysSinceMonday = wd === 0 ? 6 : wd - 1
    const monday = new Date(now.getFullYear(), now.getMonth(), now.getDate() - daysSinceMonday)
    const todayStr = checkin.todayStr(now), weekStartStr = checkin.todayStr(monday)
    const lastMonday = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7)
    const lastWeekStartStr = checkin.todayStr(lastMonday)
    const lastSameDayStr = checkin.todayStr(new Date(now.getFullYear(), now.getMonth(), now.getDate() - 7))
    const all = checkin.getAll(), weekDayMinutes = {}
    const lastWeekDayMinutes = {}
    let thisWeek = 0, lastWeek = 0, todayMinutes = 0
    let todayCount = 0, totalMinutes = 0
    const daysSet = new Set()
    for (const day in all) {
      const list = all[day] || []
      for (const r of list) {
        if (r.stageId !== stageId) continue
        const min = checkin.effectiveMinutes(r)
        totalMinutes += min
        daysSet.add(day)
        if (day === todayStr) {
          todayMinutes += min
          todayCount += 1
        }
        if (day >= weekStartStr && day <= todayStr) {
          weekDayMinutes[day] = (weekDayMinutes[day] || 0) + min
          thisWeek += min
        } else if (day >= lastWeekStartStr && day < weekStartStr) {
          lastWeekDayMinutes[day] = (lastWeekDayMinutes[day] || 0) + min
          if (day <= lastSameDayStr) lastWeek += min
        }
      }
    }
    let maxVal = 0
    const bars = []
    for (let i = 0; i < 7; i++) {
      const d = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() + i)
      const ds = checkin.todayStr(d)
      const ld = new Date(monday.getFullYear(), monday.getMonth(), monday.getDate() - 7 + i)
      const lastDs = checkin.todayStr(ld), val = weekDayMinutes[ds] || 0
      const lastVal = lastWeekDayMinutes[lastDs] || 0
      if (val > maxVal) maxVal = val
      if (lastVal > maxVal) maxVal = lastVal
      bars.push({ day: ds, label: DAY_LABELS[i], isToday: ds === todayStr, lastDay: lastDs })
    }
    const scaleMinutes = Math.max(60, Math.ceil(maxVal / 30) * 30)
    const scaleH = Math.floor(scaleMinutes / 60), scaleM = scaleMinutes % 60
    const barScaleText = scaleM ? `${scaleH}小时${scaleM}分` : `${scaleH}小时`
    const weekBars = bars.map(b => {
      const val = weekDayMinutes[b.day] || 0
      const percent = val > 0 ? Math.max(2, Math.round(val / scaleMinutes * 100)) : 0
      const lastVal = lastWeekDayMinutes[b.lastDay] || 0
      const lastPercent = lastVal > 0 ? Math.max(2, Math.round(lastVal / scaleMinutes * 100)) : 0
      const fmt = m => {
        const h = Math.floor(m / 60), mm = m % 60
        return h ? (mm ? `${h}小时${mm}分钟` : `${h}小时`) : `${mm}分钟`
      }
      const isFuture = !b.isToday && b.day > todayStr
      const tipRows = []
      if (!isFuture) tipRows.push({ label: b.isToday ? 'Today' : b.label, val: fmt(val), rowCls: '' })
      tipRows.push({ label: `Last ${b.label}`, val: fmt(lastVal), rowCls: 'home-bar-tip-row--sub' })
      const tipBase = Math.round(Math.max(percent, lastPercent) * 1.92 + 68)
      return {
        day: b.day, label: b.label, isToday: b.isToday, percent, lastPercent, tipRows,
        tipBottom: `${tipBase}rpx`, tipArrowBottom: `${tipBase - 8}rpx`
      }
    })
    let weekDeltaText = '—', weekDeltaValue = '', weekDeltaState = ''
    if (thisWeek > 0 && lastWeek > 0) {
      const pct = Math.round((thisWeek - lastWeek) / lastWeek * 100)
      weekDeltaValue = pct >= 0 ? `+${pct}%` : `${pct}%`
      weekDeltaState = pct > 0 ? 'up' : (pct < 0 ? 'down' : '')
    } else if (thisWeek > 0) {
      weekDeltaValue = '+100%'
      weekDeltaState = 'up'
    }
    const greet = greetByHour(h)
    const childName = this.data.activeChildName || '宝宝'
    let greetText = `${greet}, ${childName}`
    const graduated = cur ? isRouteCompleted(route.stages, cur, checkin.getCompletedStages()) : false
    let companionDays = 0, allHoursText = '0', allDaysCount = 0
    if (graduated) {
      let allMinutes = 0
      const allDaysSet = new Set()
      let allFirstDay = ''
      for (const day in all) {
        const list = all[day] || []
        for (const r of list) {
          if (!r || !r.stageId) continue
          allMinutes += checkin.effectiveMinutes(r)
          allDaysSet.add(day)
          if (!allFirstDay || day < allFirstDay) allFirstDay = day
        }
      }
      allHoursText = fmtHours(allMinutes)
      allDaysCount = allDaysSet.size
      if (allFirstDay) {
        companionDays = Math.max(1, Math.round(
          (checkin.dayToTimestamp(todayStr) - checkin.dayToTimestamp(allFirstDay)) / 86400000
        ) + 1)
      }
      greetText = `Congratulations, ${childName}`
    }
    const gradTexts = GRAD_TEXTS[route.id] || GRAD_TEXTS.regular
    let stagePercent = 0, stageNoTarget = false
    if (cur) {
      const stageFull = route.stages.find(s => s.stage_id === cur.id)
      if (stageFull) {
        const required = getRequiredHours(stageFull, checkin.getTargetOption(cur.id))
        const minutes = required.type === 'accumulated' ? checkin.getAccumulatedMinutes(cur.id) : totalMinutes
        stageNoTarget = !(required.hours > 0)
        stagePercent = stageNoTarget ? 0 : Math.min(100, Math.floor((minutes / 60) / required.hours * 100))
      }
    }
    this.setData({
      dateText, greetText, weekTime: splitDuration(thisWeek), weekDeltaText, weekDeltaValue, weekDeltaState,
      weekBars, activeBar: -1, barScaleText, todayTime: splitDuration(todayMinutes), todayCount,
      totalHoursText: fmtHoursFixed(totalMinutes), stagePercent, stageNoTarget, stageDays: daysSet.size,
      hasStage: !!cur, journeyText: route.journeyText || '', routeName: route.name || '', graduated,
      gradTitle: gradTexts.title, gradSubtitle: gradTexts.subtitle, companionDays, allHours: allHoursText,
      allDays: allDaysCount
    })
  },
  goStagePicker() { wx.navigateTo({ url: '/pages/stagePicker/stagePicker' }) },
  goRoutePicker() { wx.navigateTo({ url: '/pages/routePicker/routePicker' }) },

  openTodaySheet(e) {
    const mode = e.currentTarget.dataset.mode === 'count' ? 'count' : 'minutes'
    this._buildSheet(mode)
    this.setData({ sheetVisible: true })
  },
  closeSheet() { this.setData({ sheetVisible: false }) },
  onBarTap(e) { this._showBarTip(Number(e.currentTarget.dataset.idx)) },
  onBarsTouchStart(e) {
    const t = e.touches && e.touches[0]
    this._barTouching = !!t
    if (!t) return
    this._lastTouchX = t.clientX
    this._measureBars()
    const idx = this._hitBar(t.clientX)
    if (idx >= 0) this._showBarTip(idx, true)
  },
  onBarsTouchMove(e) {
    const t = e.touches && e.touches[0]
    if (!t || !this._barTouching) return
    this._lastTouchX = t.clientX
    const idx = this._hitBar(t.clientX)
    if (idx >= 0 && idx !== this.data.activeBar) this._showBarTip(idx, true)
  },
  onBarsTouchEnd() {
    this._barTouching = false
    if (this.data.activeBar >= 0) this._armBarTipTimer()
  },
  _measureBars() {
    wx.createSelectorQuery().in(this).select('.home-hero-bars')
      .boundingClientRect(rect => {
        if (!rect || !rect.width) return
        this._barsRect = rect
        if (this._barTouching && this._lastTouchX != null) {
          const idx = this._hitBar(this._lastTouchX)
          if (idx >= 0 && idx !== this.data.activeBar) this.setData({ activeBar: idx })
        }
      }).exec()
  },

  _hitBar(clientX) {
    const r = this._barsRect
    if (!r || !r.width) return -1
    return Math.max(0, Math.min(6, Math.floor((clientX - r.left) / (r.width / 7))))
  },
  _showBarTip(idx, hold) {
    if (this._barTipTimer) { clearTimeout(this._barTipTimer); this._barTipTimer = null }
    this.setData({ activeBar: idx })
    if (!hold && idx >= 0) this._armBarTipTimer()
  },
  _armBarTipTimer() {
    if (this._barTipTimer) { clearTimeout(this._barTipTimer); this._barTipTimer = null }
    this._barTipTimer = setTimeout(() => {
      this._barTipTimer = null
      this.setData({ activeBar: -1 })
    }, 4000)
  },
  openChildSheet() { this.setData({ childSheetVisible: true }) },
  closeChildSheet() { this.setData({ childSheetVisible: false }) },
  onChildChanged() {
    this._refreshChild()
    this._refresh()
    this._playRing()
  },

  // 次数榜包括零折算打卡，时长榜只计有效投入。
  _buildSheet(mode) {
    const now = new Date(), todayStr = checkin.todayStr(now)
    const cur = checkin.getCurrentStage()
    const stageId = cur ? cur.id : ''
    const list = (checkin.getAll()[todayStr] || []).filter(r => r && r.stageId === stageId)
    const map = {}, order = []
    let totalMinutes = 0, totalCount = 0
    for (const r of list) {
      const groupKey = r.groupKey || ''
      const key = r.resourceId ? `${groupKey}|${r.resourceId}` : `${groupKey}|${r.resourceName}`
      let it = map[key]
      if (!it) {
        it = { key, name: r.resourceName || '未命名资源', minutes: 0, count: 0 }
        map[key] = it
        order.push(it)
      }
      const min = checkin.effectiveMinutes(r)
      it.minutes += min
      it.count += 1
      totalMinutes += min
      totalCount += 1
    }
    const byCount = mode === 'count'
    order.sort((a, b) => byCount
      ? (b.count - a.count || b.minutes - a.minutes)
      : (b.minutes - a.minutes || b.count - a.count))
    const rows = byCount ? order : order.filter(it => it.minutes > 0)
    const base = byCount ? totalCount : totalMinutes
    const items = rows.map(it => {
      const val = byCount ? it.count : it.minutes
      return {
        key: it.key, name: it.name, char: (it.name || '').trim().charAt(0) || '·',
        percent: base > 0 ? Math.round(val / base * 100) : 0,
        valueText: byCount ? `${it.count}次` : checkin.fmtMinutesCN(it.minutes)
      }
    })
    this.setData({
      sheetMode: mode, sheetTitle: byCount ? '今日打卡' : '今日时长', sheetSummaryMain: byCount ? `${totalCount}` : '',
      sheetTime: byCount ? { h: 0, m: 0 } : splitDuration(totalMinutes), sheetItems: items
    })
  }
}))
