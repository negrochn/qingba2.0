// node scripts/regression.js  使用内存中的微信接口替身，不读写真实用户数据。
const assert = require('node:assert/strict')
const fs = require('node:fs')
const path = require('node:path')
const db = new Map()
let rejectWrite
global.wx = {
  getSystemInfoSync: () => ({ windowWidth: 375 }),
  getAccountInfoSync: () => ({ miniProgram: { envVersion: 'trial' } }),
  getStorageSync: k => db.has(k) ? structuredClone(db.get(k)) : '',
  setStorageSync(k, v) {
    if (rejectWrite && rejectWrite(k)) throw Error('storage full')
    db.set(k, structuredClone(v))
  },
  removeStorageSync: k => db.delete(k),
  getStorageInfoSync: () => ({ keys: [...db.keys()] }),
  showModal: o => o.success?.({ confirm: true }),
  showLoading() {}, hideLoading() {}, showToast() {}
}
const c = require('../utils/checkin')
const children = require('../utils/children')
const custom = require('../utils/customResources')
const resources = require('../utils/resources')
const prefs = require('../utils/resourcePrefs')
const data = require('../utils/data')
const backup = require('../utils/backup')
const docx = require('../utils/docx')
const weekly = require('../utils/weeklySheet')

const stageId = 'regular_3', groupKey = 'listening_audio', day = '2021-01-01'
const old = { id: stageId, name: '常规3', index: 2 }
// 测试环境的单孩迁移不能读取或删除正式环境的月分片。
const legacyMonth = { [day]: [{ ...old, day, durationMinutes: 10 }] }
db.set('qingba_checkins_2021-01', legacyMonth)
db.set('d_qingba_checkins_2021-01', legacyMonth)
db.set('d_qingba_current_stage', old)
db.set('d_qingba_read_counts', { 'regular_1|main_picture_books|古力小超人': 2 })
const [primary] = children.ensureInit()
c.migrateLegacyData()
c.migrateResourceKeysToId()
assert.deepEqual(db.get('qingba_checkins_2021-01'), legacyMonth)
assert(!db.has('d_qingba_checkins_2021-01'))
assert.deepEqual(c.getAll(), legacyMonth)
db.delete('qingba_checkins_2021-01')
assert(c.saveAll({}))
assert.deepEqual(c.getCurrentStage(), old)
assert.equal(c.getReadCounts()['regular_1|main_picture_books|o_r1_mpb_01'], 2)
assert.equal(c.setCustomTarget(stageId, 67), true)
assert.equal(data.getRequiredHours(data.ROUTES.regular.stages[2], c.getTargetOption(stageId)).hours, 67)
assert(!data.isUpstreamStage(data.ROUTES.bigloop.stages, 'big_loop_3', 'big_loop_2_adjust_niu1'))
assert(data.isUpstreamStage(data.ROUTES.bigloop.stages, 'big_loop_3', 'big_loop_2_standard_niu4'))
c.setListeningEnabled(true)
const { resource } = custom.add({ stageId, groupKey, name: '测试素材' })
const input = { stageId, groupKey, resourceId: resource.id, resourceName: resource.name, durationMinutes: 25, day }
const record = c.addCheckin(input)
assert.equal(record.factor, 0.5)
assert.equal(c.getStageMinutes(stageId), 12.5)
assert.equal(c.addCheckinsOnDay('2021-02-29', [input]), null)
assert.equal(c.addCheckinsOnDay(day, [input, input]).minutes, 50)
assert.equal(weekly.collect(stageId, 2020, 53).summary.daysChecked, 1)
assert.equal(weekly.collect(stageId, 2020, 53).summary.minutesLabel, '38分钟')
const changed = c.updateCheckin(record.id, { ...input, day: '2020-12-31', stageId: 'regular_1' })
assert.equal(changed.moved, true)
assert.equal(changed.record.factor, 0)
assert.equal(c.getStageMinutes('regular_1'), 0)
assert(c.deleteCheckin(record.id))
c.incrementReadCount(stageId, groupKey, resource.id)
c.saveDefaultRemark(stageId, groupKey, resource.name, '旧版备注')
c.saveDefaultRemark(stageId, groupKey, resource.id, '备注')
const target = { stageId: 'regular_4', groupKey: 'main_animations', name: '新名字' }
assert(custom.update(resource.id, target).ok)
assert.equal(c.getDefaultRemark(target.stageId, target.groupKey, resource.id), '备注')
assert.equal(c.totalReadCountByStage(target.stageId), 1)
assert.equal(c.getAll()[day][0].resourceName, target.name)
prefs.hide(resource.id)
assert(!resources.getStageResources(target.stageId).main_animations.some(r => r.id === resource.id))
prefs.unhide(resource.id)
prefs.saveGroupOrder(target.stageId, target.groupKey, [resource.id])
assert.equal(resources.getStageResources(target.stageId).main_animations[0].id, resource.id)
const second = children.addChild('小二').child
assert.equal(c.totalCountAll(), 0)
c.setCurrentRouteId('bigloop')
c.setCurrentStage({ id: 'big_loop_3' })
c.markStageDone('big_loop_3')
assert(data.isRouteCompleted(c.getCurrentRoute().stages, c.getCurrentStage(), c.getCompletedStages()))
children.switchChild(primary.id)
assert.equal(c.getCurrentRouteId(), 'regular')
const snapshot = backup.collectBackupJson()
assert.equal(docx.parseDocx(docx.createDocx(snapshot)), snapshot)
assert.equal(c.clearCheckinsByStage(target.stageId), 2)
backup.importFromText(snapshot, 'overwrite', { onDone: res => assert(res.ok) })
assert.equal(children.getActiveChildId(), primary.id)
assert.equal(c.totalCountAll(), 2)
assert(children.removeChild(second.id).ok)

const many = { [day]: Array.from({ length: 500 }, (_, i) => ({ ...record, id: String(i) })) }
rejectWrite = key => key.includes('_tmp_')
assert.equal(c.saveAll(many), false)
assert.equal(c.totalCountAll(), 2)
rejectWrite = null
assert(c.saveAll(many))
assert.equal(c.totalCountAll(), 500)
rejectWrite = k => k === 'd_qingba_checkins_' + primary.id
assert(!c.saveAll({}))
assert.equal(c.totalCountAll(), 500)
rejectWrite = null
const january = many[day].slice(0, 250)
const february = many[day].slice(250).map(r => ({ ...r, day: '2021-02-01' }))
assert(c.saveAll({ [day]: january, '2021-02-01': february }))
assert.equal(c.totalCountAll(), 500)
assert(c.addCheckin(input))
assert.equal(c.totalCountAll(), 501)
rejectWrite = k => k.endsWith('_tmp_2021-02')
assert(!c.saveAll({ [day]: january, '2021-02-01': february }))
assert(![...db.keys()].some(k => k.includes('_tmp_')))
assert.equal(c.totalCountAll(), 501)
rejectWrite = null
assert(c.saveAll({ [day]: [record] }))
assert.equal(c.totalCountAll(), 1)
assert([...db.keys()].every(k => !k.startsWith('qingba_') && !k.includes('_tmp_')))

// 加载所有注册页面和本地组件，检查模板事件仍有对应的 JS 方法。
const root = path.resolve(__dirname, '..')
const pages = require('../app.json').pages
const components = fs.readdirSync(path.join(root, 'components'), { withFileTypes: true })
  .filter(d => d.isDirectory()).map(d => 'components/' + d.name + '/' + d.name)
let handlers, stats, bindings = 0
global.getApp = () => null
global.Page = options => { handlers = options }
global.Component = options => { handlers = options.methods || {} }
for (const name of [...pages, ...components]) {
  handlers = null
  require(path.join(root, name + '.js'))
  assert(handlers, name)
  if (name === 'pages/myStats/myStats') stats = handlers
  const template = fs.readFileSync(path.join(root, name + '.wxml'), 'utf8')
  for (const [, event] of template.matchAll(/\b(?:capture-)?(?:bind|catch):?[\w-]+="([\w$]+)"/g)) {
    assert.equal(typeof handlers[event], 'function', name + ' 缺少 ' + event)
    bindings++
  }
}

// “全部阶段”只汇总本路线有有效时长的记录。
assert(c.addCheckin({ ...input, stageId: 'regular_1' }))
assert(c.addCheckin({ ...input, stageId: 'big_loop_3', groupKey: 'main_animations' }))
assert(c.addCheckin({ ...input, stageId: 'regular_4', groupKey: 'main_animations' }))
stats.setData = patch => Object.assign(stats.data, patch)
stats.onLoad()
stats.onShow()
assert.equal(stats.data.kpi.records, '1')
stats.onStageChange({ detail: { value: '0' } })
assert(stats.data.isAllStages)
assert.equal(stats.data.kpi.records, '2')
assert.equal(stats._sum.totalMinutes, 38)

// 旧版单孩备份通过文件选择器导入。同一 ID 优先本地值，没有 day 的记录由时间戳归档。
const legacy = JSON.stringify({ checkin_records: [
  { ...record, durationMinutes: 999 },
  { ...record, day: undefined, id: 'by-time', timestamp: new Date(2020, 11, 31, 12).getTime() },
  { resourceName: '无日期和时间戳' }
] })
for (const name of ['old.json', 'old.docx']) {
  const binary = name.endsWith('.docx')
  wx.chooseMessageFile = o => o.success({ tempFiles: [{ name, path: name }] })
  wx.getFileSystemManager = () => ({
    readFile({ filePath, encoding, success }) {
      assert.equal(filePath, name)
      assert.equal(encoding, binary ? undefined : 'utf8')
      success({ data: binary ? docx.createDocx(legacy) : legacy })
    }
  })
  let picked
  backup.startImportFlow('merge', { onNeedPickChild: result => { picked = result } })
  assert.equal(picked.activeId, primary.id)
  backup.confirmImportToChild(picked.data, 'merge', picked.activeId)
  assert.equal(c.totalCountAll(), 5)
  assert.equal(c.getAll()[day].find(r => r.id === record.id).durationMinutes, 25)
  assert.equal(c.getAll()['2020-12-31'][0].id, 'by-time')
}
console.log('回归通过，覆盖迁移、双路线、多孩、打卡、统计、周报、资源、备份和分片写入')
console.log(pages.length + ' 个页面、' + components.length + ' 个组件、' + bindings + ' 处事件绑定检查通过')
