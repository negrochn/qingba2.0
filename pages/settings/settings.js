const { themedPage, toast } = require('../../utils/page')
const checkin = require('../../utils/checkin.js');
const children = require('../../utils/children.js');
const { ROUTES } = require('../../utils/data.js');
const { generateStressData } = require('../../utils/stress-test.js');
const cloudBackup = require('../../utils/cloudBackup.js');
function getAppVersionText() {
  try {
    const info = wx.getAccountInfoSync(), version = info.miniProgram.version;
    const envVersion = info.miniProgram.envVersion;
    if (version) return `版本${version}`;
    if (envVersion === 'develop') return '开发版';
    if (envVersion === 'trial') return '体验版';
    return '未知版本';
  } catch (e) {
    return '未知版本';
  }
}

Page(themedPage({
  data: {
    currentRouteName: '', childCountText: '', appVersionText: getAppVersionText(), showDevTools: false,
    devIsMember: false, currentStageIndex: -1, currentStage: null, currentStageDisplay: '', youquEnabled: true,
    listeningEnabled: false, targetSummary: '', fontClass: 'fs-normal', darkClass: 'dm-auto'
  },
  onLoad() {
    let env = '';
    try { env = wx.getAccountInfoSync().miniProgram.envVersion || '' } catch (e) {}
    this.setData({ showDevTools: env === 'develop' });
  },
  onShow() {
    this.loadRoute();
    this.loadChildCount();
    this.loadCurrentStage();
    this.loadYouquPlan();
    this.loadListening();
    this.loadTargetSummary();
    this.loadDevMemberState();
  },
  goMyResources() { wx.navigateTo({ url: '/pages/myResources/myResources' }); },
  loadChildCount() {
    try {
      const n = children.getChildren().length;
      this.setData({ childCountText: `${n} 个` });
    } catch (e) {
      console.error('读取孩子数失败', e);
    }
  },
  goChildManage() { wx.navigateTo({ url: '/pages/childManage/childManage' }); },

  loadTargetSummary() {
    try {
      const modeText = checkin.getTargetMode() === 'lower' ? '下限' : '上限';
      const count = Object.keys(checkin.getCustomTargets()).length;
      this.setData({ targetSummary: count ? `${modeText} · ${count} 项自定义` : modeText });
    } catch (e) {
      console.error('读取阶段目标口径失败', e);
    }
  },
  goTargetSetting() { wx.navigateTo({ url: '/pages/targetSetting/targetSetting' }); },
  loadYouquPlan() { this.setData({ youquEnabled: checkin.isYouquPlanEnabled() }); },
  onYouquPlanChange(e) {
    const enabled = !!e.detail.value;
    checkin.setYouquPlanEnabled(enabled);
    this.setData({ youquEnabled: enabled });
  },
  loadListening() { this.setData({ listeningEnabled: checkin.isListeningEnabled() }); },
  onListeningChange(e) {
    const enabled = !!e.detail.value;
    checkin.setListeningEnabled(enabled);
    this.setData({ listeningEnabled: enabled });
  },
  loadRoute() {
    const rid = checkin.getCurrentRouteId();
    this.setData({ currentRouteName: ROUTES[rid] ? ROUTES[rid].name : '' });
  },
  goRoutePicker() { wx.navigateTo({ url: '/pages/routePicker/routePicker' }); },
  loadCurrentStage() {
    const saved = checkin.getCurrentStage();
    const routeStages = checkin.getCurrentRoute().stages || [];
    if (saved) {
      const routeStage = routeStages.find(s => s.stage_id === saved.id);
      const fullData = routeStage ? {
        id: routeStage.stage_id, name: routeStage.stage_name, targetPhase: routeStage.target_phase,
        vocabularyTarget: routeStage.vocabulary_target, timeInvestment: routeStage.time_investment
      } : saved;
      const index = routeStages.findIndex(s => s.stage_id === saved.id);
      this.setData({
        currentStageIndex: index >= 0 ? index : -1, currentStage: fullData, currentStageDisplay: fullData.name
      });
    } else {
      this.setData({ currentStageIndex: -1, currentStage: null, currentStageDisplay: '' });
    }
  },
  goStagePicker() { wx.navigateTo({ url: '/pages/stagePicker/stagePicker' }); },

  loadDevMemberState() {
    if (!this.data.showDevTools) return;
    cloudBackup.getEntitlement((ent) => {
      if (ent && ent.ok) this.setData({ devIsMember: !!ent.member });
      else console.warn('[devMember] 权益查询失败，开关态不可信');
    });
  },
  onDevMemberChange(e) {
    const on = !!(e.detail && e.detail.value);
    this.setData({ devIsMember: on });
    wx.showLoading({ title: '切换中...', mask: true });
    cloudBackup.devSetMember(on, (r) => {
      wx.hideLoading();
      if (!r || !r.ok) {
        this.setData({ devIsMember: !on });
        const code = (r && r.code) || 'UNKNOWN', msg = (r && r.message) || '未知错误';
        wx.showModal({ title: '切换失败', content: `${msg}\n\n错误码：${code}`, showCancel: false, confirmText: '知道了' });
        return;
      }
      if (!on && cloudBackup.isAutoBackupOn()) cloudBackup.setAutoBackupEnabled(false);
      toast(on ? '已切换为会员' : '已切换为非会员', 'success');
    });
  },
  onStressTest() {
    wx.showModal({
      title: '压力测试',
      content: '将生成模拟打卡数据（各阶段按官方时长目标累计，调整支线按试走量，每日15-60分钟，含缺卡日），会覆盖现有数据，是否继续？',
      confirmText: '生成',
      cancelText: '取消',
      confirmColor: '#07C160',
      success: (res) => {
        if (res.confirm) this.doStressTest();
      }
    });
  },

  doStressTest() {
    wx.showLoading({ title: '生成中...', mask: true });
    setTimeout(() => {
      try {
        const result = generateStressData((current, total, msg) => {
          wx.showLoading({ title: `${current}/${total}`, mask: true });
        });
        wx.hideLoading();
        let stageSummary = '';
        for (const name in result.stageStats) {
          const s = result.stageStats[name];
          stageSummary += `${name}: ${s.days}天 ${s.records}条 ${s.hours}h(目标${s.targetHours}h)\n`;
        }
        wx.showModal({
          title: '生成完成',
          content: `打卡: ${result.totalDays}天 / 跨度: ${result.spanDays}天\n总记录: ${result.totalRecords}条\n总时长: ${result.totalHours}h\n已读完: ${result.totalReadCounts}次\n\n${stageSummary}`,
          showCancel: false,
          confirmText: '确定'
        });
        this.loadCurrentStage();
        const app = getApp();
        if (app) app.globalData.checkinDirty = true;
      } catch (e) {
        wx.hideLoading();
        console.error('压力测试失败', e);
        wx.showModal({ title: '生成失败', content: e.message || '未知错误', showCancel: false });
      }
    }, 100);
  }
}));
