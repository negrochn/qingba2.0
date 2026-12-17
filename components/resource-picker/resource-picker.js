const resources = require('../../utils/resources.js')

Component({
  properties: {
    show: { type: Boolean, value: false }, stageId: { type: String, value: '' },
    value: { type: String, value: '' }, fontClass: { type: String, value: '' },
    darkClass: { type: String, value: '' }
  },
  data: { groups: [], activeGroupKey: '', items: [], sheetSizeClass: '' },
  lifetimes: {
    attached() { this._load() }
  },
  observers: {
    show(v) {
      if (v) this._load()
    },
    stageId() { this._load() }
  },
  methods: {
    _applySheetSize() {
      const n = (this.data.groups || []).length
      const cls = n >= 9 ? 'h9' : (n >= 8 ? 'h8' : '')
      if (cls !== this.data.sheetSizeClass) this.setData({ sheetSizeClass: cls })
    },
    _load() {
      const stageId = this.data.stageId
      const map = resources.getStageResources(stageId) || {}
      const groupKeys = resources.getStageGroupKeys(stageId) || []
      const groups = groupKeys.filter(k => (map[k] || []).length > 0)
        .map(k => ({ key: k, label: resources.getGroupLabel(k) }))
      const all = []
      groups.forEach(g => {
        const list = map[g.key] || []
        list.forEach(it => {
          all.push({ id: it.id, name: it.name, custom: !!it.custom, groupKey: g.key, groupLabel: g.label })
        })
      })
      this._all = all
      let activeGroupKey = ''
      if (this.data.value) {
        const hit = all.find(it => it.id === this.data.value)
        if (hit) activeGroupKey = hit.groupKey
      }
      if (!activeGroupKey && this._lastGroupKey) {
        const hitG = groups.find(g => g.key === this._lastGroupKey)
        if (hitG) activeGroupKey = hitG.key
      }
      if (!activeGroupKey) activeGroupKey = groups.length ? groups[0].key : ''
      this.setData({ groups, activeGroupKey })
      this._refreshItems()
      this._applySheetSize()
    },
    _refreshItems() { this.setData({ items: this._all.filter(it => it.groupKey === this.data.activeGroupKey) }) },
    onSwitchGroup(e) {
      const key = e.currentTarget.dataset.key
      if (!key || key === this.data.activeGroupKey) return
      this._lastGroupKey = key
      this.setData({ activeGroupKey: key })
      this._refreshItems()
    },
    onPickItem(e) {
      const id = e.currentTarget.dataset.id
      const hit = (this.data.items || []).find(it => it.id === id)
      if (!hit) return
      this._lastGroupKey = hit.groupKey
      this.triggerEvent('change', {
        resourceId: hit.id, resourceName: hit.name, groupKey: hit.groupKey, groupLabel: hit.groupLabel,
        custom: !!hit.custom
      })
    },
    onCancel() { this.triggerEvent('close') }
  }
})
