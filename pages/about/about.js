const { themedPage } = require('../../utils/page')
const share = require('../../utils/share.js')
const { getRoute } = require('../../utils/data.js')
const { buildStageVms } = require('../../utils/routeIntro.js')

Page(themedPage({
  data: { stages: [] },
  onLoad() { this.setData({ stages: buildStageVms(getRoute('regular').stages) }) },
  onShareAppMessage() { return share.appMessage('about') },
  onShareTimeline() { return share.timeline('about') }
}))
