// 常规路线原始资料见 qingba_listening_route.json。资源键是持久化 ID，改名与调序时请保留。
const stages = [
  {
    stage_id: "regular_1", stage_name: "常规1", vocabulary_target: "200-300词",
    time_investment: "60-80H", target_phase: "phase5", entry_requirement: "零基础",
    promotion_standard: "时间满足且小小优趣稳定新版phase5",
    resources: {
      main_picture_books: { o_r1_mpb_01: "古力小超人", o_r1_mpb_02: "古力与朋友们", o_r1_mpb_03: "巴塔木口语书", o_r1_mpb_04: "QPlay奇问妙想国" },
      main_graded_readers: { o_r1_mgr_01: "培生启明星L1", o_r1_mgr_02: "培生词汇妙趣屋L1-2", o_r1_mgr_03: "Super Hammy A-B",
        o_r1_mgr_04: "Buddy Reader A-B" },
      main_animations: { o_r1_ma_01: "Wow English（S1-3）", o_r1_ma_02: "Muzzy（1-6集）" },
      sub_graded_readers: { o_r1_sgr_01: "大猫L1（虚构）", o_r1_sgr_02: "RAZ AA-A（虚构）" },
      sub_animations: { o_r1_sa_01: "Wow学练机（喜欢Wow选）", o_r1_sa_02: "动物国王大冒险", o_r1_sa_03: "清华幼儿英语启蒙动画" },
      fun_extensions: { o_r1_fe_01: "小书虫L1" },
      fusion_apps: { o_r1_fa_01: "小小优趣成长计划Phase1-4" }
    },
    key_points: [
      { text: "动画为零基础无门槛，若有小小优趣SVIP建议从phase1开始", highlighted: false },
      { text: "3-4岁孩子建议优先尝试从古力小超人切入", highlighted: true },
      { text: "若觉得幼稚，可直接从培生词汇妙趣屋切入（句型重复度高，虚构类故事易接受）", highlighted: false },
      { text: "Super Hammy和Buddy Reader作为英雄题材也可成功切入", highlighted: true },
      { text: "培生启明星L1作为经典分级推荐加入", highlighted: false }
    ]
  },
  {
    stage_id: "regular_2", stage_name: "常规2", vocabulary_target: "300-500词",
    time_investment: "60-80H", target_phase: "phase8", entry_requirement: "phase5",
    promotion_standard: "时间满足且小小优趣稳定新版phase8",
    resources: {
      main_picture_books: { o_r2_mpb_01: "WPlay词汇妙趣国" },
      main_graded_readers: { o_r2_mgr_01: "牛津树L1-2", o_r2_mgr_02: "培生启明星L2", o_r2_mgr_03: "培生词汇妙趣屋L3", o_r2_mgr_04: "Super Hammy C-D",
        o_r2_mgr_05: "Buddy Reader C-D" },
      main_animations: { o_r2_ma_01: "Wow English（S4-5）", o_r2_ma_02: "Muzzy（7-12集）" },
      sub_graded_readers: { o_r2_sgr_01: "大猫L2（虚构）", o_r2_sgr_02: "RAZ B（虚构）" },
      sub_animations: { o_r2_sa_01: "Wow学练机（喜欢Wow选）", o_r2_sa_02: "动物国王大冒险", o_r2_sa_03: "趣趣知知鸟",
        o_r2_sa_04: "Muzzy橙盒（喜欢Muzzy动画选）" },
      fun_extensions: { o_r2_fe_01: "小书虫L2" },
      fusion_apps: { o_r2_fa_01: "小小优趣成长计划Phase5-7" }
    },
    key_points: [
      { text: "动画接续上一阶段，继续推进", highlighted: false }, { text: "古力系列可继续用WPlay推进", highlighted: true },
      { text: "分级阅读以牛津树和培生词汇妙趣屋搭配为主", highlighted: false }
    ]
  },
  {
    stage_id: "regular_3", stage_name: "常规3", vocabulary_target: "500-800词",
    time_investment: "60-80H", target_phase: "phase12", entry_requirement: "phase8",
    promotion_standard: "时间满足且小小优趣稳定新版phase12",
    resources: {
      main_picture_books: { o_r3_mpb_01: "饼干狗", o_r3_mpb_02: "小猪小象（简单）" },
      main_graded_readers: { o_r3_mgr_01: "牛津树L3", o_r3_mgr_02: "培生启明星L3", o_r3_mgr_03: "Super Hammy E-F",
        o_r3_mgr_04: "Buddy Reader E-F", o_r3_mgr_05: "大猫L3（虚构）" },
      main_animations: { o_r3_ma_01: "Little Fox L1（绿森林）", o_r3_ma_02: "The Blobs", o_r3_ma_03: "SSS动画儿歌（小小优趣版L1-3）" },
      sub_graded_readers: { o_r3_sgr_01: "RAZ C-D（虚构）", o_r3_sgr_02: "口语剧场（Part1）" },
      sub_animations: { o_r3_sa_01: "蓝色小考拉", o_r3_sa_02: "小鼠波波", o_r3_sa_03: "小羊提米" },
      fun_extensions: { o_r3_fe_01: "小书虫L3", o_r3_fe_02: "培生儿童L3", o_r3_fe_03: "培生400句上", o_r3_fe_04: "Best Buddies（学乐橡子系列）" },
      fusion_apps: { o_r3_fa_01: "小小优趣成长计划Phase8-9" }
    },
    key_points: [
      { text: "小鼠波波、蓝色小考拉调至辅线", highlighted: false },
      { text: "Little Fox L1的绿森林、The Blobs及SSS动画儿歌纳入主线或再利用", highlighted: true },
      { text: "以亲子共读效率最高，其次看动画、听音频，目的是培养听音频习惯", highlighted: true }
    ]
  },
  {
    stage_id: "regular_4", stage_name: "常规4", vocabulary_target: "800-1000词",
    time_investment: "60H", target_phase: "phase14", entry_requirement: "phase12",
    promotion_standard: "时间满足且小小优趣稳定新版phase14",
    resources: {
      main_picture_books: { o_r4_mpb_01: "小猪小象（难的部分）", o_r4_mpb_02: "波西与皮普", o_r4_mpb_03: "佩奇高频词绘本（L1-3）", o_r4_mpb_04: "小猪和狐狸（4册点读）" },
      main_graded_readers: { o_r4_mgr_01: "牛津树L4", o_r4_mgr_02: "培生启明星L4", o_r4_mgr_03: "大猫L4（虚构）" },
      main_animations: { o_r4_ma_01: "Little Fox L1选2-3部（Bat、Dino、Tire）" },
      sub_graded_readers: { o_r4_sgr_01: "快乐瓢虫L1", o_r4_sgr_02: "RAZ E-F（虚构）", o_r4_sgr_03: "I can read预备级（挑选）",
        o_r4_sgr_04: "口语剧场（Part2）" },
      sub_animations: { o_r4_sa_01: "道奇（难度不低，尽量优先Little Fox）" },
      fun_extensions: { o_r4_fe_01: "小书虫L4（虚构）", o_r4_fe_02: "培生儿童L4", o_r4_fe_03: "培生400句下", o_r4_fe_04: "银盒号阅读全解码L1-3",
        o_r4_fe_05: "学乐橡子点读系列（你好，小刺猬、你好，小螃蟹、独角兽与雪人）" },
      fusion_apps: { o_r4_fa_01: "小小优趣成长计划Phase10-11（非测试级别）" }
    },
    key_points: [{ text: "道奇尽量优先Little Fox", highlighted: false }]
  },
  {
    stage_id: "regular_5", stage_name: "常规5", vocabulary_target: "1000-1200词",
    time_investment: "60H", target_phase: "phase16", entry_requirement: "phase14",
    promotion_standard: "时间满足且小小优趣稳定新版phase16",
    resources: {
      main_picture_books: { o_r5_mpb_01: "皮特猫（My First）", o_r5_mpb_02: "小毛人（My First）", o_r5_mpb_03: "佩奇高频词绘本（L4-5）" },
      main_graded_readers: { o_r5_mgr_01: "牛津树L5", o_r5_mgr_02: "培生启明星L5", o_r5_mgr_03: "大猫L5（虚构）" },
      main_animations: { o_r5_ma_01: "Little Fox L2任选2部（Bird、彼得兔、马克笔）" },
      sub_graded_readers: { o_r5_sgr_01: "快乐瓢虫L2", o_r5_sgr_02: "RAZ G-H（虚构）", o_r5_sgr_03: "I can read基础级（挑选）" },
      sub_animations: { o_r5_sa_01: "小猪佩奇S1-2（建议phase15再加）" },
      fun_extensions: { o_r5_fe_01: "小书虫L5", o_r5_fe_02: "培生儿童L5", o_r5_fe_03: "银盒号阅读全解码L4-5", o_r5_fe_04: "丽声冒险岛L1-3（背面L3-5）",
        o_r5_fe_05: "淘气兔子（点读版）", o_r5_fe_06: "脏脏书（科普）" },
      fusion_apps: { o_r5_fa_01: "小小优趣成长计划Phase12（非测试级别）" }
    },
    key_points: []
  },
  {
    stage_id: "regular_6", stage_name: "常规6", vocabulary_target: "1200-1500词",
    time_investment: "60H", target_phase: "phase18", entry_requirement: "phase16",
    promotion_standard: "佩奇可初步裸听且常规1-6累计投入不低于400H（最好测试稳定phase18）",
    resources: {
      main_picture_books: { o_r6_mpb_01: "汪培珽一段Syd Hoff系列", o_r6_mpb_02: "佩奇（红黄蓝）盒" },
      main_graded_readers: { o_r6_mgr_01: "牛津树L6", o_r6_mgr_02: "培生启明星L6", o_r6_mgr_03: "大猫L6（虚构）" },
      main_animations: { o_r6_ma_01: "小猪佩奇S1-3（可接着常规5往后）" },
      sub_graded_readers: { o_r6_sgr_01: "快乐瓢虫L3", o_r6_sgr_02: "RAZ I-J（虚构）", o_r6_sgr_03: "I can read基础" },
      sub_animations: { o_r6_sa_01: "Little Fox L3经典故事" },
      fun_extensions: { o_r6_fe_01: "小书虫L6（虚构）", o_r6_fe_02: "培生儿童L6", o_r6_fe_03: "银河号阅读全解码L6", o_r6_fe_04: "丽声冒险岛L4（背面L6）" },
      science_extensions: { o_r6_se_01: "水先生", o_r6_se_02: "Baby why（生物化学）", o_r6_se_03: "Baby all（物理、艺术）",
        o_r6_se_04: "心智麦田轻科普绘本（11本）" },
      fusion_apps: { o_r6_fa_01: "小小优趣成长计划Phase13（非测试级别）" }
    },
    key_points: []
  },
  {
    stage_id: "pre_bridge", stage_name: "准桥梁", vocabulary_target: "1500-2000词",
    time_investment: "80-100H", target_phase: "phase18+", entry_requirement: "佩奇可初步裸听且常规1-6累计不低于400H",
    promotion_standard: "佩奇可裸听且从常规1累计总投入不低于480H（小小优趣可不测，因为有科普词汇）",
    resources: {
      main_picture_books: { o_pb_mpb_01: "大红狗", o_pb_mpb_02: "胖龙蓝蓝", o_pb_mpb_03: "青蛙蟾蜍", o_pb_mpb_04: "Frog and Friends",
        o_pb_mpb_05: "女巫温妮（绘本版）", o_pb_mpb_06: "心智麦田（庆爸精选35本）" },
      main_graded_readers: { o_pb_mgr_01: "牛津树L7", o_pb_mgr_02: "培生启明星L7-8", o_pb_mgr_03: "快乐瓢虫L4" },
      main_animations: { o_pb_ma_01: "小猪佩奇S4-5（裸听）" },
      sub_graded_readers: { o_pb_sgr_01: "大猫L7-9（虚构）", o_pb_sgr_02: "RAZ K-M（虚构）" },
      sub_animations: { o_pb_sa_01: "Little Fox L3（魔法师和猫、柳林风声）", o_pb_sa_02: "卡由", o_pb_sa_03: "本霍丽", o_pb_sa_04: "天才宝贝熊",
        o_pb_sa_05: "64动物街", o_pb_sa_06: "呜米123" },
      fun_extensions: { o_pb_fe_01: "小书虫L7-10（虚构）", o_pb_fe_02: "银河号阅读全解码L7-9", o_pb_fe_03: "丽声冒险岛L5-7", o_pb_fe_04: "布鲁伊绘本" },
      science_extensions: { o_pb_se_01: "神奇校车红蓝盒（20册）" }
    },
    key_points: []
  }
]
const bigloopRoute = require('./bigloop_route.js')

const ROUTES = {
  regular: {
    id: 'regular', name: '常规路线', stages,
    journeyText: '记录每天的英语听力投入，陪孩子从' + stages[0].stage_name + '一路走到' + stages[stages.length - 1].stage_name
  },
  bigloop: bigloopRoute
}
function getRoute(routeId) { return ROUTES[routeId] || ROUTES.regular }
const LISTENING_GROUP_KEY = 'listening_audio'
stages.forEach((stage, i) => {
  stage.prev_stage_ids = stages.slice(0, i).map(s => s.stage_id)
  for (const group in stage.resources) {
    const names = stage.resources[group]
    stage.resources[group] = Object.keys(names).map(id => ({ id, name: names[id] }))
  }
})
Object.keys(ROUTES).forEach(rid => {
  ;(ROUTES[rid].stages || []).forEach(stage => {
    if (!stage.resources) stage.resources = {}
    if (!Array.isArray(stage.resources[LISTENING_GROUP_KEY])) stage.resources[LISTENING_GROUP_KEY] = []
  })
})
const LISTENING_FACTORS = {
  regular_1: 0, regular_2: 0, regular_3: 0.5, regular_4: 0.8, regular_5: 0.8, regular_6: 0.8, pre_bridge: 0.8,
  big_loop_pre: 0, big_loop_1: 0, big_loop_2_adjust_niu1: 0, big_loop_2_adjust_niu2: 0,
  big_loop_2_adjust_niu3: 0.5, big_loop_2_standard_niu4: 0.8, big_loop_2_standard_niu5: 0.8,
  big_loop_2_standard_niu6: 0.8, big_loop_3: 0.8
}

// 熏听按所在阶段折算。0 是有效配置，不能当作缺失处理。
function listeningFactor(stageId, groupKey) {
  if (groupKey !== LISTENING_GROUP_KEY) return 1
  const f = LISTENING_FACTORS[stageId]
  return typeof f === 'number' ? f : 1
}
function listeningTip(stageId, groupKey, minutes) {
  if (groupKey !== LISTENING_GROUP_KEY) return ''
  const f = LISTENING_FACTORS[stageId]
  if (typeof f !== 'number') return ''
  if (f === 0) return '本阶段听音频可记录，但不计入有效时长'
  const pct = `×${f}`, m = Math.round(Number(minutes) || 0)
  return m > 0 ? `熏听按 ${pct} 折算：${m} 分钟计 ${Math.round(m * f)} 分钟有效时长` : `本阶段熏听按 ${pct} 折算后计入有效时长`
}
const resourceLabels = {
  main_picture_books: '主线绘本', main_graded_readers: '主线分级', main_animations: '主线动画', sub_graded_readers: '辅线分级',
  sub_animations: '辅线动画', fun_extensions: '趣味拓展', science_extensions: '科普拓展', fusion_apps: '融合APP',
  listening_audio: '熏听'
}
function getStageById(id) {
  for (const route of Object.values(ROUTES)) {
    const stage = route.stages.find(s => s.stage_id === id)
    if (stage) return stage
  }
  return null
}
function parseTargetHours(text) {
  if (!text) return null
  const range = text.match(/(\d+)\s*-\s*(\d+)/)
  if (range) return { min: +range[1], max: +range[2] }
  const single = text.match(/(\d+)/)
  if (single) return { min: +single[1], max: +single[1] }
  return null
}

// 用户可从任意阶段开始，常规6和准桥梁按本阶段投入评估。自定义小时数优先于区间档位。
function getRequiredHours(stage, opt) {
  const o = opt || {}, standard = stage.promotion_standard || ''
  if (stage.stage_id !== 'regular_6' && stage.stage_id !== 'pre_bridge') {
    const accumulated = standard.match(/累计.*?投入.*?不低于\s*(\d+)\s*[Hh]/)
    if (accumulated) return { type: 'accumulated', hours: +accumulated[1] }
    const total = standard.match(/累计总投入.*?不低于\s*(\d+)\s*[Hh]/)
    if (total) return { type: 'accumulated', hours: +total[1] }
  }
  const custom = Number(o.custom)
  if (isFinite(custom) && custom > 0) return { type: 'stage', hours: custom }
  const target = parseTargetHours(stage.time_investment)
  if (target) return { type: 'stage', hours: o.mode === 'lower' ? target.min : target.max }
  return { type: 'stage', hours: 0 }
}

// 沿前序关系回溯，大循环调整支线不因排名靠前就自动完成。
function upstreamStageIds(stages, fromId) {
  const byId = new Map((stages || []).map(s => [s.stage_id, s]))
  const seen = new Set(), ids = []
  function visit(id) {
    const stage = byId.get(id)
    if (!stage || seen.has(id)) return
    seen.add(id)
    for (const prev of stage.prev_stage_ids || []) visit(prev)
    if (id !== fromId) ids.push(id)
  }
  visit(fromId)
  return ids
}
function isUpstreamStage(stages, fromId, targetId) {
  return upstreamStageIds(stages, fromId).includes(targetId)
}

function getFinalStage(stages) {
  let last = null
  ;(stages || []).forEach(s => { if (!s.optional) last = s })
  return last
}
function isRouteCompleted(stages, currentStage, doneIds) {
  if (!currentStage || !doneIds || !doneIds.length) return false
  if (doneIds.indexOf(currentStage.id) < 0) return false
  const finalStage = getFinalStage(stages)
  return !!finalStage && finalStage.stage_id === currentStage.id
}
module.exports = {
  getStageById, ROUTES, getRoute, upstreamStageIds, isUpstreamStage, isRouteCompleted, resourceLabels, LISTENING_GROUP_KEY,
  LISTENING_FACTORS, listeningFactor, listeningTip, parseTargetHours, getRequiredHours
}
