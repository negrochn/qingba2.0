const theme = require('./utils/theme.js')
const checkin = require('./utils/checkin.js')
const children = require('./utils/children.js')
const cloudBackup = require('./utils/cloudBackup.js')

App({
  onLaunch() {
    try {
      const mpEnv = wx.getAccountInfoSync().miniProgram.envVersion
      if (mpEnv === 'develop' || mpEnv === 'trial') console.log('[庆爸] 测试侧运行（' + mpEnv + '）：本地/云端数据均已与正式版隔离')
    } catch (e) {}
    try { if (wx.cloud) wx.cloud.init({ traceUser: false }) } catch (e) { console.error('云开发初始化失败', e) }
    try { children.ensureInit() } catch (e) { console.error('孩子列表初始化失败', e) }
    try { checkin.migrateLegacyData() } catch (e) { console.error('多孩数据迁移失败', e) }
    try { checkin.migrateResourceKeysToId() } catch (e) { console.error('资源 key 迁移失败', e) }
    try { cloudBackup.warmupEntitlement() } catch (e) {}
    this.initUpdateManager()
  },
  onHide() {
    try { cloudBackup.flushAutoBackupOnHide() } catch (e) {}
  },
  initUpdateManager() {
    if (!wx.canIUse('getUpdateManager')) return
    const updateManager = wx.getUpdateManager()
    updateManager.onUpdateReady(() => {
      wx.showModal({
        title: '版本更新',
        content: '新版本已就绪，重启应用后即可使用，不会清除任何数据',
        showCancel: false,
        confirmText: '立即更新',
        success(res) {
          if (res.confirm) updateManager.applyUpdate()
        }
      })
    })
    updateManager.onUpdateFailed(() => {
      wx.showModal({ title: '更新提示', content: '新版本下载失败，请检查网络后重新打开小程序', showCancel: false })
    })
  },

  applyFontLevel(page) {
    if (page && typeof page.setData === 'function') {
      page.setData({ fontClass: theme.getFontClass(), darkClass: theme.getDarkClass() })
    }
  },
  globalData: { scrollToCurrentStage: false }
})
