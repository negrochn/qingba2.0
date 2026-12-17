const { themedPage } = require('../../utils/page')
const { upstreamStageIds } = require('../../utils/data')
const checkin = require('../../utils/checkin.js')

Page(themedPage({
  data: { items: [], selectedId: '' },
  onLoad() {
    const saved = checkin.getCurrentStage()
    this.setData({
      items: (checkin.getCurrentRoute().stages || []).map(s => ({
        key: s.stage_id, label: s.stage_name, meta: s.optional ? '可选支线' : ''
      })),
      selectedId: saved ? saved.id : ''
    })
  },
  onPick(e) {
    const key = e.detail.key
    const stages = checkin.getCurrentRoute().stages || []
    const stage = stages.find(s => s.stage_id === key)
    if (!stage) return
    const stageData = {
      id: stage.stage_id, name: stage.stage_name, targetPhase: stage.target_phase,
      vocabularyTarget: stage.vocabulary_target, timeInvestment: stage.time_investment
    }
    checkin.setCurrentStage(stageData)
    // 回到已完成的阶段时，重置为这条晋级链。向前跳级则保留原先完成的支线。
    const chain = upstreamStageIds(stages, key)
    const old = checkin.getCompletedStages()
    checkin.setCompletedStages(old.includes(key) ? chain : [...new Set([...old, ...chain])])

    this.setData({ selectedId: key })
    wx.navigateBack()
  }
}))
