// 大循环原始资料见 qingba_big_loop_route.json。调整支线独立于主链，** 标记要点内的高亮。
function parseHiSegments(text) {
  const segs = []
  String(text).split('**').forEach((part, i) => {
    if (part) segs.push({ t: part, hi: i % 2 === 1 })
  })
  return segs
}
function keyPoint(text) { return { text: text.replace(/\*\*/g, ''), segments: parseHiSegments(text) } }
const GROUP_KEY_ALIAS = {
  '主线绘本': 'main_picture_books', '主线分级': 'main_graded_readers', '主线动画': 'main_animations',
  '辅线分级': 'sub_graded_readers', '辅线动画': 'sub_animations', '趣味拓展': 'fun_extensions', '融合App': 'fusion_apps'
}

// 默认用素材名称作为历史 ID。改过显示名的条目写成 [原 ID, 显示名]。
const stages = [
  {
    stage_id: "big_loop_pre", stage_name: "前置阶段", vocabulary_target: "200-300词",
    time_investment: "50-60H", target_phase: "phase5", entry_requirement: "零基础",
    promotion_standard: "时间满足且小小优趣稳定新版phase5",
    optional: false, prev_stage_ids: [],
    resources: {
      main_animations: ["Wow English（S1-3）", "Muzzy（第1-6集）", "动物王国大冒险", "亚克迪", "清华幼儿英语启蒙"],
      main_picture_books: ["古力小超人", "古力与朋友们", "QPlay奇问妙想国", "WPlay词汇妙趣国"],
      main_graded_readers: ["培生启明星L1", "培生词汇妙趣屋L1-2", ["Super hammy A-B", "Super Hammy A-B"], "Buddy Reader A-B"],
      sub_graded_readers: ["大猫L1（虚构）", "RAZ AA-A（虚构）", "小书虫L1"],
      sub_animations: ["Wow学练机（喜欢Wow动画优选）", "Muzzy大橙盒（喜欢Muzzy动画可选）"], fusion_apps: ["小小优趣成长计划Phase1-4"]
    },
    key_points: [
      "大循环前置阶段非常关键，**如果孩子是0基础**，庆爸提醒家长们，**一定不能跳过前置阶段**。",
      "前置阶段其实和常规路径的第一阶段**素材一样**，都是以入门级别为主。",
      "前置阶段可用**汪培珽亲子共读法**，可缓解中文强势。",
      "庆爸建议，前置阶段投入时长**至少50-60小时**，如果用了汪培珽的亲子共读法（一句英文，一句中文），以投入**60小时**以上为最佳，但也不用超过**80小时**。",
      "其中亲子共读和看动画，**孩子只要相对专注，且素材不超难度，可按照1:1**的时间统计；该阶段**听音频效率低，可尝试听，但不计入时间**。（为确保效果，亲子共读用时占比建议**不低于50%**）",
      "**零基础动画一定要选**，4-6岁优先尝试Wow，7岁+优先尝试Muzzy，如果都切不进去，可试试其他推荐！动画是最容易切入的形式！若喜欢Wow，建议搭配官方学练机，有效巩固基础词！若喜欢Muzzy，也可考虑官方台词本（muzzy大橙盒）！",
      "4-6岁，**优先尝试古力小超人1**（试错成本低）！风格和Super Hammy及Buddy Reader里的Super Chick小系列类似，如果古力1能成功切入，小分级和古力其他系列也容易，分步加入风险低。",
      "7岁+，也可先尝试第二步，或直接从分级切入，除了以上推荐，还可试试家里已有其他入门分级。"
    ].map(keyPoint)
  },
  {
    stage_id: "big_loop_1", stage_name: "第一阶段", vocabulary_target: "800+词",
    time_investment: "60-80H", target_phase: "phase12", entry_requirement: "phase5",
    promotion_standard: "牛1-6三遍亲子共读完成后且小小优趣稳定新版phase12",
    optional: false, prev_stage_ids: ["big_loop_pre"],
    resources: {
      main_animations: ["Wow English（S1-5）", "Muzzy（第1-12集）", "动物王国大冒险", "亚克迪", "清华幼儿英语启蒙"],
      main_graded_readers: ["牛津树L1-6"], sub_graded_readers: ["典范英语1a-5b（合订本正版）"],
      fun_extensions: ["Muzzy大橙盒（喜欢Muzzy动画可选）", "蓝色小考拉", "绿森林"], fusion_apps: ["小小优趣成长计划Phase1-4"]
    },
    key_points: [
      "大循环第一阶段**只需一套素材**，就是牛津树校园拓展版的牛1-6，**需整体亲子共读3遍**，这个是第一阶段的绝对核心。",
      "如果买不到毛毛虫版本的牛津树，可以考虑用典范英语替代，可剔除里面的家庭版和DD部分。",
      "如果家长**想加入其他素材，优先推荐动画**，和大循环的亲子共读没有冲突，动画选择可参考一阶段的素材，当然不加动画也完全没有问题。",
      "**不建议加入其他纸质类素材**，因为会占用牛津树的三遍时间，不如抓紧时间将大循环三遍做完。", "大循环一阶段，孩子听音频能力较弱，所以可不听音频，如果一定要听，建议听动画音频。"
    ].map(keyPoint)
  },
  {
    stage_id: "big_loop_2_adjust_niu1", stage_name: "第二阶段（调整·牛1）", vocabulary_target: "",
    time_investment: "", target_phase: "phase7-8", entry_requirement: "phase2-6",
    promotion_standard: "小小优趣稳定新版phase7-8，牛1：(调整用时/7)*1，牛2：(调整用时/7)*2，牛3：(调整用时/7)*4",
    optional: true, prev_stage_ids: ["big_loop_1"],
    resources: {
      main_picture_books: ["古力小超人", "古力与朋友们", "QPlay奇问妙想国"],
      main_graded_readers: ["培生启明星L1", "培生词汇妙趣屋L1-2", ["Super hammy A-B", "Super Hammy A-B"], "Buddy Reader A-B"],
      main_animations: ["Wow English（S1-3）", "Muzzy（第1-6集）"], sub_graded_readers: ["大猫L1（虚构）", "RAZ AA-A（虚构）"],
      sub_animations: ["Wow学练机（喜欢Wow动画优选）", "动物王国大冒险", "清华幼儿英语", "3S动画儿歌", "Muzzy大橙盒"],
      fun_extensions: ["小书虫L1"], fusion_apps: ["小小优趣成长计划Phase1-4（非测试级别）"]
    },
    key_points: [
      "大循环第二阶段调整策略并非所有孩子都需用到，恰恰相反，如果前置阶段基础很扎实，95%的孩子是用不到这个阶段的，或者只需要用**牛3小段**进行短时微调整！",
      "如果一阶段结束，小小优趣测试结果在新版phase12+，直接跳过page8-12的内容！", "调整策略时间计算公式：**大循环二阶段调整策略用时=120小时-前置阶段用时-大循环一阶段用时**",
      "大循环二阶段调整策略切入方法：",
      "情况1：**小小优趣新版Phase2-6** → 从牛1小段切入；其中牛1小段投入时间：（调整策略用时/7）*1；牛2小段投入时间：（调整策略用时/7）*2；牛3小段投入时间：（调整策略用时/7）*4",
      "二阶段调整策略思路很简单，如果前置阶段+大循环第一阶段，总时间不够120小时，那么测试结果不达标就是时间不足引起的，将时间补上，大概率就达标了。若有进步但仍不达标，可再增加牛3小段时间。",
      "如果本身已经够120小时或已经补足了120小时，但孩子的测试结果依旧没有进步，庆爸建议转常规，很可能孩子是那种无法跨难度内化的类型，这类孩子比较少见！"
    ].map(keyPoint)
  },
  {
    stage_id: "big_loop_2_adjust_niu2", stage_name: "第二阶段（调整·牛2）", vocabulary_target: "",
    time_investment: "", target_phase: "phase9-10", entry_requirement: "phase7-8",
    promotion_standard: "小小优趣稳定新版phase9-10，牛2：(调整用时/3)*1，牛3：(调整用时/3)*2",
    optional: true, prev_stage_ids: ["big_loop_1"],
    resources: {
      main_picture_books: ["WPlay词汇妙趣国"],
      main_graded_readers: ["牛津树L1-2", "培生启明星L2", "培生词汇妙趣屋L3", ["Super hammy C-D", "Super Hammy C-D"], "Buddy Reader C-D"],
      main_animations: ["Wow English（S4-5）", "Muzzy（第7-12集）"],
      sub_graded_readers: ["大猫L2（虚构）", "RAZ B（虚构）"],
      sub_animations: ["Wow学练机（喜欢Wow动画优选）", "动物王国大冒险", "趣趣知知鸟", "Muzzy大橙盒"],
      fun_extensions: ["小书虫L2"],
      fusion_apps: ["小小优趣成长计划Phase 5-7（非测试级别）"]
    },
    key_points: ["情况2：**小小优趣新版Phase7-8**", "从牛2小段切入；牛2小段投入时间：（调整策略用时/3）*1；牛3小段投入时间：（调整策略用时/3）*2"].map(keyPoint)
  },
  {
    stage_id: "big_loop_2_adjust_niu3", stage_name: "第二阶段（调整·牛3）", vocabulary_target: "",
    time_investment: "", target_phase: "phase12", entry_requirement: "phase9-10",
    promotion_standard: "小小优趣稳定新版phase12，牛3：(调整用时/1)*1",
    optional: true, prev_stage_ids: ["big_loop_1"],
    resources: {
      main_picture_books: ["饼干狗", "小猪小象（简单部分）"],
      main_graded_readers: ["牛津树L3", "培生启明星L3", ["Super hammy E-F", "Super Hammy E-F"], "Buddy Reader E-F", "大猫L3（虚构）"],
      main_animations: ["Little Fox L1 绿森林", "The Blobs", "3S动画儿歌（小小优趣版L1-3）"],
      sub_graded_readers: ["RAZ C-D（虚构）", "口语剧场（Part 1）"],
      sub_animations: ["蓝色小考拉", "小鼠波波", "小羊提米"],
      fun_extensions: ["小书虫L3", "培生儿童L3", "培生400句上", "Best Buddies（学乐橡子系列）"],
      fusion_apps: ["小小优趣成长计划Phase 8-9（非测试级别）"]
    },
    key_points: ["情况3：**小小优趣新版Phase9-10**", "从牛3小段切入；牛3小段投入时间=调整策略用时"].map(keyPoint)
  },
  {
    stage_id: "big_loop_2_standard_niu4", stage_name: "第二阶段（标准·牛4）", vocabulary_target: "1000词",
    time_investment: "90H", target_phase: "phase14", entry_requirement: "phase12",
    promotion_standard: "时间满足且小小优趣稳定新版phase14",
    optional: false, prev_stage_ids: ["big_loop_1"],
    resources: {
      main_picture_books: ["小猪小象（难的部分）", "波西与皮普", "佩奇高频词绘本L1-3"],
      main_graded_readers: ["牛津树L4", "培生启明星L4", "快乐瓢虫L1"],
      main_animations: ["Little Fox L1选2-3部（Bat | Dino | Tire）"],
      sub_graded_readers: ["大猫L4（虚构）", "RAZ E-F（虚构）", "I can read预备级（挑选）", "口语剧场（Part 2）"],
      sub_animations: ["道奇"], fun_extensions: ["小书虫L4（虚构）", "培生儿童L4", "培生400句下"],
      fusion_apps: ["小小优趣成长计划Phase 10-11（非测试级别）"]
    },
    key_points: ["大循环二阶段标准策略其实和常规路径4-6阶段的素材一模一样，但需要投入的时间更多，主要原因是大循环前置+一阶段投入的时间比较少，所以为了确保后续进阶顺利，需在大循环二阶段标准策略补回来。"].map(keyPoint)
  },
  {
    stage_id: "big_loop_2_standard_niu5", stage_name: "第二阶段（标准·牛5）", vocabulary_target: "1200词",
    time_investment: "80H", target_phase: "phase16", entry_requirement: "phase14",
    promotion_standard: "时间满足且小小优趣稳定新版phase16",
    optional: false, prev_stage_ids: ["big_loop_2_standard_niu4"],
    resources: {
      main_picture_books: ["皮特猫（My First）", "小毛人（My First）", "佩奇高频词绘本L4-5"],
      main_graded_readers: ["牛津树L5", "培生启明星L5", "快乐瓢虫L2"],
      main_animations: ["Little Fox L2任选2部（Bird | 彼得兔 | 马克笔）", "小猪佩奇S1-2（也可加在牛6小段）"],
      sub_graded_readers: ["大猫L5（虚构）", "RAZ G-H（虚构）", "I can read基础级（挑选）"],
      fun_extensions: ["小书虫L5（虚构）", "培生儿童L5", "外星人猎手（漫画）", "魔幻历险记（漫画）"],
      fusion_apps: ["小小优趣成长计划Phase 12（非测试级别）"]
    },
    key_points: ["大循环二阶段标准策略其实和常规路径4-6阶段的素材一模一样，但需要投入的时间更多，主要原因是大循环前置+一阶段投入的时间比较少，所以为了确保后续进阶顺利，需在大循环二阶段标准策略补回来。"].map(keyPoint)
  },
  {
    stage_id: "big_loop_2_standard_niu6", stage_name: "第二阶段（标准·牛6）", vocabulary_target: "1500词",
    time_investment: "80H", target_phase: "phase18", entry_requirement: "phase16",
    promotion_standard: "时间满足且小小优趣稳定新版phase18",
    optional: false, prev_stage_ids: ["big_loop_2_standard_niu5"],
    resources: {
      main_picture_books: ["汪培珽一段Syd Hoff系列", "小猪佩奇（红黄蓝）盒"],
      main_graded_readers: ["牛津树L6", "培生启明星L6", "快乐瓢虫L3"],
      main_animations: ["小猪佩奇S3-5（S1-2没看的话，可从S1开始，S3开始尝试裸听+回看+复听）"],
      sub_graded_readers: ["大猫L6（虚构）", "RAZ I-J（虚构）", "I can read基础"], sub_animations: ["Little Fox L3经典故事"],
      fun_extensions: ["小书虫L6（虚构）", "培生儿童L6", "丽声冒险岛L1-3", "Fly guy"],
      fusion_apps: ["小小优趣成长计划Phase 13（非测试级别）"]
    },
    key_points: ["大循环二阶段标准策略其实和常规路径4-6阶段的素材一模一样，但需要投入的时间更多，主要原因是大循环前置+一阶段投入的时间比较少，所以为了确保后续进阶顺利，需在大循环二阶段标准策略补回来。"].map(keyPoint)
  },
  {
    stage_id: "big_loop_3", stage_name: "第三阶段（牛7-9）", vocabulary_target: "",
    time_investment: "80H+", target_phase: "phase18", entry_requirement: "phase18，最好可裸听佩奇",
    promotion_standard: "时间满足且佩奇可裸听",
    optional: false, prev_stage_ids: ["big_loop_2_standard_niu6"],
    resources: {
      main_picture_books: ["大红狗", "胖龙蓝蓝", "青蛙蟾蜍", "Frog and Friends", "女巫温妮（绘本版）"],
      main_graded_readers: ["牛津树L7-9", "培生启明星L7-8", "快乐瓢虫L4"], main_animations: ["小猪佩奇S4-5（裸听）"],
      sub_graded_readers: ["大猫L7-9（虚构）", "RAZ K-M（虚构）"],
      sub_animations: ["Little Fox L3（魔法师和猫 | 柳林风声）", "卡由", "本霍丽", "天才宝贝熊", "64动物街", "鸣米123"],
      fun_extensions: ["小书虫L7-10（虚构）", "丽声冒险岛L4-7"]
    },
    key_points: [].map(keyPoint)
  }
]
for (const stage of stages) {
  for (const key in stage.resources) {
    stage.resources[key] = stage.resources[key].map(it =>
      Array.isArray(it) ? { id: it[0], name: it[1] } : { id: it, name: it })
  }
}

module.exports = {
  id: 'bigloop', GROUP_KEY_ALIAS, name: '大循环路线', journeyText: '记录每天的英语听力投入，陪孩子从前置阶段一路走到第三阶段（牛7-9）', stages
}
