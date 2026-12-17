// 记录和统计默认选当前阶段，未设置时优先选本路线有记录的阶段。全部阶段只在统计页提供。
const checkin = require('./checkin')
const ALL_STAGES_ID = '__all_stages__'
function stageFilter(includeAll = false) {
  function select(page, index, extra) {
    const options = extra ? extra.stageOptions : page.data.stageOptions
    const selected = options[index]
    page._selStageId = selected ? selected.stage_id : ''
    const patch = { ...extra, stageIndex: index, stageName: selected ? selected.stage_name : '' }
    if (includeAll) patch.isAllStages = page._selStageId === ALL_STAGES_ID
    page.setData(patch)
  }
  return {
    _initStageOptions() {
      this._loadedRouteId = checkin.getCurrentRouteId()
      const stageOptions = checkin.getCurrentRoute().stages.map(({ stage_id, stage_name }) => ({ stage_id, stage_name }))
      this._routeStageIds = stageOptions.map(s => s.stage_id)
      if (includeAll) stageOptions.unshift({ stage_id: ALL_STAGES_ID, stage_name: '全部阶段' })
      const current = checkin.getCurrentStage()
      let index = current ? stageOptions.findIndex(s => s.stage_id === current.id) : -1
      if (index < 0) {
        const used = new Set()
        checkin.forEachRecord(checkin.getAll(), r => used.add(r.stageId))
        index = stageOptions.findIndex(s => used.has(s.stage_id))
      }
      if (index < 0) index = includeAll && stageOptions.length > 1 ? 1 : 0
      select(this, index, { stageOptions, stageNames: stageOptions.map(s => s.stage_name) })
    },
    onStageChange(e) {
      const index = Number(e.detail.value), option = this.data.stageOptions[index]
      if (!option || option.stage_id === this._selStageId) return
      select(this, index)
      this._refresh()
    }
  }
}

module.exports = { stageFilter, ALL_STAGES_ID }
