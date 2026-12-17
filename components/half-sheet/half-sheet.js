// 内容和底部按钮分槽，外部样式控制不同选择器的高度。
Component({
  options: { multipleSlots: true, styleIsolation: 'apply-shared' },
  properties: {
    show: { type: Boolean, value: false }, title: { type: String, value: '' },
    showClose: { type: Boolean, value: true }, maskClosable: { type: Boolean, value: true },
    fontClass: { type: String, value: '' }, darkClass: { type: String, value: '' },
    sheetClass: { type: String, value: '' }, footer: { type: Boolean, value: false }
  },
  data: { shown: false, hidden: true },
  observers: {
    show(v) {
      if (this._timer) { clearTimeout(this._timer); this._timer = null }
      if (v) {
        this.setData({ hidden: false }, () => {
          this._timer = setTimeout(() => {
            this._timer = null
            if (this.data.show) this.setData({ shown: true })
          }, 20)
        })
        return
      }
      this.setData({ shown: false })
      this._timer = setTimeout(() => {
        this._timer = null
        this.setData({ hidden: true })
      }, 260)
    }
  },
  lifetimes: {
    detached() {
      if (this._timer) { clearTimeout(this._timer); this._timer = null }
    }
  },
  methods: {
    noop() {},
    onMaskTap() {
      if (!this.data.maskClosable) return
      this.triggerEvent('close')
    },
    onClose() { this.triggerEvent('close') }
  }
})
