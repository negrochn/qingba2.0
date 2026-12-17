const { resourceLabels, parseTargetHours } = require('./data.js')
const storage = require('./storage.js')
const { READ_COUNT_KEY, saveAll, setCurrentStage, setCompletedStages, getCurrentRoute } = require('./checkin.js')
function genId() { return 'c_' + Date.now().toString(36) + '_' + Math.random().toString(36).slice(2, 8) }
function pad2(n) { return String(n).padStart(2, '0') }
function dateToStr(d) { return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}` }
function getStageResources(stage) {
  const resources = [], res = stage.resources
  for (const groupKey in res) {
    const groupLabel = resourceLabels[groupKey] || groupKey
    const items = res[groupKey]
    if (Array.isArray(items)) {
      for (const it of items) {
        if (it && it.id) resources.push({ groupKey, groupLabel, resourceId: it.id, resourceName: it.name })
      }
    }
  }
  return resources
}
function splitDuration(total) {
  let n
  if (total <= 25) n = 1
  else if (total <= 45) n = 2
  else n = 3
  const splits = []
  let remain = total
  for (let k = 0; k < n; k++) {
    if (k === n - 1) {
      splits.push(remain)
    } else {
      const minSplit = 5
      const maxSplit = remain - (n - k - 1) * minSplit
      const s = minSplit + Math.floor(Math.random() * (maxSplit - minSplit + 1))
      splits.push(s)
      remain -= s
    }
  }
  return splits
}
const BRANCH_HOURS = { min: 12, max: 20 }

function getStageTargetMinutes(stage) {
  const range = parseTargetHours(stage.time_investment)
  if (!range) {
    const h = BRANCH_HOURS.min + Math.floor(Math.random() * (BRANCH_HOURS.max - BRANCH_HOURS.min + 1))
    return h * 60
  }
  const h = range.min + Math.floor(Math.random() * (range.max - range.min + 1))
  return h * 60
}
function generateStressData(onProgress) {
  const stages = getCurrentRoute().stages
  const stagePlans = stages.map(stage => {
    const targetMinutes = getStageTargetMinutes(stage)
    const days = []
    let acc = 0
    while (acc < targetMinutes) {
      if (Math.random() < 0.12) {
        days.push(null)
        continue
      }
      const m = 15 + Math.floor(Math.random() * 46)
      days.push(m)
      acc += m
    }
    return { stage, days, targetMinutes, actualMinutes: acc }
  })
  const spanDays = stagePlans.reduce((s, p) => s + p.days.length, 0)
  const endDate = new Date()
  endDate.setHours(0, 0, 0, 0)
  const startDate = new Date(endDate.getFullYear(), endDate.getMonth(), endDate.getDate() - (spanDays - 1))
  startDate.setHours(0, 0, 0, 0)
  const allCheckins = {}, readCounts = {}
  let totalRecords = 0, totalMinutes = 0, checkedDays = 0
  let dayIdx = 0
  for (const plan of stagePlans) {
    const { stage, days } = plan
    const resources = getStageResources(stage)
    for (const dayMinutes of days) {
      const d = new Date(startDate.getFullYear(), startDate.getMonth(), startDate.getDate() + dayIdx)
      const dayStr = dateToStr(d)
      dayIdx++
      if (dayMinutes === null) {
        if (onProgress && dayIdx % 100 === 0) onProgress(dayIdx, spanDays, `生成中: ${dayStr} (${stage.stage_name})`)
        continue
      }
      const splits = splitDuration(dayMinutes), hour = 7 + Math.floor(Math.random() * 14)
      const minute = Math.floor(Math.random() * 60)
      const baseTs = new Date(d.getFullYear(), d.getMonth(), d.getDate(), hour, minute, Math.floor(Math.random() * 60)).getTime()
      const dayRecords = []
      for (let j = 0; j < splits.length; j++) {
        const res = resources[Math.floor(Math.random() * resources.length)]
        dayRecords.push({
          id: genId(), day: dayStr, stageId: stage.stage_id, stageName: stage.stage_name,
          groupKey: res.groupKey, groupLabel: res.groupLabel, resourceId: res.resourceId,
          resourceName: res.resourceName, durationMinutes: splits[j], remark: '',
          timestamp: baseTs + j * 30 * 60 * 1000
        })
        totalRecords++
        totalMinutes += splits[j]
      }
      allCheckins[dayStr] = dayRecords
      checkedDays++
      if (dayIdx > 0 && dayIdx % 14 === 0) {
        const readCount = 1 + Math.floor(Math.random() * 2)
        for (let r = 0; r < readCount; r++) {
          const res = resources[Math.floor(Math.random() * resources.length)]
          const key = `${stage.stage_id}|${res.groupKey}|${res.resourceId}`
          readCounts[key] = (readCounts[key] || 0) + 1
        }
      }
      if (onProgress && dayIdx % 100 === 0) onProgress(dayIdx, spanDays, `生成中: ${dayStr} (${stage.stage_name})`)
    }
  }
  saveAll(allCheckins, 'stress')
  storage.set(READ_COUNT_KEY, readCounts)
  const lastIdx = stages.length - 1, lastStage = stages[lastIdx]
  if (lastStage) {
    setCurrentStage({ id: lastStage.stage_id, name: lastStage.stage_name })
    const chain = {}
    ;(function walk(s) {
      if (!s || chain[s.stage_id]) return ;(s.prev_stage_ids || []).forEach(id => { walk(stages.find(x => x.stage_id === id)) })
      chain[s.stage_id] = true
    })(lastStage)
    delete chain[lastStage.stage_id]
    setCompletedStages(Object.keys(chain))
  }
  const stageStats = {}
  for (const plan of stagePlans) {
    const { stage, days, targetMinutes } = plan
    let records = 0, minutes = 0
    for (const day in allCheckins) {
      for (const c of allCheckins[day]) {
        if (c.stageId === stage.stage_id) {
          minutes += c.durationMinutes
          records++
        }
      }
    }
    stageStats[stage.stage_name] = {
      days: days.filter(d => d !== null).length,
      spanDays: days.length,
      records,
      minutes,
      hours: (minutes / 60).toFixed(1),
      targetHours: (targetMinutes / 60).toFixed(0)
    }
  }
  return {
    totalDays: checkedDays,
    spanDays,
    totalRecords,
    totalHours: (totalMinutes / 60).toFixed(1),
    totalReadCounts: Object.values(readCounts).reduce((s, v) => s + v, 0),
    stageStats
  }
}

module.exports = { generateStressData }
