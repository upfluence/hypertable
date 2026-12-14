import Component from '@ember/component';
import { action, computed, observer, set } from '@ember/object';
import { alias, and, filterBy } from '@ember/object/computed';
import { debounce, later, once, scheduleOnce } from '@ember/runloop';
import { compare, isEmpty, typeOf } from '@ember/utils';

export default Component.extend({
  classNames: ['hypertable-container'],

  searchComponent: null,
  contextualActions: null,
  footer: null,
  bottomReachedOffset: 0,

  /*
   * Table States
   * ============
   *
   * Various states in which the datatable can be.
   *
   */
  loadingData: false,
  loadingMore: false,

  _allRowsSelected: false,
  _availableFieldsKeyword: '',
  _activeFieldCategory: null,
  _hypertableInstanceID: null,

  _resizeListener: null,
  _scrollListener: null,

  _firstColumn: computed('_columns.[]', function () {
    return this._columns?.[0];
  }),

  _searchQuery: computed('_firstColumn.filters.{[],@each.value}', {
    get: function () {
      if (isEmpty(this._columns)) return;

      let searchTerm = this._firstColumn.filters.find((filter) => filter.key === 'value');

      return searchTerm ? searchTerm.value : null;
    },
    set: function (k, v) {
      this._firstColumn.set('filters', isEmpty(v) ? [] : [{ key: 'value', value: v }]);
      debounce(this, this._doSearch, 1000);
      return v;
    }
  }),

  _doSearch: function () {
    if (this.manager.hooks.onSearchQueryChange && this._searchQuery !== null) {
      this.manager.hooks.onSearchQueryChange(this._searchQuery);
    }
  },

  _loadingCollection: new Array(20),
  _collection: alias('manager.data'),
  _columns: alias('manager.columns'),
  _fieldCategories: computed('manager.fieldCategories', function () {
    return [...this.manager.fieldCategories].sort((a, b) => compare(a.label, b.label));
  }),

  metaObserver: observer('meta.total', function () {
    this.manager.set('meta', this.meta);
  }),

  _selectedItems: filterBy('_collection', 'selected', true),
  _selectedCount: computed(
    'manager.{_allRowsSelected,excludedItems.length,meta.total}',
    '_selectedItems.length',
    function () {
      return this.manager._allRowsSelected
        ? this.manager.meta.total - this.manager.excludedItems.length
        : this._selectedItems.length;
    }
  ),

  _selectedCountObserver: observer('_selectedCount', function () {
    this.manager.set('_selectedCount', this._selectedCount);
  }),

  _hoveredItems: filterBy('_collection', 'hovered', true),

  _footerType: computed('footer', function () {
    return typeOf(this.footer);
  }),

  _searchComponentType: computed('searchComponent', function () {
    return typeOf(this.searchComponent);
  }),

  _orderedFilteredClusters: computed('manager.fields', '_availableFieldsKeyword', '_activeFieldCategory', function () {
    let _keyword = this._availableFieldsKeyword.toLowerCase();

    let fields = this.manager.fields.filter((x) => {
      const hasKeyword =
        !this._availableFieldsKeyword ||
        (x.name || '').toLowerCase().indexOf(_keyword) >= 0 ||
        (x.title || '').toLowerCase().indexOf(_keyword) >= 0;
      const hasActiveGroup = !this._activeFieldCategory || x.categories.indexOf(this._activeFieldCategory) >= 0;
      const isToggleable = x.toggleable === true;

      return hasKeyword && hasActiveGroup && isToggleable;
    });

    return this.groupByClusteringKey(fields);
  }),

  _loadingMore: and('manager.hooks.onBottomReached', 'loadingMore'),

  _setAllRowSelected(value) {
    this.manager.set('_allRowsSelected', value);
  },

  _allRowSelectedManager(value) {
    this._setAllRowSelected(value);

    this._collection.forEach((item) => set(item, 'selected', value));

    this.manager.set('excludedItems', []);
  },

  _selectedItemsChanged: observer('_selectedItems', function () {
    if (!this.contextualActions) {
      return;
    }

    let ca = document.querySelector('.contextual-actions');

    if (ca) {
      if (this._selectedItems.length > 0) {
        ca.classList.remove('contextual-actions--no-animation');
        ca.classList.add('contextual-actions--visible');
      } else {
        ca.classList.remove('contextual-actions--visible');
        ca.classList.add('contextual-actions--hidden');
      }
    }
  }),

  _resizeInnerTable() {
    this.set('_innerTableHeight', window.innerHeight - this._innerTable.offsetTop - 10);

    if (this.footer) {
      this.set('_innerTableHeight', this._innerTableHeight - (20 + 80)); // Footer Height + Margin
    }

    this._innerTable.setAttribute('style', `height: ${this._innerTableHeight}px !important;`);
  },

  groupByClusteringKey(fields) {
    const map = new Map();

    fields.forEach((field) => {
      const cluster = map.get(field.clustering_key);

      if (!cluster) {
        map.set(field.clustering_key, [field]);
      } else {
        cluster.push(field);
      }
    });

    return map;
  },

  init() {
    this._super();

    this.set('_hypertableInstanceID', crypto.randomUUID());

    if (!this.disableAutoResize) {
      this._resizeListener = this._resizeInnerTable.bind(this);
      window.addEventListener('resize', this._resizeListener);
    }

    // eslint-disable-next-line ember/no-incorrect-calls-with-inline-anonymous-functions
    scheduleOnce('afterRender', this, () => {
      const table = document.querySelector('.hypertable__table');
      this._scrollListener = function () {
        if (table.scrollLeft === table.scrollWidth - table.clientWidth) {
          this.manager.set('isScrollable', false);
        } else if (!this.manager.isScrollable) {
          this.manager.set('isScrollable', true);
        }
      }.bind(this);
      table.addEventListener('scroll', this._scrollListener);
      this.manager.refreshScrollableStatus();
      this.manager.set('meta', this.meta);
      if (this._selectedCount > 0) {
        this.manager.set('_selectAllChecked', true);
      }
    });
  },

  didRender() {
    this._super();

    // eslint-disable-next-line ember/no-incorrect-calls-with-inline-anonymous-functions
    once(() => {
      this.set('_innerTable', document.querySelector('.hypertable__table'));
      if (!this.disableAutoResize) {
        this._resizeInnerTable();
      }
    });
  },

  willDestroyElement() {
    this._super(...arguments);
    const table = document.querySelector('.hypertable__table');

    window.removeEventListener('resize', this._resizeListener);
    table.removeEventListener('scroll', this._scrollListener);
  },

  clearSearch: action(function () {
    this._searchQuery = '';
    this._doSearch();
  }),

  scrollToEmptyState: action(function (element) {
    element?.scrollIntoView({ inline: 'center' });
  }),

  reorderColumns: action(function (itemModels) {
    let _cs = [this._columns[0]].concat(itemModels);
    let hasSameOrder =
      compare(
        _cs.map((column) => column.key),
        this.manager.columns.map((column) => column.key)
      ) === 0;

    if (hasSameOrder) {
      return;
    }

    this.manager.updateColumns(_cs);

    if (this.manager.hooks.onColumnsChange) {
      this.manager.hooks.onColumnsChange('columns:reorder');
    }
  }),

  openAvailableFields: action(function (event) {
    event.stopPropagation();

    if (this.manager.tetherOn) {
      this.manager.destroyTetherInstance();
    }
    this.manager.toggleProperty('availableFieldsPanel');
    this.manager.set('availableTableViews', false);

    later(
      this,
      () => {
        const searchInput = document.querySelector('.available-fields-wrapper input');
        if (searchInput !== null) searchInput.focus();
      },
      150
    );
  }),

  closeAvailableFields: action(function () {
    this.manager.set('availableFieldsPanel', false);
    this.set('_availableFieldsKeyword', '');
    this.notifyPropertyChange('_orderedFilteredClusters');
  }),

  openAvailableViews: action(function (event) {
    event.stopPropagation();

    if (this.manager.tetherOn) {
      this.manager.destroyTetherInstance();
    }
    this.manager.toggleProperty('availableTableViews');
    this.manager.set('availableFieldsPanel', false);
  }),

  closeAvailableViews: action(function () {
    this.manager.set('availableTableViews', false);
  }),

  scrollToEnd: action(function () {
    this._innerTable.scrollLeft = this._innerTable.scrollWidth;
  }),

  toggleHover: action(function (item, value) {
    item.set('hovered', value);
  }),

  setFieldCategory: action(function (category) {
    this.set('_activeFieldCategory', category);
  }),

  updateFieldVisibility: action(function (field) {
    field.set('visible', !field.visible);
  }),

  fieldVisibilityUpdated: action(function (field) {
    if (this.manager.updatingTableView) {
      return;
    }

    this.manager.toggleColumnVisibility(field).then((result) => {
      if (this.manager.hooks.onColumnsChange) {
        this.manager.hooks.onColumnsChange('columns:change', { visibilityChanged: true });
      }

      if (result === 'addition') {
        this._innerTable.firstElementChild.scrollLeft = this._innerTable.firstElementChild.scrollWidth;
      }
      this.manager.refreshScrollableStatus();
    });
  }),

  onBackdropClick: action(function () {
    this.manager.destroyTetherInstance();
  }),

  dragStarted: action(function () {
    if (this.manager.tetherOn) {
      this.manager.destroyTetherInstance();
    }
  }),

  resetAllFilters: action(function () {
    this._columns.forEach((column) => set(column, 'filters', []));
    this.manager.resetSelection();
    this._collection.forEach((item) => set(item, 'selected', false));

    if (this.manager.hooks.onColumnsChange) {
      this.manager.hooks.onColumnsChange('columns:change');
    }
  }),

  selectAllGlobal: action(function () {
    this._allRowSelectedManager(true);
    this.manager.set('_selectAllChecked', true);
  }),

  clearSelection: action(function () {
    this._allRowSelectedManager(false);
    this.manager.set('_selectAllChecked', false);
  }),

  toggleSelectAll: action(function (value) {
    this.manager.set('_selectAllChecked', value);
    if (this.manager._selectAllChecked) {
      this._collection.forEach((item) => set(item, 'selected', true));
      if (this._selectedCount === this.manager.meta.total) {
        this._allRowSelectedManager(true);
      }
    } else {
      this.clearSelection();
    }
  }),

  toggleItem: action(function (item, value) {
    item.set('selected', value);

    if (this.manager._allRowsSelected) {
      if (this.manager.excludedItems.includes(item)) {
        this.manager.set(
          'excludedItems',
          this.manager.excludedItems.filter((_excludedItem) => _excludedItem !== item)
        );
      } else {
        this.manager.set('excludedItems', [...this.manager.excludedItems, item]);
      }
    }

    this.manager.set('_selectAllChecked', this._selectedCount > 0);

    if (this._selectedCount === this.manager.meta.total) {
      this._setAllRowSelected(true);
    }
  }),

  noop: action(function () {}),

  setSearchValue: action(function (value) {
    set(this, '_availableFieldsKeyword', value);
  })
});
