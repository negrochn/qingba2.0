const { themedPage } = require('../../utils/page')
const checkin = require('../../utils/checkin.js');
const { ROUTES } = require('../../utils/data.js');

Page(themedPage({
  data: { items: [], selectedId: '' },
  onLoad() {
    this.setData({
      items: Object.keys(ROUTES).map(id => ({
        key: id,
        label: ROUTES[id].name,
        desc: id === 'bigloop'
          ? `共 ${(ROUTES[id].stages || []).length} 个阶段 · 以牛津树分级为主线`
          : `共 ${(ROUTES[id].stages || []).length} 个阶段`
      })),
      selectedId: checkin.getCurrentRouteId()
    });
  },
  onPick(e) {
    const key = e.detail.key;
    if (!ROUTES[key] || key === checkin.getCurrentRouteId()) return;
    checkin.setCurrentRouteId(key);
    this.setData({ selectedId: key });
    wx.showToast({ title: `已切换至${ROUTES[key].name}，打卡与统计将展示该路线数据`, icon: 'none', duration: 2500 });
    wx.navigateBack();
  }
}));
