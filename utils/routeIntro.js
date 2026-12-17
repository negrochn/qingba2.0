// 路线介绍只展示官方素材，跳过程序补充的空熏听分组。
const { orderedGroups, getGroupLabel } = require('./resources')
function buildGroups(res) {
  const ordered = orderedGroups(res).filter(k => res[k].length)
  return ordered.map(key => ({ key, label: getGroupLabel(key), itemsText: res[key].map(it => it.name).join('、') }))
}
function toKpSegs(kp) {
  if (kp.segments && kp.segments.length) return kp.segments
  return [{ t: kp.text, hi: !!kp.highlighted }]
}
function buildStageVms(stages) {
  return (stages || []).map(s => ({
    stage_name: s.stage_name,
    time_investment: s.time_investment,
    entry_requirement: s.entry_requirement,
    promotion_standard: s.promotion_standard,
    optional: !!s.optional,
    groups: buildGroups(s.resources),
    keyPoints: (s.key_points || []).map(kp => ({ text: kp.text, segs: toKpSegs(kp) }))
  }))
}
module.exports = { buildGroups, buildStageVms }
