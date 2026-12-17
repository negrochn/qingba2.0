const { themedPage } = require('../../utils/page')
const share = require('../../utils/share.js');
const { getCurrentRouteId } = require('../../utils/checkin.js');
const backup = require('../../utils/backup.js');
const cloudBackup = require('../../utils/cloudBackup.js');

Page(themedPage({
  data: { fontClass: 'fs-normal', darkClass: 'dm-auto', routeId: 'regular', backupRemind: false, isMember: false },
  onShow() {
    this.setData({ routeId: getCurrentRouteId() });
    this.loadBackupRemind();
    this.refreshEntitlement();
  },
  refreshEntitlement() {
    const apply = (ent) => {
      if (ent && ent.ok) this.setData({ isMember: !!ent.member });
    };
    const cached = cloudBackup.getCachedEntitlement();
    if (cached) apply(cached);
    cloudBackup.getEntitlement(apply);
  },
  goRecords() { wx.navigateTo({ url: '/pages/records/records' }); },
  goMyStats() { wx.navigateTo({ url: '/pages/myStats/myStats' }); },
  goAbout() { wx.navigateTo({ url: '/pages/about/about' }); },
  goAboutBigloop() { wx.navigateTo({ url: '/pages/about-bigloop/about-bigloop' }); },
  goSettings() { wx.navigateTo({ url: '/pages/settings/settings' }); },
  loadBackupRemind() {
    try { this.setData({ backupRemind: backup.shouldRemind() }); } catch (e) {}
  },
  goDataBackup() { wx.navigateTo({ url: '/pages/dataBackup/dataBackup' }); },
  goMembership() { wx.navigateTo({ url: '/pages/membership/membership' }); },
  onShareAppMessage() { return share.appMessage('mine'); }
}));
