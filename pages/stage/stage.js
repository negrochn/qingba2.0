const { validateDuration } = require('../../utils/recordForm')
const { themedPage, toast } = require('../../utils/page')
const swipeRows = require('../../utils/swipe')
const { getRequiredHours, listeningFactor, listeningTip, isUpstreamStage } = require('../../utils/data.js')
const resources = require('../../utils/resources.js')
const checkin = require('../../utils/checkin.js')
const theme = require('../../utils/theme.js')
const share = require('../../utils/share.js')
function initialGroups() {
  const expanded = {}
  for (const key of resources.GROUP_ORDER) expanded[key] = true
  return expanded
}
function parsePhaseNumber(text) {
  if (!text) return 0
  const m = String(text).match(/phase\s*(\d+)/i)
  return m ? +m[1] : 0
}

// 晋级沿主链前进，调整支线需要手动切入。
function findNextStage(stages, curId) {
  const cands = (stages || []).filter(s => (s.prev_stage_ids || []).indexOf(curId) >= 0)
  return cands.find(s => !s.optional) || null
}
function withKpSegs(stage) {
  if (!stage || !Array.isArray(stage.key_points)) return stage
  return Object.assign({}, stage, {
    key_points: stage.key_points.map(kp => ({
      text: kp.text,
      segs: (kp.segments && kp.segments.length) ? kp.segments : [{ t: kp.text, hi: !!kp.highlighted }]
    }))
  })
}
const SWIPE_W = 300, KP_FOLD_LIMIT = 3, KP_PREVIEW = 2

Page(themedPage({
  data: {
    stage: null, stageIndex: -1, stageLocked: false, stageStatus: 'locked',
    resourceGroups: [], expandedGroups: initialGroups(),
    resTotals: {}, resEffective: {}, resAccText: {}, readCounts: {},
    showCheckin: false, currentGroup: null, currentResource: '', currentResourceId: '',
    durationInput: '', remarkInput: '', listeningFactor: 1, listeningTip: '',
    keyPointsTotal: 0, keyPointsFoldable: false, keyPointsExpanded: true, keyPointsPreview: KP_PREVIEW,
    canPromote: false, promoteEnabled: false, requiredHours: 0, investedHoursText: '0',
    timeMet: false, progressPercent: 0, promoteFillStyle: '', remainHoursText: '',
    showPromoteModal: false, promoteTargetPhase: 0, promoteTargetPhaseText: '', promoteTargetPhaseStr: '',
    youquTestInput: '', isDark: false
  },
  _syncDark() { this.setData({ isDark: theme.isDarkNow() }) },
  onShareAppMessage() {
    const stage = this.data.stage
    return share.appMessage('stage', stage ? { title: `${stage.stage_name} · 陪孩子练英语听力` } : null)
  },
  onLoad(options) {
    this._syncDark()
    const index = Number(options.index)
    const routeStages = checkin.getCurrentRoute().stages || []
    if (isNaN(index) || index < 0 || index >= routeStages.length) {
      toast('阶段不存在')
      setTimeout(() => { wx.navigateBack() }, 800)
      return
    }
    const stage = routeStages[index]
    if (!stage) {
      toast('阶段不存在')
      setTimeout(() => { wx.navigateBack() }, 800)
      return
    }
    const { stageStatus, stageLocked } = this._calcStageStatus(index)
    const groups = resources.getStageGroups(stage.stage_id)
    groups.forEach((g, gi) => {
      g.items.forEach((res, ri) => {
        res._path = `resourceGroups[${gi}].items[${ri}]`
        res._dx = 0
        res._anim = false
      })
    })
    let subtitle = stage.stage_name
    const metaTail = []
    if (stage.time_investment) metaTail.push(stage.time_investment)
    if (stage.target_phase) metaTail.push(stage.target_phase)
    if (stage.vocabulary_target) subtitle += '：积累' + stage.vocabulary_target
    if (metaTail.length) subtitle += '（' + metaTail.join(' | ') + '）'
    wx.setNavigationBarTitle({ title: stage.stage_name })
    const kpCount = Array.isArray(stage.key_points) ? stage.key_points.length : 0
    const keyPointsFoldable = kpCount > KP_FOLD_LIMIT
    this.setData({
      stage: withKpSegs(stage), subtitle, stageIndex: index, stageLocked, stageStatus, resourceGroups: groups,
      keyPointsTotal: kpCount, keyPointsFoldable, keyPointsExpanded: !keyPointsFoldable,
      keyPointsPreview: KP_PREVIEW
    })
    this._refreshResTotals()
    this._refreshReadCounts()
    this._refreshPromoteInfo()
  },

  onShow() {
    this._syncDark()
    if (this.data.stage) {
      const { stageStatus, stageLocked } = this._calcStageStatus(this.data.stageIndex)
      this.setData({ stageLocked, stageStatus })
      this._closeSwipe()
      this._refreshResTotals()
      this._refreshReadCounts()
      this._refreshPromoteInfo()
    }
  },
  _calcStageStatus(idx) {
    const routeStages = checkin.getCurrentRoute().stages || []
    const currentStage = checkin.getCurrentStage()
    let currentIndex = -1
    routeStages.forEach((s, i) => {
      if (currentStage && s.stage_id === currentStage.id) currentIndex = i
    })
    if (currentIndex < 0) return { stageStatus: 'locked', stageLocked: true }
    if (idx === currentIndex) return { stageStatus: 'current', stageLocked: false }
    const stage = routeStages[idx]
    if (stage && (checkin.isStageDone(stage.stage_id) ||
        isUpstreamStage(routeStages, currentStage.id, stage.stage_id))) {
      return { stageStatus: 'completed', stageLocked: true }
    }
    if (stage && stage.optional) return { stageStatus: 'optional', stageLocked: false }
    return { stageStatus: 'locked', stageLocked: true }
  },

  _refreshPromoteInfo() {
    const stage = this.data.stage
    if (!stage) return
    const isCurrent = this.data.stageStatus === 'current' || this.data.stageStatus === 'optional'
    const isLastStage = !findNextStage(checkin.getCurrentRoute().stages, stage.stage_id)
    const alreadyDone = checkin.isStageDone(stage.stage_id)
    const required = getRequiredHours(stage, checkin.getTargetOption(stage.stage_id))
    let minutes = 0
    if (required.type === 'accumulated') {
      minutes = checkin.getAccumulatedMinutes(stage.stage_id)
    } else {
      minutes = checkin.getStageMinutes(stage.stage_id)
    }
    const hours = minutes / 60
    const timeMet = required.hours > 0 ? hours >= required.hours : true
    const progressPercent = required.hours > 0 ? Math.min(100, Math.floor(hours / required.hours * 100)) : 0
    const targetPhaseNum = parsePhaseNumber(stage.target_phase)
    const remainHours = required.hours > 0 ? Math.max(0, required.hours - hours) : 0
    const remainText = `${(+remainHours).toFixed(1)}`.replace(/\.0$/, '')
    const fillStyle = `background-image:linear-gradient(to right, var(--brand) 0, var(--brand) ${progressPercent}%, transparent ${progressPercent}%, transparent 100%);`
    const promoteLabel = isLastStage ? '完成阶段' : '晋级下一阶段'
    this.setData({
      canPromote: isCurrent && !alreadyDone, promoteEnabled: isCurrent && timeMet && !alreadyDone,
      requiredHours: required.hours, investedHoursText: `${(+hours).toFixed(1)}`.replace(/\.0$/, ''), timeMet,
      progressPercent, promoteFillStyle: fillStyle, promoteLabel, remainHoursText: remainText,
      promoteTargetPhase: targetPhaseNum,
      promoteTargetPhaseText: targetPhaseNum ? `phase${targetPhaseNum}` : '',
      promoteTargetPhaseStr: targetPhaseNum ? String(targetPhaseNum) : ''
    })
  },

  onPromoteTap() {
    const stage = this.data.stage
    if (!stage) return
    if (!this.data.promoteEnabled) {
      const remain = this.data.remainHoursText
      toast(remain > 0 ? `还需 ${remain}h 达成目标` : '暂不可完成')
      return
    }
    const youquEnabled = checkin.isYouquPlanEnabled()
    if (youquEnabled && this.data.promoteTargetPhase > 0) {
      this.setData({ showPromoteModal: true, youquTestInput: '' })
    } else {
      const isLast = !findNextStage(checkin.getCurrentRoute().stages, stage.stage_id)
      wx.showModal({
        title: isLast ? '确认完成阶段' : '确认晋级',
        content: isLast ? `${stage.stage_name} 时间投入已达标，确认标记为已完成？` : `${stage.stage_name} 时间投入已达标，确认晋级到下一阶段？`,
        confirmText: isLast ? '完成' : '晋级',
        cancelText: '取消',
        confirmColor: '#07C160',
        success: (res) => {
          if (res.confirm) this.doPromote()
        }
      })
    }
  },
  closePromoteModal() { this.setData({ showPromoteModal: false, youquTestInput: '' }) },
  onYouquTestInput(e) { this.setData({ youquTestInput: e.detail.value }) },
  quickYouquPhase(e) {
    const { val } = e.currentTarget.dataset
    this.setData({ youquTestInput: String(val) })
  },

  submitPromote() {
    const stage = this.data.stage
    if (!stage) return
    const raw = String(this.data.youquTestInput || '').trim()
    if (!raw) return toast('请输入测试结果')
    const testPhase = parsePhaseNumber(raw) || Number(raw)
    if (!isFinite(testPhase) || testPhase <= 0 || !Number.isInteger(testPhase)) return toast('请输入有效 phase 整数')
    if (testPhase < this.data.promoteTargetPhase) {
      wx.showModal({
        title: '测试结果未达标',
        content: `${stage.stage_name} 晋级要求稳定达到 ${this.data.promoteTargetPhaseText}，当前测试结果 phase${testPhase} 未达标，建议继续积累后再晋级。`,
        showCancel: false,
        confirmText: '知道了',
        confirmColor: '#07C160'
      })
      return
    }
    this.closePromoteModal()
    this.doPromote()
  },
  doPromote() {
    const stage = this.data.stage
    const routeStages = checkin.getCurrentRoute().stages || []
    if (!findNextStage(routeStages, stage.stage_id)) {
      checkin.markStageDone(stage.stage_id)
      toast(`已达成：${stage.stage_name}`, 'success')
      this._backToRoute()
      return
    }
    const nextStage = findNextStage(routeStages, stage.stage_id)
    if (!nextStage) {
      checkin.markStageDone(stage.stage_id)
      toast(`已达成：${stage.stage_name}`, 'success')
      this._backToRoute()
      return
    }
    this._applyPromote(nextStage)
  },

  _applyPromote(nextStage) {
    const stageData = {
      id: nextStage.stage_id, name: nextStage.stage_name, targetPhase: nextStage.target_phase,
      vocabularyTarget: nextStage.vocabulary_target, timeInvestment: nextStage.time_investment
    }
    checkin.setCurrentStage(stageData)
    toast(`已晋级：${nextStage.stage_name}`, 'success')
    this._backToRoute()
  },
  _backToRoute() {
    const app = getApp()
    if (app && app.globalData) app.globalData.scrollToCurrentStage = true
    setTimeout(() => { wx.navigateBack({ fail() { wx.switchTab({ url: '/pages/route/route' }) } }) }, 700)
  },

  // 打卡视图展示真实投入，进度按折算时长计算。
  _refreshResTotals() {
    const stage = this.data.stage
    if (!stage) return
    const totals = {}, effective = {}, accText = {}
    this._resAccMin = {}
    const { minutes, rawMinutes, accumulated: accMin } = checkin.resourceTotals(stage.stage_id)
    this.data.resourceGroups.forEach(g => {
      if (!g.clickable) return
      g.items.forEach(res => {
        const minKey = `${g.key}|${res.name}`, raw = rawMinutes[minKey] || 0
        if (raw > 0) {
          totals[minKey] = raw
          effective[minKey] = minutes[minKey] || 0
        }
        const acc = accMin[minKey] || 0
        if (acc > 0) {
          this._resAccMin[minKey] = acc
          accText[minKey] = checkin.fmtMinutes(acc)
        }
      })
    })
    this.setData({ resTotals: totals, resEffective: effective, resAccText: accText })
  },
  _refreshReadCounts() {
    const stage = this.data.stage
    if (!stage) return
    const counts = checkin.getReadCountByStage(stage.stage_id)
    this.setData({ readCounts: counts })
  },

  onResourceTap(e) {
    if (this._moved) {
      this._moved = false
      return
    }
    const { groupKey, groupLabel, resourceId, resourceName } = e.currentTarget.dataset
    if (this.data.stageStatus === 'locked') return toast('当前阶段未解锁，不可打卡')
    if (this.data.stageStatus === 'completed') return toast('本阶段已完成，仅可查看')
    const stage = this.data.stage
    const defaultRemark = checkin.getDefaultRemark(stage.stage_id, groupKey, resourceId)
    const factor = listeningFactor(stage.stage_id, groupKey)
    this._closeSwipe()
    this.setData({
      showCheckin: true, currentGroup: { key: groupKey, label: groupLabel }, currentResource: resourceName,
      currentResourceId: resourceId, durationInput: '20', remarkInput: defaultRemark, listeningFactor: factor,
      listeningTip: listeningTip(stage.stage_id, groupKey, 20)
    })
  },
  onToggleGroup(e) {
    const { groupKey } = e.currentTarget.dataset
    const expandedGroups = { ...this.data.expandedGroups }
    expandedGroups[groupKey] = !expandedGroups[groupKey]
    this.setData({ expandedGroups })
    this._closeSwipe()
  },
  onToggleKeyPoints() { this.setData({ keyPointsExpanded: !this.data.keyPointsExpanded }) },
  ...swipeRows((data, visit) => {
    data.resourceGroups.forEach(g => g.items.forEach(row => visit(row, row._path, SWIPE_W)))
  }, { stage: true }),

  onFinishRead(e) {
    const { groupKey, resourceId } = e.currentTarget.dataset
    const stage = this.data.stage
    if (!stage || !groupKey || !resourceId) return
    this._moved = false
    const count = checkin.incrementReadCount(stage.stage_id, groupKey, resourceId)
    this._applyReadCount(groupKey, resourceId, count)
    this._closeSwipe()
    this._tapFeedback()
  },
  onUndoFinishRead(e) {
    const { groupKey, resourceId } = e.currentTarget.dataset
    const stage = this.data.stage
    if (!stage || !groupKey || !resourceId) return
    this._moved = false
    const cur = this.data.readCounts[`${groupKey}|${resourceId}`] || 0
    if (cur <= 0) return toast('还没有读完记录')
    const count = checkin.decrementReadCount(stage.stage_id, groupKey, resourceId)
    this._applyReadCount(groupKey, resourceId, count)
    this._closeSwipe()
    this._tapFeedback()
  },
  _tapFeedback() {
    try { wx.vibrateShort({ type: 'light', fail: () => {} }) } catch (err) {}
  },
  _applyReadCount(groupKey, resourceId, count) { this.setData({[`readCounts.${groupKey}|${resourceId}`]: count }) },
  closeCheckin() { this.setData({ showCheckin: false }) },
  onDurationInput(e) {
    const v = e.detail.value
    this.setData({ durationInput: v })
    this._refreshListeningTip(v)
  },

  quickDuration(e) {
    const { val } = e.currentTarget.dataset
    this.setData({ durationInput: String(val) })
    this._refreshListeningTip(val)
  },
  _refreshListeningTip(minutes) {
    if (this.data.listeningFactor === 1) return
    const stage = this.data.stage, g = this.data.currentGroup
    if (!stage || !g) return
    this.setData({ listeningTip: listeningTip(stage.stage_id, g.key, minutes) })
  },
  onRemarkInput(e) { this.setData({ remarkInput: e.detail.value }) },
  submitCheckin() {
    if (this._submitting) return
    const { currentGroup, currentResource, currentResourceId, durationInput, remarkInput, stage } = this.data
    if (!currentGroup || !currentResource) return
    const { ok, minutes, msg } = validateDuration(durationInput, '时长过大,请确认')
    if (!ok) return toast(msg)
    this._submitting = true
    const remarkText = String(remarkInput || '').trim()
    const record = checkin.addCheckin({
      stageId: stage.stage_id, stageName: stage.stage_name, groupKey: currentGroup.key,
      groupLabel: currentGroup.label, resourceId: currentResourceId, resourceName: currentResource,
      durationMinutes: minutes, remark: remarkText
    })
    if (!record) {
      this._submitting = false
      toast('保存失败,请检查存储空间')
      return
    }
    checkin.saveDefaultRemark(stage.stage_id, currentGroup.key, currentResourceId, remarkText)
    const factor = typeof this.data.listeningFactor === 'number' ? this.data.listeningFactor : 1
    const effMinutes = Math.round(minutes * factor), resKey = `${currentGroup.key}|${currentResource}`
    const newTotal = (Number(this.data.resTotals[resKey]) || 0) + minutes
    const newEffective = (Number(this.data.resEffective[resKey]) || 0) + effMinutes
    if (!this._resAccMin) this._resAccMin = {}
    const newAcc = (this._resAccMin[resKey] || 0) + effMinutes
    this._resAccMin[resKey] = newAcc
    const resTotals = { ...this.data.resTotals, [resKey]: newTotal }
    const resEffective = { ...this.data.resEffective, [resKey]: newEffective }
    const resAccText = { ...this.data.resAccText, [resKey]: checkin.fmtMinutes(newAcc) }
    this.setData({ showCheckin: false, resTotals, resEffective, resAccText })
    this._submitting = false
    this._refreshPromoteInfo()
    toast(`已打卡 ${checkin.fmtMinutes(minutes)}`, 'success')
  }
}))
