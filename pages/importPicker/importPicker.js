const { themedPage, returnSelection } = require('../../utils/page')

Page(themedPage({
  data: {
    modes: [
      { key: 'overwrite', label: '覆盖式导入', desc: '用备份数据完整替换现有数据' },
      { key: 'merge', label: '合并式导入', desc: '将备份数据合并到现有数据，保留已有内容' }
    ],
    selectedKey: ''
  },
  onPick(e) {
    returnSelection(this, 'startImport', e.detail.key)
  }
}))
