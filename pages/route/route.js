const { themedPage, toast } = require('../../utils/page')
const { getRequiredHours, upstreamStageIds } = require('../../utils/data.js')
const checkin = require('../../utils/checkin.js')
const children = require('../../utils/children.js')
const share = require('../../utils/share.js')

Page(themedPage({
  data: {
    stages: [], stageCount: 0, currentStageId: '', currentStageIndex: -1, currentCard: null,
    isMultiChild: false, activeChildName: '', activeChildSummaryText: '', childSheetVisible: false
  },
  onLoad() { this.loadCurrentStage(); },
  onHide() {
    if (this.data.childSheetVisible) this.setData({ childSheetVisible: false })
  },
  onShow() {
    let needScroll = false
    try {
      const app2 = getApp()
      if (app2 && app2.globalData && app2.globalData.scrollToCurrentStage) {
        needScroll = true
        app2.globalData.scrollToCurrentStage = false
      }
    } catch (e) {}
    this.loadCurrentStage(() => {
      if (needScroll) this._scrollToStage(this.data.currentStageIndex)
    })
  },
  onShareAppMessage() { return share.appMessage('route') },
  loadCurrentStage(cb) {
    this._refreshChild()
    const route = checkin.getCurrentRoute(), current = checkin.getCurrentStage();
    const currentIndex = current ? route.stages.findIndex(s => s.stage_id === current.id) : -1
    const doneIds = new Set(checkin.getCompletedStages())
    if (current) upstreamStageIds(route.stages, current.id).forEach(id => doneIds.add(id))
    const stages = route.stages.map((s, i) => {
      let state
      if (currentIndex < 0) {
        state = 'unset'
      } else if (doneIds.has(s.stage_id)) {
        state = 'done'
      } else if (i === currentIndex) {
        state = 'current'
      } else if (s.optional) {
        state = 'optional'
      } else {
        state = 'locked'
      }
      const metaText = [s.target_phase, s.vocabulary_target, s.time_investment].filter(v => !!v).join(' · ')
      return Object.assign({}, s, { _state: state, _metaText: metaText })
    })
    let currentCard = null
    if (currentIndex >= 0) {
      const s = route.stages[currentIndex]
      const required = getRequiredHours(s, checkin.getTargetOption(s.stage_id))
      const minutes = required.type === 'accumulated'
        ? checkin.getAccumulatedMinutes(s.stage_id)
        : checkin.getStageMinutes(s.stage_id)
      const hours = minutes / 60, noTarget = !(required.hours > 0)
      const progress = noTarget ? 0 : Math.min(100, Math.floor(hours / required.hours * 100))
      currentCard = {
        name: s.stage_name, progress, noTarget, targetText: required.hours > 0 ? `${required.hours}H` : ''
      }
    }
    this.setData({
      stages, stageCount: stages.length, currentStageId: current ? current.id : '',
      currentStageIndex: currentIndex, currentCard
    }, () => {
      if (typeof cb === 'function') cb()
    })
  },

  _refreshChild() {
    const multi = children.isMultiChild(), patch = { isMultiChild: multi }
    if (multi) {
      const active = children.getActiveChild() || {}
      const s = checkin.getChildSummary(active.id)
      const hours = s.minutes / 60
      const hoursText = hours > 0 ? (hours % 1 === 0 ? String(hours) : hours.toFixed(1)) : '0'
      patch.activeChildName = active.name || ''
      patch.activeChildSummaryText = `累计 ${hoursText} 小时 · 今日 ${s.todayCount} 次`
    }
    this.setData(patch)
  },
  openChildSheet() { this.setData({ childSheetVisible: true }) },
  closeChildSheet() { this.setData({ childSheetVisible: false }) },
  onChildChanged() { this.loadCurrentStage() },
  toStage(e) {
    const index = e.currentTarget.dataset.index
    if (index === undefined || index === null) return toast('数据异常')
    wx.navigateTo({
      url: `/pages/stage/stage?index=${index}`,
      fail(err) {
        console.error('navigateTo fail:', err)
        toast('跳转失败')
      }
    })
  },
  goStagePicker() { wx.navigateTo({ url: '/pages/stagePicker/stagePicker' }) },
  _scrollToStage(index) {
    if (index === undefined || index === null || index < 0) return
    const query = wx.createSelectorQuery().in(this)
    query.select(`#stage-${index}`).boundingClientRect()
    query.selectViewport().scrollOffset()
    query.exec(res => {
      const rect = res && res[0], scroll = res && res[1]
      if (!rect || !scroll) return
      const target = scroll.scrollTop + rect.top - 120
      wx.pageScrollTo({ scrollTop: target > 0 ? target : 0, duration: 300 })
    })
  }
}))
