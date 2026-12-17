const { themedPage, toast } = require('../../utils/page')
const backup = require('../../utils/backup.js');
const cloudBackup = require('../../utils/cloudBackup.js');
const checkin = require('../../utils/checkin.js');

Page(themedPage({
  data: {
    fontClass: 'fs-normal', darkClass: 'dm-auto', backupTitle: '', backupDesc: '', lastBackupMeta: '',
    remindText: '', cloudStateText: '', cloudTimeText: '', cloudSizeText: '', fileBackupText: '',
    hasCloud: false, cloudEntText: '', isMember: false, autoBackupOn: false, unlockVisible: false,
    unlockRiskText: '', adLeftText: '', importPickVisible: false, importPickItems: [],
    importPickSelectedId: ''
  },
  onLoad() {
    this._importMode = 'overwrite';
    this._pendingImport = null;
  },
  onShow() {
    this.refreshBackupState();
    this.refreshCloudState();
    this.refreshCloudEntitlement();
    this.setData({ autoBackupOn: cloudBackup.isAutoBackupOn() });
  },
  refreshBackupState() {
    const info = backup.getLastBackupInfo();
    const lastBackupText = backup.getLastBackupText();
    const srcLabel = info.source === 'cloud' ? '云端' : (info.source === 'file' ? '文件' : '');
    const hasCloud = !!cloudBackup.getStateText();
    let backupTitle = '数据保存在本机';
    let backupDesc = '打卡记录、孩子资料与自定义资源都保存在手机微信的本地存储中。移除小程序、清理微信存储空间或更换手机都会导致数据丢失且无法找回，建议开启「立即备份」，或定期导出备份文件。';
    if (hasCloud) {
      backupTitle = '数据已有云端快照';
      backupDesc = '';
    } else if (info.source === 'file') {
      backupTitle = '数据已导出备份';
      backupDesc = '导出过备份文件，但聊天里的文件会过期或被清理，换手机需手动「从文件恢复」。建议同时备份到云端，换机可恢复且不受聊天记录影响。';
    }
    this.setData({
      backupTitle, backupDesc,
      lastBackupMeta: lastBackupText ? `上次备份：${srcLabel} · ${lastBackupText}` : '上次备份：从未备份',
      fileBackupText: backup.getLastFileBackupText(), remindText: backup.getRemindText()
    });
  },
  onBackup() { backup.generateBackupFile((filePath, fileName) => { backup.shareBackupFile(filePath, fileName); }); },

  refreshCloudState() {
    const apply = () => {
      const cloudStateText = cloudBackup.getStateText();
      this.setData({
        cloudStateText, cloudTimeText: cloudBackup.getStateTime(), cloudSizeText: cloudBackup.getStateSize(),
        hasCloud: !!cloudStateText
      });
      this.refreshBackupState();
    };
    apply();
    cloudBackup.refreshCloudState(apply);
  },
  refreshCloudEntitlement() {
    const apply = (ent) => {
      let text = '', adLeftText = '';
      if (ent && ent.ok) {
        if (ent.member) text = '暂无快照 · 会员不限次备份';
        else if (ent.credits > 0) text = '暂无快照 · 还可免费备份 ' + ent.credits + ' 次';
        else text = '暂无快照 · 看短视频解锁备份，会员不限次';
        if (!ent.member && ent.credits <= 0 && ent.dailyLimit > 0) {
          const left = Math.max(0, ent.dailyLimit - (ent.dailyEarned | 0));
          if (left > 0) adLeftText = '今日还可看 ' + left + ' 次视频免费解锁';
        }
      }
      this.setData({ cloudEntText: text, isMember: !!(ent && ent.ok && ent.member), adLeftText });
    };
    const cached = cloudBackup.getCachedEntitlement();
    if (cached) apply(cached);
    cloudBackup.getEntitlement(apply);
  },
  goMembership() { wx.navigateTo({ url: '/pages/membership/membership' }); },

  onToggleAutoBackup(e) {
    const on = !!(e.detail && e.detail.value);
    cloudBackup.setAutoBackupEnabled(on);
    this.setData({ autoBackupOn: on });
    if (on) {
      cloudBackup.startAutoBackup();
      toast('已开启', 'success');
    }
  },
  onNeedUnlock(handle, info) {
    this._unlockHandle = handle;
    this.setData({ unlockVisible: true, unlockRiskText: (info && info.riskText) || '' });
  },
  unlockByAd() {
    this.setData({ unlockVisible: false });
    const handle = this._unlockHandle;
    this._unlockHandle = null;
    if (handle) handle('ad');
  },
  unlockByBuy() {
    this.setData({ unlockVisible: false });
    const handle = this._unlockHandle;
    this._unlockHandle = null;
    if (handle) handle('buy');
    this.goMembership();
  },
  cancelUnlock() { this.closeUnlock(); },
  closeUnlock() {
    this.setData({ unlockVisible: false });
    const handle = this._unlockHandle;
    this._unlockHandle = null;
    if (handle) handle('cancel');
  },

  onCloudBackup() {
    if (this._cloudBusy) return;
    this._cloudBusy = true;
    cloudBackup.uploadToCloud({
      onNeedUnlock: (handle, info) => this.onNeedUnlock(handle, info),
      onDone: () => {
        this._cloudBusy = false;
        const cloudStateText = cloudBackup.getStateText();
        this.setData({
          cloudStateText, cloudTimeText: cloudBackup.getStateTime(), cloudSizeText: cloudBackup.getStateSize(),
          hasCloud: !!cloudStateText
        });
        this.refreshBackupState();
        this.refreshCloudEntitlement();
      }
    });
  },
  onCloudRestore() {
    if (this._cloudBusy) return;
    this._cloudBusy = true;
    cloudBackup.restoreFromCloud({
      onDone: (result) => {
        this._cloudBusy = false;
        if (result && result.ok) this.refreshBackupState();
      }
    });
  },
  onDeleteCloud() {
    if (this._cloudBusy) return;
    this._cloudBusy = true;
    cloudBackup.deleteFromCloud({
      onDone: (result) => {
        this._cloudBusy = false;
        if (result && result.ok) {
          this.setData({ cloudStateText: '', cloudTimeText: '', cloudSizeText: '', hasCloud: false });
          this.refreshBackupState();
        }
      }
    });
  },
  goImportPicker() { wx.navigateTo({ url: '/pages/importPicker/importPicker' }); },

  startImport(mode) {
    this._importMode = mode === 'merge' ? 'merge' : 'overwrite';
    backup.startImportFlow(this._importMode, {
      onNeedPickChild: ({ data, items, activeId }) => {
        this._pendingImport = data;
        this.setData({ importPickVisible: true, importPickSelectedId: activeId, importPickItems: items });
      },
      onDone: () => { this._pendingImport = null; }
    });
  },
  onImportPickChild(e) {
    const id = e.currentTarget.dataset.id;
    this.setData({
      importPickSelectedId: id,
      importPickItems: this.data.importPickItems.map(it => ({...it, active: it.id === id }))
    });
  },
  closeImportPick() {
    this.setData({ importPickVisible: false });
    this._pendingImport = null;
  },
  confirmImportPick() {
    const targetId = this.data.importPickSelectedId;
    if (!this._pendingImport || !targetId) return;
    backup.confirmImportToChild(this._pendingImport, this._importMode, targetId, {
      onDone: () => {
        this.setData({ importPickVisible: false });
        this._pendingImport = null;
      }
    });
  },
  goClearPicker() { wx.navigateTo({ url: '/pages/clearPicker/clearPicker' }); },

  startClear(opt) {
    if (!opt) return;
    const cloudNote = '\n云端备份不会被清空，清空后可通过「从云端恢复」找回；如需彻底删除请用「删除云备份」。';
    const content = (opt.key === 'route'
      ? `将清空${opt.label}的打卡记录、已读次数与练习进度（另一条路线与自定义资源不受影响），此操作不可恢复，是否继续？`
      : `将清空「${opt.label}」的打卡记录与练习进度（自定义资源保留），此操作不可恢复，是否继续？`) + cloudNote;
    wx.showModal({
      title: '确认清空',
      content,
      confirmText: '清空',
      cancelText: '取消',
      confirmColor: '#e74c3c',
      success: (res) => {
        if (res.confirm) this.doClear(opt.key);
      }
    });
  },

  // 清空仅作用于当前孩子的本条路线。取消自动上传，保留已有云端快照。
  doClear(scope) {
    wx.showLoading({ title: '清除中...' });
    setTimeout(() => {
      try {
        if (scope === 'route') {
          const stages = checkin.getCurrentRoute().stages || [];
          let removedTotal = 0;
          stages.forEach(s => { removedTotal += checkin.clearCheckinsByStage(s.stage_id); });
          checkin.clearCurrentStage();
          if (!removedTotal) {
            wx.hideLoading();
            toast('该范围暂无数据');
            return;
          }
        } else {
          const removed = checkin.clearCheckinsByStage(scope);
          if (!removed) {
            wx.hideLoading();
            toast('该范围暂无数据');
            return;
          }
        }
        wx.hideLoading();
        cloudBackup.suspendAutoBackup();
        this.refreshBackupState();
        toast('已清空', 'success');
      } catch (e) {
        wx.hideLoading();
        toast('清除失败');
      }
    }, 300);
  }
}));
