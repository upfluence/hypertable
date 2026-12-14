import { action } from '@ember/object';
import { later, next } from '@ember/runloop';
import { compare, isEmpty } from '@ember/utils';
import Component from '@glimmer/component';
import { cached, tracked } from '@glimmer/tracking';

import TableHandler from '@upfluence/hypertable/core/handler';
import { ColumnDefinition } from '@upfluence/hypertable/core/interfaces';

type ClusterRow = { id: string; type: 'cluster'; name: string };
type FieldRow = { id: string; type: 'field'; definition: ColumnDefinition };
type Row = ClusterRow | FieldRow;

type IndexedField = { row: FieldRow; searchableName: string };
type IndexedCluster = { header: ClusterRow | null; fields: IndexedField[] };

export const PAGE_SIZE = 100;
const DROPDOWN_HIDE_DELAY = 300;
const DROPDOWN_FOCUS_DELAY = 150;

interface HyperTableV2ManageColumnsArgs {
  handler: TableHandler;
  didInsertColumn(): void;
}

export default class HyperTableV2ManageColumns extends Component<HyperTableV2ManageColumnsArgs> {
  @tracked displayAvailableFields: boolean = false;
  @tracked activeColumnCategory: null | string = null;
  @tracked searchColumnDefinitionKeyword: null | string = null;
  @tracked dropdownVisibility: 'visible' | 'invisible' = 'invisible';
  @tracked renderLimit: number = PAGE_SIZE;
  @tracked loadingKeys: Set<string> = new Set();

  fieldsListElement: HTMLElement | null = null;

  @cached
  get _columnCategories(): string[] {
    return (this.args.handler.columnDefinitions || [])
      .reduce((categories: string[], columnDefinition) => {
        if (!isEmpty(columnDefinition.category) && !categories.includes(columnDefinition.category)) {
          categories.push(columnDefinition.category);
        }
        return categories;
      }, [])
      .sort((a, b) => a.localeCompare(b));
  }

  @cached
  get _indexedClusters(): IndexedCluster[] {
    const clusters = new Map<string, IndexedField[]>();

    [...(this.args.handler.columnDefinitions ?? [])]
      .sort((a, b) => compare(a.name, b.name))
      .forEach((definition) => {
        const clusterKey = (definition.clustering_key === 'twitter' ? 'x' : definition.clustering_key) ?? '';
        const field = {
          row: { id: `field:${definition.key}`, type: 'field' as const, definition },
          searchableName: (definition.name || '').toLowerCase()
        };

        const cluster = clusters.get(clusterKey);
        if (cluster) {
          cluster.push(field);
        } else {
          clusters.set(clusterKey, [field]);
        }
      });

    return [...clusters]
      .sort((a, b) => a[0].localeCompare(b[0]))
      .map(([name, fields]) => ({
        header: name ? { id: `cluster:${name}`, type: 'cluster' as const, name } : null,
        fields
      }));
  }

  @cached
  get _visibleKeys(): Set<string> {
    return new Set(this.args.handler.columns.map((column) => column?.definition?.key));
  }

  @cached
  get filteredRows(): Row[] {
    const search = (this.searchColumnDefinitionKeyword || '').toLowerCase();
    const hideStickyColumns = this.args.handler.columns.length > 0;
    const rows: Row[] = [];

    this._indexedClusters.forEach(({ header, fields }) => {
      const matchingFields = fields.filter(({ row: { definition }, searchableName }) => {
        if (hideStickyColumns && definition.position?.sticky) return false;
        if (this.activeColumnCategory && definition.category !== this.activeColumnCategory) return false;
        return !search || searchableName.includes(search);
      });

      if (matchingFields.length === 0) return;
      if (header) rows.push(header);
      matchingFields.forEach(({ row }) => rows.push(row));
    });

    return rows;
  }

  get renderedRows(): Row[] {
    return this.filteredRows.slice(0, this.renderLimit);
  }

  noop(event: Event) {
    event.preventDefault();
  }

  @action
  registerFieldsList(element: HTMLElement): void {
    this.fieldsListElement = element;
  }

  @action
  unregisterFieldsList(): void {
    this.fieldsListElement = null;
  }

  @action
  renderMore(): void {
    if (this.renderLimit < this.filteredRows.length) {
      this.renderLimit += PAGE_SIZE;
    }
  }

  @action
  columnVisibilityUpdate(definition: ColumnDefinition, event?: PointerEvent): void {
    event?.stopPropagation?.();

    if (this.isLoading(definition)) return;

    this.setLoading(definition.key, true);
    const update = this.isVisible(definition)
      ? this.args.handler.removeColumn(definition)
      : this.args.handler.addColumn(definition).then(() => {
          this.args.didInsertColumn?.();
        });

    update.finally(() => {
      this.setLoading(definition.key, false);
    });
  }

  @action
  setFieldCategory(category: string): void {
    this.activeColumnCategory = category;
    this.resetRenderedRows();
  }

  @action
  toggleAvailableFields(): void {
    if (this.displayAvailableFields) {
      this.closeAvailableFields();
    } else {
      this.displayAvailableFields = true;
      next(this, this.dropdownBecameVisible);
    }
  }

  @action
  closeAvailableFields(): void {
    if (!this.displayAvailableFields) return;

    this.dropdownVisibility = 'invisible';
    later(this, this.dropdownBecameHidden, DROPDOWN_HIDE_DELAY);
  }

  @action
  onSearchUpdate(value: string): void {
    this.searchColumnDefinitionKeyword = value;
    this.resetRenderedRows();
  }

  private isVisible = (definition: ColumnDefinition): boolean => {
    return this._visibleKeys.has(definition.key);
  };

  private isLoading = (definition: ColumnDefinition): boolean => {
    return this.loadingKeys.has(definition.key);
  };

  private resetRenderedRows(): void {
    this.renderLimit = PAGE_SIZE;
    if (this.fieldsListElement) {
      this.fieldsListElement.scrollTop = 0;
    }
  }

  private setLoading(key: string, loading: boolean): void {
    const loadingKeys = new Set(this.loadingKeys);
    if (loading) {
      loadingKeys.add(key);
    } else {
      loadingKeys.delete(key);
    }
    this.loadingKeys = loadingKeys;
  }

  private dropdownBecameVisible(): void {
    this.dropdownVisibility = 'visible';

    later(this, this.focusSearchInput, DROPDOWN_FOCUS_DELAY);
  }

  private dropdownBecameHidden(): void {
    this.displayAvailableFields = false;
    this.searchColumnDefinitionKeyword = '';
    this.resetRenderedRows();
  }

  private focusSearchInput(): void {
    document.querySelector<HTMLInputElement>('.available-fields-wrapper input')?.focus();
  }
}
