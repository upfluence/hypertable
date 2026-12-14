import { set } from '@ember/object';
import { addListener, removeListener, sendEvent } from '@ember/object/events';
import { scheduleOnce } from '@ember/runloop';
import { isEmpty } from '@ember/utils';
import { tracked } from '@glimmer/tracking';

import Tether from 'tether';

import {
  TableManager,
  RowsFetcher,
  Column,
  Filter,
  Row,
  OrderDirection,
  ColumnDefinition,
  RendererResolver,
  RowsFetcherMetadata,
  FacetsResponse
} from './interfaces';
import BaseRenderingResolver from './rendering-resolver';

export type RowMutator = (row: Row) => boolean;

export const HANDLER_EVENTS = [
  'columns-loaded',
  'row-click',
  'apply-filters',
  'apply-order',
  'reset-columns',
  'remove-column',
  'remove-row',
  'prepend-rows',
  'mutate-rows',
  'reset-rows'
] as const;

export type HandlerEvent = (typeof HANDLER_EVENTS)[number];
export type LooseAutocomplete<T extends string> = T | (string & {});

export const ROWS_PER_PAGE = 30;

export default class TableHandler {
  private _context: unknown;
  private _renderingResolver?: RendererResolver;
  private _lastOrderedColumn?: Column;
  private _selectionAnchor?: Row;

  tableManager: TableManager;
  rowsFetcher: RowsFetcher;
  tetherInstance?: Tether;

  @tracked tetherOn: string = '';
  @tracked columnDefinitions: ColumnDefinition[] = [];
  @tracked columns: Column[] = [];
  @tracked rows: Row[] = [];
  @tracked selection: Row[] | 'all' = [];
  @tracked exclusion: Row[] = [];

  @tracked loadingColumns: boolean = true;
  @tracked loadingRows: boolean = true;
  @tracked communicationError: boolean = false;
  @tracked loadingColumnDefinition: boolean = true;
  @tracked rowsMeta?: RowsFetcherMetadata;

  currentPage: number = 1;

  constructor(
    emberContext: unknown,
    manager: TableManager,
    rowsFetcher: RowsFetcher,
    renderingResolver?: RendererResolver
  ) {
    this._context = emberContext;
    this.tableManager = manager;
    this.rowsFetcher = rowsFetcher;
    this._renderingResolver = renderingResolver;
  }

  get renderingResolver(): RendererResolver {
    if (this._renderingResolver) {
      return this._renderingResolver;
    }

    this._renderingResolver = new BaseRenderingResolver(this._context);
    return this._renderingResolver;
  }

  async fetchColumns(): Promise<void> {
    this.loadingColumns = true;

    return this.tableManager
      .fetchColumns()
      .then(({ columns }) => {
        this.columns = columns;
        this._lastOrderedColumn = columns.find((column) => column.order);
        this.triggerEvent('columns-loaded');
      })
      .catch(() => {
        this.communicationError = true;
      })
      .finally(() => {
        this.loadingColumns = false;
      });
  }

  async fetchColumnDefinitions(): Promise<void> {
    this.loadingColumnDefinition = true;

    return this.tableManager
      .fetchColumnDefinitions()
      .then(({ column_definitions }) => {
        this.columnDefinitions = column_definitions;
      })
      .catch(() => {
        this.communicationError = true;
      })
      .finally(() => {
        this.loadingColumnDefinition = false;
      });
  }

  async fetchRows(): Promise<void> {
    this.loadingRows = true;

    return this.rowsFetcher
      .fetch(this.currentPage, ROWS_PER_PAGE)
      .then(({ rows, meta }) => {
        this.rows = [...this.rows, ...rows.filter((row) => !this.rows.map((r) => r.record_id).includes(row.record_id))];
        this.rowsMeta = meta;
        this.currentPage += 1;
      })
      .catch(() => {
        this.communicationError = true;
      })
      .finally(() => {
        this.loadingRows = false;
      });
  }

  async updateRowById(recordId: number): Promise<void> {
    if (!this.rowsFetcher.fetchById) {
      throw new Error('[Hypertable/Handler] The RowsFetcher in use does not support fetchById.');
    }

    if (!this.rows.find((row: Row) => row.record_id === recordId)) return Promise.resolve();

    return this.rowsFetcher.fetchById(recordId).then((updatedRow: Row) => {
      this.mutateRow(recordId, (row) => {
        Object.keys(updatedRow).forEach((key) => {
          set(row, key, updatedRow[key]);
        });
        return true;
      });
    });
  }

  async toggleRowLoadingState(recordId: number): Promise<boolean> {
    return this.mutateRow(recordId, (row) => {
      set(row, '_isLoading', !row._isLoading);
      return true;
    });
  }

  reorderColumns(columns: Column[]) {
    this.columns = columns;
    this.tableManager.upsertColumns({ columns: this.columns });
  }

  /**
   * Trigger an event
   *
   * @param {string} event
   * @param {any[]} args
   */
  triggerEvent(event: string, ...args: any[]) {
    sendEvent(this, event, args);
  }

  /**
   * Attach a handler to a specific event in the handler's lifecycle.
   *
   * @param {string} event — The event to subscribe to.
   * @param {Function} handler - A callback function to be called when the subscribed event is triggered.
   * @returns {TableHandler}
   */
  on(event: LooseAutocomplete<HandlerEvent>, handler: (...args: any[]) => any): TableHandler {
    addListener(this, event, handler);

    return this;
  }

  off(event: LooseAutocomplete<HandlerEvent>, handler: (...args: any[]) => any): TableHandler {
    try {
      removeListener(this, event, handler);
    } catch (error) {
      const message = error instanceof Error ? error.message : String(error);

      if (!message.includes('did not exist on the instance')) {
        throw error;
      }
    }

    return this;
  }

  /**
   * Add a column to the table.
   *
   * @param {ColumnDefinition} definition - The column definition we want to add to the table
   * @returns {Promise<void>}
   */
  async addColumn(definition: ColumnDefinition): Promise<void> {
    return this.tableManager
      .upsertColumns({ columns: [...this.columns, ...[{ definition: definition, filters: [] }]] })
      .then(({ columns }) => {
        this.reinitColumnsAndRows(columns);
      });
  }

  /**
   * Remove a column from the table.
   *
   * @param {ColumnDefinition} definition - The column definition we want to remove from the table
   * @returns {Promise<void>}
   */
  async removeColumn(definition: ColumnDefinition): Promise<void> {
    const columnToRemove = this.columns.filter((column) => column.definition.key === definition.key);
    return this.tableManager
      .upsertColumns({
        columns: this.columns.filter((column) => column.definition.key !== definition.key)
      })
      .then(({ columns }) => {
        this.columns = columns;
        if (!(columnToRemove.length > 0 && columnToRemove[0].filters.length > 0)) {
          return;
        }

        this.reinitColumnsAndRows(columns);
        this.triggerEvent('remove-column');
      });
  }

  /**
   * Remove a row by its record id.
   *
   * @param {number} recordId - The record id of the row
   * @returns {void}
   */
  removeRow(recordId: number): void {
    this.rows = this.rows.filter((row) => row.record_id !== recordId);
    this.triggerEvent('remove-row');
  }

  /**
   * Prepend rows to the table.
   *
   * @param {Row[]} rows - The rows to prepend
   * @returns {void}
   */
  prependRows(rows: Row[]): void {
    if (rows.length === 0) return;

    const recordIds = new Set(this.rows.filter((row) => row.record_id !== undefined).map((row) => row.record_id));
    const rowsToPrepend: Row[] = [];

    for (const row of rows) {
      if (row.record_id !== undefined && recordIds.has(row.record_id)) continue;

      if (row.record_id !== undefined) recordIds.add(row.record_id);
      rowsToPrepend.push(row);
    }

    if (rowsToPrepend.length === 0) return;

    this.rows = [...rowsToPrepend, ...this.rows];
    if (this.rowsMeta) {
      this.rowsMeta = { ...this.rowsMeta, total: this.rowsMeta.total + rowsToPrepend.length };
    }
    this.triggerEvent('prepend-rows', rowsToPrepend);
  }

  /**
   * Updates a row by its record id.
   *
   * @param {number} recordId - The record id of the row
   * @param {RowMutator} changeRow - The chagne to apply to the row, returns true if the table has to be redrawn.
   * @returns {boolean} true if the table has been redrawn.
   */
  mutateRow(recordId: number, changeRow: RowMutator): boolean {
    const shouldRefresh = this.rows
      .filter((row: Row) => row.record_id === recordId)
      .map(changeRow)
      .reduce((previousValue, currentValue) => previousValue || currentValue, false);

    // Triggers the redraw of the table.
    if (shouldRefresh) {
      this.rows = [...this.rows];
      this.triggerEvent('mutate-rows');
    }

    return shouldRefresh;
  }

  /**
   * Fetch facets for a given columns to hint filtering.
   *
   * @param {string} columnKey — The key of the column to fetch facets for.
   * @param {string} filteringKey — The attribute by which we want to hint by.
   * @returns {Promise<FacetsResponse>}
   */
  async fetchFacets(columnKey: string, filteringKey: string, searchValue?: string): Promise<FacetsResponse> {
    if (!this.tableManager.fetchFacets) {
      throw new Error('[Hypertable/Handler] The TableManager in use does not support facetting.');
    }

    return this.tableManager.fetchFacets(columnKey, filteringKey, searchValue);
  }

  /**
   * Set filters on a given column.
   *
   * @param {Column} column - The column on which to apply filters
   * @param {Filter[]} filters - The array of filters to apply to the column
   * @returns {Promise<void>}
   */
  async applyFilters(column: Column, filters: Filter[]): Promise<void> {
    const initialFiltersWithoutDuplicates = column.filters.filter((f) => filters.find((nf) => nf.key !== f.key));
    const newFilters = filters
      .reduce((acc, v) => {
        const filterWithSameKey = acc.find((filter) => filter.key === v.key);

        if (filterWithSameKey) {
          filterWithSameKey.value = v.value;
        } else {
          acc.push(v);
        }

        return acc;
      }, initialFiltersWithoutDuplicates)
      .filter((f) => !isEmpty(f.key) && !isEmpty(f.value));
    set(column, 'filters', newFilters);

    return this.tableManager.upsertColumns({ columns: this.columns }).then(({ columns }) => {
      return this.reinitColumnsAndRows(columns).then(() => {
        this.triggerEvent('apply-filters', column, filters);
      });
    });
  }

  /**
   * Apply ordering to a column
   *
   * @param {Column} column — The column we want to order by
   * @param {OrderDirection} direction — The direction we want to order the column in
   * @returns {Promise<void>}
   */
  async applyOrder(column: Column, direction: OrderDirection): Promise<void> {
    if (this._lastOrderedColumn && this._lastOrderedColumn !== column) {
      set(this._lastOrderedColumn, 'order', undefined);
    }

    set(column, 'order', { key: column.definition.key, direction });

    return this.tableManager.upsertColumns({ columns: this.columns }).then(({ columns }) => {
      this._lastOrderedColumn = column;
      this.reinitColumnsAndRows(columns);
      this.triggerEvent('apply-order', column, direction);
    });
  }

  /**
   * Reset columns' filters and order attributes
   *
   * @param {Column[]} columnsToReset — The columns we want to reset the state for.
   * @returns {Promise<void>}
   */
  async resetColumns(columnsToReset: Column[]): Promise<void> {
    columnsToReset.forEach((column) => {
      set(column, 'filters', []);
      set(column, 'order', undefined);
    });

    if (this.columns.length === columnsToReset.length) {
      this.clearSelection();
    }

    return this.tableManager.upsertColumns({ columns: this.columns }).then(({ columns }) => {
      this.reinitColumnsAndRows(columns);
      this.triggerEvent('reset-columns', columnsToReset);
    });
  }

  /**
   * Reset rows
   *
   * @returns {Promise<void>}
   */
  async resetRows(): Promise<void> {
    this.rows = [];
    this.currentPage = 1;
    return this.fetchRows().then(() => {
      this.triggerEvent('reset-rows');
    });
  }

  /**
   * Fetches more rows if there are any.
   *
   * @returns {void}
   */
  onBottomReached(): void {
    if (!this.loadingRows && (!this.rowsMeta || this.rowsMeta.total > this.rows.length)) {
      this.fetchRows();
    }
  }

  /**
   * Toggle the selection state between loaded and all rows.
   *
   * @param {boolean} toggled
   */
  toggleSelectAll(toggled: boolean): void {
    if (toggled) {
      if (this.rowsMeta?.total === this.rows.length) {
        this.selectAllGlobal();
      } else {
        this.selection = this.rows;
        this._selectionAnchor = undefined;
      }
    } else {
      this.clearSelection();
    }
  }

  /**
   * Update the selection state of all rows and clean exclusion rows array
   *
   * @returns {void}
   */
  selectAllGlobal(): void {
    this.selection = 'all';
    this.exclusion = [];
    this._selectionAnchor = undefined;
  }

  /**
   * Clean selection and exclusion rows arrays
   *
   * @returns {void}
   */
  clearSelection(): void {
    this.selection = [];
    this.exclusion = [];
    this._selectionAnchor = undefined;
  }

  /**
   * Add or remove a row to the selected items depending on whether it's already present or not.
   *
   * @param {Row} row
   */
  updateSelection(row: Row): void {
    this.selection = this.selection instanceof Array ? this.selection : [];
    this._selectionAnchor = row;

    if (this.selection.includes(row)) {
      this.selection = this.selection.filter((selectedRow: Row) => selectedRow !== row);
    } else {
      this.selection = [...this.selection, row];
      if (this.selection.length === this.rowsMeta?.total) {
        this.selection = 'all';
      }
    }
  }

  /**
   * Add or remove a row to the excluded items depending on whether it's already present or not.
   *
   * @param {Row} row
   */
  updateExclusion(row: Row): void {
    this._selectionAnchor = row;

    if (this.exclusion.includes(row)) {
      this.exclusion = this.exclusion.filter((excludedRow: Row) => excludedRow !== row);
    } else {
      this.exclusion = [...this.exclusion, row];
    }
  }

  updateSelectionRange(row: Row): boolean {
    const anchor = this._selectionAnchor;

    if (!anchor) return false;

    const range = this.getRowsBetween(anchor, row);
    const selected = this.isRowSelected(anchor);

    if (!range.length || range.every((rangeRow) => this.isRowSelected(rangeRow) === selected)) return false;

    this._selectionAnchor = row;

    if (this.selection === 'all') {
      this.applyRangeToExclusion(range, !selected);
    } else {
      this.applyRangeToSelection(this.selection, range, selected);
    }

    return true;
  }

  /**
   * Toggles an instance of Tether for a given column.
   *
   * @param {string} on - The column we want to create a Tether instance for
   * @param {Tether.ITetherOptions} options — Options that should be used for the Tether instance.
   */
  triggerTetherContainer(on: string, options: Tether.ITetherOptions): void {
    if (this.tetherOn !== on) {
      this.tetherOn = on;
      scheduleOnce('afterRender', this, this.upsertTetherInstance, options);
    } else {
      this.tetherOn = '';
      this.destroyTetherInstance();
    }
  }

  /**
   * Get the current position of the column
   */
  columnPosition(column: Column): number {
    return this.columns.indexOf(column);
  }

  /**
   * Destroy the current Tether instance if any.
   */
  destroyTetherInstance(): void {
    if (!this.tetherInstance) {
      return;
    }

    //@ts-expect-error - element does not exist on Tether
    this.tetherInstance.element.remove();
    this.tetherInstance.destroy();
    this.tetherInstance = undefined;
    this.tetherOn = '';
  }

  teardown(): void {
    this.currentPage = 1;
  }

  private isRowSelected(row: Row): boolean {
    return this.selection === 'all' ? !this.exclusion.includes(row) : this.selection.includes(row);
  }

  private getRowsBetween(from: Row, to: Row): Row[] {
    const fromIndex = this.rows.indexOf(from);
    const toIndex = this.rows.indexOf(to);

    if (fromIndex === -1 || toIndex === -1) return [];

    return this.rows.slice(Math.min(fromIndex, toIndex), Math.max(fromIndex, toIndex) + 1);
  }

  private applyRangeToExclusion(range: Row[], excluded: boolean): void {
    this.exclusion = this.mergeRange(this.exclusion, range, excluded);

    if (this.exclusion.length === this.rowsMeta?.total) {
      this.clearSelection();
    }
  }

  private applyRangeToSelection(selection: Row[], range: Row[], selected: boolean): void {
    this.selection = this.mergeRange(selection, range, selected);

    if (selected && this.selection.length === this.rowsMeta?.total) {
      this.selection = 'all';
    }
  }

  private mergeRange(rows: Row[], range: Row[], included: boolean): Row[] {
    const rangeRows = new Set(range);
    const rowsOutsideRange = rows.filter((row) => !rangeRows.has(row));

    return included ? [...rowsOutsideRange, ...range] : rowsOutsideRange;
  }

  private upsertTetherInstance(options: Tether.ITetherOptions): void {
    if (this.tetherInstance) {
      this.tetherInstance.setOptions(options);
    } else {
      this.tetherInstance = new Tether(options);
    }

    scheduleOnce('afterRender', this, this.showTetherInstance);
  }

  private showTetherInstance(): void {
    if (!this.tetherInstance) return;

    (<any>this.tetherInstance).element.classList.add('js--visible');
  }

  private reinitColumnsAndRows(columns: Column[]): Promise<void> {
    let shouldRedraw = false;
    columns.forEach((column) => {
      const existingColumn = this.columns.find((c) => c.definition.key === column.definition.key);

      if (existingColumn) {
        return;
      }

      this.columns.splice(columns.indexOf(column), 0, column);
      shouldRedraw = true;
    });
    if (shouldRedraw) {
      this.columns = [...this.columns];
    }

    this.rows = [];
    this.currentPage = 1;
    return this.fetchRows();
  }
}
