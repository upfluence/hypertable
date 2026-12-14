import Component from '@ember/component';
import { action, observer, computed } from '@ember/object';
import { debounce } from '@ember/runloop';
import { isEmpty } from '@ember/utils';

import FiltersRendererMixin from '@upfluence/hypertable/mixins/filters-renderer';

export default Component.extend(FiltersRendererMixin, {
  _searchQuery: null,

  orderingOptions: computed('column.orderKey', function () {
    return [
      { label: 'A — Z', value: `${this.column.orderKey}:asc` },
      { label: 'Z — A', value: `${this.column.orderKey}:desc` }
    ];
  }),

  existenceFilters: {
    'With Value': 'with',
    'Without Value': 'without'
  },

  currentExistenceFilter: computed('column.filters.[]', '_searchQuery', function () {
    let _existenceFilter = this.column.filters.find((filter) => filter.key === 'existence');

    if (_existenceFilter) {
      return _existenceFilter.value;
    }

    return this._searchQuery ? 'with' : null;
  }),

  _addSearchFilter() {
    if (!(this._searchQuery !== null)) {
      return;
    }

    this.column.set(
      'filters',
      isEmpty(this._searchQuery) ? [] : [{ key: this.searchKey || 'value', value: this._searchQuery }]
    );
    this.manager.hooks.onColumnsChange('columns:change');
  },

  _searchQueryObserver: observer('_searchQuery', function () {
    debounce(this, this._addSearchFilter, 1000);
  }),

  init() {
    this._super();

    const searchTerm = this.column.filters.find((filter) => filter.key === (this.searchKey || 'value'));
    this.set('_searchQuery', searchTerm?.value);
  },

  orderingOptionChanged: action(function (value) {
    this.manager.updateOrdering(this.column, value);
  }),

  existenceFilterChanged: action(function (value) {
    this.set('currentExistenceFilter', value);

    this.column.set('filters', [{ key: 'existence', value }]);
    this.manager.hooks.onColumnsChange('columns:change');
  }),

  _resetFilters() {
    this._super();
    this.manager.updateOrdering(this.column, null);
    this.set('_searchQuery', null);
  }
});
