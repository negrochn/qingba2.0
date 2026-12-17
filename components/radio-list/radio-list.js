Component({
  properties: {
    items: { type: Array, value: [] }, value: { type: String, value: '' },
    emptyText: { type: String, value: '' }
  },
  methods: {
    onPick(e) {
      const { key, index } = e.currentTarget.dataset;
      this.triggerEvent('change', { key, index, item: this.data.items[index], });
    },
  },
});
