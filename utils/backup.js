const checkin = require('./checkin.js')
const storage = require('./storage.js')
const children = require('./children.js')
const customResources = require('./customResources.js')
const theme = require('./theme.js')
const docx = require('./docx.js')
const timeText = require('./timeText.js')
const decoBox = require('./decoBox.js')
const LAST_BACKUP_KEY = 'qingba_last_backup_time'
const REMINDER_DISMISS_KEY = 'qingba_backup_reminder_dismissed_at'
const GUIDE_SHOWN_KEY = 'qingba_backup_guide_shown'
const REMIND_MIN_RECORDS = 7, REMIND_INTERVAL_DAYS = 30
const DISMISS_COOLDOWN_DAYS = 30

// 文件与云端各自记录时间，取较新者。延迟加载云端模块以免循环依赖。
function getLastBackupInfo() {
  let cloudTs = 0
  try {
    const s = require('./cloudBackup.js').getCachedState()
    if (s && Number(s.updatedAt) > 0) cloudTs = Number(s.updatedAt)
  } catch (e) {}
  const local = Number(storage.get(LAST_BACKUP_KEY))
  if (cloudTs > 0 && cloudTs >= local) return { ts: cloudTs, source: 'cloud' }
  if (local > 0) return { ts: local, source: 'file' }
  return { ts: 0, source: '' }
}
function getLastBackupTime() { return getLastBackupInfo().ts }
function markBackedUp() { storage.set(LAST_BACKUP_KEY, Date.now()) }
function clearLastBackupIf(cloudTs) {
  const last = Number(storage.get(LAST_BACKUP_KEY))
  if (last > 0 && last === Number(cloudTs)) {
    try { storage.remove(LAST_BACKUP_KEY) } catch (e) {}
  }
}
function getLastBackupText() {
  const info = getLastBackupInfo()
  return info.ts ? timeText.formatSmart(info.ts) : ''
}
function getLastFileBackupText() {
  const local = Number(storage.get(LAST_BACKUP_KEY))
  return local > 0 ? timeText.formatSmart(local) : ''
}

function shouldRemind() { return getRemindText() !== '' }
function getRemindText() {
  let total = 0
  try { total = checkin.totalCountAll() } catch (e) { return '' }
  if (total < REMIND_MIN_RECORDS) return ''
  const last = getLastBackupTime()
  if (!last) return '还没有备份记录，建议尽快备份'
  const days = Math.floor((Date.now() - last) / 86400000)
  if (days < REMIND_INTERVAL_DAYS) return ''
  return `距上次备份已 ${days} 天，建议备份`
}
function shouldShowHomeTip() {
  if (!shouldRemind()) return false
  const dismissed = Number(storage.get(REMINDER_DISMISS_KEY)) || 0
  return Date.now() - dismissed >= DISMISS_COOLDOWN_DAYS * 86400000
}
function dismissReminder() { storage.set(REMINDER_DISMISS_KEY, Date.now()) }
function shouldShowGuide() {
  if (storage.get(GUIDE_SHOWN_KEY)) return false
  try { return checkin.totalCountAll() >= REMIND_MIN_RECORDS } catch (e) { return false }
}
function markGuideShown() { storage.set(GUIDE_SHOWN_KEY, true) }

// v3 导出全部孩子的两条路线和家庭设置，遍历结束必须恢复原来的当前孩子。
function collectBackupJson() {
  const data = {}
  const prevActiveId = children.getActiveChildId()
  const childrenOut = []
  try {
    children.getChildren().forEach((c) => {
      children.switchChild(c.id)
      const one = { name: c.name, color: c.color }
      const records = []
      for (const list of Object.values(checkin.getAll())) for (const rec of list) records.push(rec)
      if (records.length) one.checkin_records = records
      const readCounts = checkin.getReadCounts()
      if (Object.keys(readCounts).length) one.read_count_data = readCounts
      const resources = customResources.getAll()
      if (Object.keys(resources).length) one.custom_resources = resources
      const stagesMap = checkin.getCurrentStagesMap();
      if (stagesMap.regular || stagesMap.bigloop) one.current_stage_map = stagesMap;
      const stageDone = checkin.getCompletedStages();
      if (stageDone.length) one.stage_done = stageDone;
      one.current_route = checkin.getCurrentRouteId();
      if (checkin.isYouquPlanEnabled() === false) one.youqu_plan = false;
      one.target_mode = checkin.getTargetMode();
      const customTargets = checkin.getCustomTargets();
      if (Object.keys(customTargets).length) one.target_custom = customTargets;
      childrenOut.push(one);
    });
  } finally {
    children.switchChild(prevActiveId);
  }
  data.children = childrenOut;
  const remarks = storage.get(checkin.DEFAULT_REMARK_KEY);
  if (remarks) data.checkin_default_remark = remarks;
  data.listening_enabled = checkin.isListeningEnabled();
  data.font_level = theme.getFontLevel();
  const decoRecords = decoBox.allRecords();
  if (Object.keys(decoRecords).length) data.deco_records = decoRecords;
  data.__backup_meta = {
    version: '3.0', timestamp: Date.now(), date: new Date().toLocaleString('zh-CN'),
    storageFormat: 'multi_child', child_count: childrenOut.length
  };
  return JSON.stringify(data);
}

function generateBackupFile(callback) {
  try {
    const json = collectBackupJson(), now = new Date();
    const pad = (n) => String(n).padStart(2, '0');
    const fileName = `qingba_backup_${now.getFullYear()}${pad(now.getMonth() + 1)}${pad(now.getDate())}_${pad(now.getHours())}${pad(now.getMinutes())}${pad(now.getSeconds())}.docx`;
    const fs = wx.getFileSystemManager();
    try {
      const oldFiles = fs.readdirSync(wx.env.USER_DATA_PATH);
      oldFiles.forEach(f => {
        if (f.indexOf('qingba_backup_') === 0) {
          try { fs.unlinkSync(`${wx.env.USER_DATA_PATH}/${f}`) } catch (e) {}
        }
      });
    } catch (e) {}
    const filePath = `${wx.env.USER_DATA_PATH}/${fileName}`;
    fs.writeFileSync(filePath, docx.createDocx(json));
    if (typeof callback === 'function') callback(filePath, fileName);
  } catch (e) {
    console.error('备份失败', e);
    wx.showToast({ title: '备份失败', icon: 'none' });
  }
}

// 用户取消转发不计为备份。缺少分享能力时降级为打开文档。
function shareBackupFile(filePath, fileName) {
  if (typeof wx.shareFileMessage !== 'function') {
    openBackupFile(filePath);
    return;
  }
  wx.shareFileMessage({
    filePath,
    fileName,
    success: () => {
      markBackedUp();
      wx.showToast({ title: '已发送', icon: 'success' });
    },
    fail: (err) => {
      const msg = (err && err.errMsg) || '';
      if (msg.indexOf('cancel') >= 0) return;
      console.error('shareFileMessage fail，降级 openDocument', err);
      openBackupFile(filePath);
    }
  });
}
function openBackupFile(filePath) {
  if (!wx.openDocument) {
    wx.showToast({ title: '当前版本不支持打开文件', icon: 'none' });
    return;
  }
  wx.openDocument({
    filePath,
    fileType: 'docx',
    showMenu: true,
    success: () => { markBackedUp(); },
    fail: (err) => {
      console.error('openDocument fail', err);
      wx.showModal({ title: '打开失败', content: '无法打开备份文件，可尝试转发给好友。', showCancel: false, confirmText: '知道了' });
    }
  });
}

// 自生成的 DOCX 优先本地解析，其他压缩方式交给微信文件系统解压。
function readBackupFile(filePath, fileName, onText, onError) {
  wx.showLoading({ title: '读取中...' });
  const isDocx = docx.isDocxName(fileName)
  wx.getFileSystemManager().readFile({
    filePath,
    ...(isDocx ? {} : { encoding: 'utf8' }),
    success({ data }) {
      wx.hideLoading()
      if (!isDocx) return onText(data)
      let text = null
      try { text = docx.parseDocx(data) } catch (e) { console.error('docx 快速解析失败，尝试 unzip 兜底', e) }
      if (text !== null) onText(text)
      else _parseDocxViaUnzip(filePath, onText, onError)
    },
    fail(err) {
      wx.hideLoading()
      console.error('读取文件失败', err)
      wx.showToast({ title: '读取文件失败', icon: 'none' })
      if (typeof onError === 'function') onError()
    }
  })
}

function _parseDocxViaUnzip(filePath, onText, onError) {
  const fs = wx.getFileSystemManager();
  const dir = `${wx.env.USER_DATA_PATH}/backup_unzip`;
  try { fs.rmdirSync(dir, true); } catch (e) {  }
  fs.unzip({
    zipFilePath: filePath,
    targetPath: dir,
    success: () => {
      try {
        const xml = fs.readFileSync(`${dir}/word/document.xml`, 'utf8');
        onText(docx.docxXmlToText(xml));
      } catch (e) {
        console.error('unzip 兜底解析失败', e);
        _showDocxParseError();
        if (typeof onError === 'function') onError();
      } finally {
        try { fs.rmdirSync(dir, true); } catch (e2) {  }
      }
    },
    fail: (err) => {
      console.error('unzip 失败', err);
      _showDocxParseError();
      if (typeof onError === 'function') onError();
    }
  });
}
function _showDocxParseError() {
  wx.showModal({ title: '解析失败', content: '备份文件解析失败，请使用本小程序导出的、未修改过的备份文件。', showCancel: false });
}

function parseBackupText(text) {
  let data;
  try {
    data = JSON.parse(text);
  } catch (e) {
    wx.showModal({ title: '解析失败', content: 'JSON格式错误，请检查文件内容是否正确', showCancel: false });
    return { ok: false };
  }
  const isMulti = Array.isArray(data.children) && data.children.length > 0;
  const isV2 = !!(data.checkin_records && Array.isArray(data.checkin_records));
  if (!isMulti && !isV2) {
    wx.showToast({ title: '备份格式无效', icon: 'none' });
    return { ok: false };
  }
  return { ok: true, data, isMulti };
}
function summarizeBackup(data) {
  const isMulti = Array.isArray(data.children) && data.children.length > 0;
  const childCount = isMulti ? data.children.length : 1;
  const recordCount = isMulti
    ? data.children.reduce((n, c) => n + (Array.isArray(c.checkin_records) ? c.checkin_records.length : 0), 0)
    : (Array.isArray(data.checkin_records) ? data.checkin_records.length : 0);
  return { childCount, recordCount };
}
function buildChildPickItems() {
  const list = children.getChildren(), activeId = children.getActiveChildId();
  return {
    activeId,
    items: list.map(c => ({
      id: c.id, name: c.name, initial: String(c.name || '').trim().charAt(0) || '·', color: c.color,
      active: c.id === activeId
    }))
  };
}

function startImportFlow(mode, hooks) {
  wx.chooseMessageFile({
    count: 1,
    type: 'file',
    extension: ['txt', 'json', 'docx'],
    success: (res) => {
      const file = res.tempFiles[0];
      if (!file) {
        wx.showToast({ title: '未选择文件', icon: 'none' });
        if (hooks.onDone) hooks.onDone({ ok: false });
        return;
      }
      readBackupFile(file.path, file.name, (text) => { _confirmAndImport(text, mode, hooks); }, () => {
        if (hooks.onDone) hooks.onDone({ ok: false });
      });
    },
    fail: (err) => {
      if (err && err.errMsg && err.errMsg.indexOf('cancel') >= 0) return;
      wx.showToast({ title: '未选择文件', icon: 'none' });
      if (hooks.onDone) hooks.onDone({ ok: false });
    }
  });
}

// v3 按孩子名字恢复，v2 单孩快照需先选择目标孩子。
function _confirmAndImport(text, mode, hooks) {
  const parsed = parseBackupText(text);
  if (!parsed.ok) {
    if (hooks.onDone) hooks.onDone({ ok: false });
    return;
  }
  const data = parsed.data;
  const modeText = mode === 'merge' ? '合并式导入' : '覆盖式导入';
  if (parsed.isMulti) {
    const { childCount, recordCount } = summarizeBackup(data);
    wx.showModal({
      title: '确认导入',
      content: `备份包含 ${childCount} 个孩子、${recordCount} 条打卡记录，${modeText}，是否继续？`,
      confirmText: '导入',
      cancelText: '取消',
      confirmColor: '#07C160',
      success: (modalRes) => {
        if (modalRes.confirm) {
          const skipped = importAllChildren(data.children, mode, data);
          if (hooks.onDone) hooks.onDone({ ok: true, skipped });
        }
      }
    });
    return;
  }
  const pick = buildChildPickItems();
  if (hooks.onNeedPickChild) hooks.onNeedPickChild({ data, items: pick.items, activeId: pick.activeId });
}

function importFromText(text, mode, hooks) { _confirmAndImport(text, mode, hooks) }
function confirmImportToChild(pendingData, mode, targetId, hooks) {
  if (!pendingData || !targetId) return;
  importToChild(pendingData, mode, targetId);
  const hit = children.getChildren().find(c => c.id === targetId);
  wx.showToast({ title: `已导入到${hit ? hit.name : '所选孩子'}`, icon: 'success' });
  if (hooks && hooks.onDone) hooks.onDone({ ok: true });
}

// 覆盖模式只在成功导入至少一个孩子后才移除快照之外的孩子。
function importAllChildren(childrenArr, mode, rawData) {
  wx.showLoading({ title: '导入中...' });
  const prevActiveId = children.getActiveChildId();
  let skipped = 0, imported = 0;
  try {
    childrenArr.forEach((c) => {
      if (!c || !c.name) { skipped++; return; }
      let hit = children.getChildren().find(x => x.name === c.name);
      if (!hit) {
        const res = children.addChild(c.name);
        if (!res.ok) { skipped++; return; }
        hit = res.child;
      }
      children.switchChild(hit.id);
      _applyChildData(c, mode);
      imported++;
    });
    if (mode === 'overwrite' && imported > 0) {
      const keep = new Set(childrenArr.filter(c => c && c.name).map(c => String(c.name)));
      for (const child of children.getChildren()) if (!keep.has(child.name)) children.removeChild(child.id);
    }
    if (rawData) _applyGlobalData(rawData, mode);
  } finally {
    if (prevActiveId && children.getChildren().some(x => x.id === prevActiveId)) {
      children.switchChild(prevActiveId);
    }
  }
  wx.hideLoading();
  wx.showToast({ title: skipped > 0 ? `导入成功（${skipped} 个孩子跳过）` : '导入成功', icon: skipped > 0 ? 'none' : 'success' });
  return skipped;
}

function importToChild(data, mode, targetId) {
  const prevActiveId = children.getActiveChildId();
  children.switchChild(targetId);
  try {
    _applyChildData(data, mode);
    _applyGlobalData(data, mode);
  } finally {
    if (prevActiveId !== targetId) children.switchChild(prevActiveId);
  }
}
function recordDay(record) {
  if (typeof record.day === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(record.day)) return record.day
  const ts = Number(record.timestamp), d = new Date(ts)
  return ts > 0 && !isNaN(d.getTime()) ? checkin.todayStr(d) : ''
}

// 合并时本地优先，逐日按 ID 去重，旧记录没有 ID 时用日期、时间戳和资源名。
function importRecords(records, merge) {
  const grouped = {}
  if (merge) {
    const local = checkin.getAll()
    for (const day in local) {
      if (Array.isArray(local[day]) && local[day].length) grouped[day] = local[day].slice()
    }
  }
  for (const record of records) {
    if (!record || typeof record !== 'object') continue
    const day = recordDay(record)
    if (!day) continue
    if (!grouped[day]) grouped[day] = []
    grouped[day].push(record)
  }
  if (merge) {
    for (const day in grouped) {
      const seen = new Set()
      grouped[day] = grouped[day].filter(c => {
        if (!c) return true
        const key = c.id || (c.day + '_' + c.timestamp + '_' + c.resourceName)
        if (seen.has(key)) return false
        seen.add(key)
        return true
      }).sort((a, b) => (a.timestamp || 0) - (b.timestamp || 0))
    }
  }
  checkin.saveAll(grouped, 'import')
}

function _applyChildData(data, mode = 'overwrite') {
  const merge = mode === 'merge'
  if (data.checkin_records) importRecords(data.checkin_records, merge)
  if (data.read_count_data) {
    const counts = merge ? { ...checkin.getReadCounts() } : data.read_count_data
    if (merge) {
      for (const key in data.read_count_data) counts[key] = (counts[key] || 0) + (data.read_count_data[key] || 0)
    }
    checkin.replaceReadCounts(counts)
  }
  if (data.custom_resources) {
    if (merge) customResources.mergeAll(data.custom_resources)
    else customResources.replaceAll(data.custom_resources)
  }
  checkin.migrateResourceKeysToId(true)
  if (data.current_stage_map) checkin.restoreCurrentStages(data.current_stage_map)
  else if (data.current_stage) checkin.setCurrentStage(data.current_stage)
  if (['regular', 'bigloop'].includes(data.current_route)) checkin.setCurrentRouteId(data.current_route)
  if (Array.isArray(data.stage_done)) {
    const done = merge ? [...new Set([...checkin.getCompletedStages(), ...data.stage_done])] : data.stage_done
    checkin.setCompletedStages(done)
  }
  if (typeof data.youqu_plan === 'boolean') checkin.setYouquPlanEnabled(data.youqu_plan)
  if (['lower', 'upper'].includes(data.target_mode)) checkin.setTargetMode(data.target_mode)
  if (data.target_custom && typeof data.target_custom === 'object') checkin.replaceCustomTargets(data.target_custom)
}
function _applyGlobalData(data, mode) {
  if (data.checkin_default_remark) storage.set(checkin.DEFAULT_REMARK_KEY, data.checkin_default_remark);
  if (typeof data.listening_enabled === 'boolean') checkin.setListeningEnabled(data.listening_enabled);
  if (data.deco_records) decoBox.restoreRecords(data.deco_records, mode);
}

module.exports = {
  getLastBackupTime, getLastBackupInfo, markBackedUp, clearLastBackupIf, getLastBackupText,
  getLastFileBackupText, shouldRemind, getRemindText, shouldShowHomeTip, dismissReminder, shouldShowGuide,
  markGuideShown, generateBackupFile, shareBackupFile, openBackupFile, startImportFlow, importFromText,
  collectBackupJson, confirmImportToChild
}
