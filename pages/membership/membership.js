const { themedPage, toast } = require('../../utils/page')
const cloudBackup = require('../../utils/cloudBackup.js');

Page(themedPage({
  data: {
    fontClass: 'fs-normal', darkClass: 'dm-auto', entReady: false, isMember: false, redeemVisible: false,
    redeemCode: '', guideVisible: false
  },
  onShow() { this.refreshEntitlement(); },
  refreshEntitlement() {
    const apply = (ent) => {
      if (ent && ent.ok) this.setData({ isMember: !!ent.member, entReady: true });
    };
    const cached = cloudBackup.getCachedEntitlement();
    if (cached) apply(cached);
    cloudBackup.getEntitlement(apply);
  },
  goBuy() {
    if (this.data.isMember || this._payBusy) return;
    this._payBusy = true;
    cloudBackup.purchaseLifetime({
      onDone: () => {
        this._payBusy = false;
        this.refreshEntitlement();
        this.maybeShowAutoGuide();
      }
    });
  },
  maybeShowAutoGuide() {
    if (cloudBackup.shouldPromptAutoBackup()) this.setData({ guideVisible: true });
  },
  closeAutoGuide() { this.setData({ guideVisible: false }); },

  confirmAutoGuide() {
    this.setData({ guideVisible: false });
    cloudBackup.setAutoBackupEnabled(true);
    cloudBackup.startAutoBackup();
    toast('已开启自动备份', 'success');
  },
  skipAutoGuide() {
    this.setData({ guideVisible: false });
    cloudBackup.setAutoBackupEnabled(false);
  },
  onRedeemCode() { this.setData({ redeemVisible: true }); },
  closeRedeem() { this.setData({ redeemVisible: false, redeemCode: '' }); },
  onRedeemInput(e) { this.setData({ redeemCode: e.detail.value }); },
  confirmRedeem() {
    const code = (this.data.redeemCode || '').trim();
    if (!code) return toast('请输入邀请码')
    if (this._redeemBusy) return;
    this._redeemBusy = true;
    cloudBackup.redeemCode(code, {
      onDone: (result) => {
        this._redeemBusy = false;
        if (result && result.ok) {
          this.setData({ redeemVisible: false, redeemCode: '' });
          this.refreshEntitlement();
          this.maybeShowAutoGuide();
        }
      }
    });
  }
}));
