import { click, fillIn, find, findAll, render, triggerEvent, waitFor } from '@ember/test-helpers';

import { setupIntl, type TestContext } from 'ember-intl/test-support';
import { setupRenderingTest } from 'ember-qunit';
import hbs from 'htmlbars-inline-precompile';
import { module, test } from 'qunit';
import sinon from 'sinon';

import { PAGE_SIZE } from '@upfluence/hypertable/components/hyper-table-v2/manage-columns';
import TableHandler from '@upfluence/hypertable/core/handler';
import { Column, ColumnDefinition } from '@upfluence/hypertable/core/interfaces';
import { RowsFetcher, TableManager } from '@upfluence/hypertable/test-support';
import { buildColumn, buildColumnDefinition } from '@upfluence/hypertable/test-support/table-manager';

const COLUMN_DEFINITIONS = [
  { key: 'alone', extra: { category: '', clustering_key: '', position: { sticky: true } } },
  { key: 'code', extra: { category: 'affiliation', clustering_key: '' } },
  { key: 'foo', extra: { category: 'influencer', clustering_key: 'instagram' } },
  { key: 'doe', extra: { category: 'influencer', clustering_key: 'twitter' } },
  { key: 'bar', extra: { category: 'influencer', clustering_key: 'youtube' } }
];

const COLUMNS = [
  { key: 'alone', extra: { category: 'affiliation', clustering_key: '' } },
  { key: 'code', extra: { category: 'affiliation', clustering_key: '' } }
];

module('Integration | Component | hyper-table-v2/manage-columns', function (hooks) {
  setupRenderingTest(hooks);
  setupIntl(hooks);

  function builderHelper(
    columnOptions: Array<{ key: string; extra: { [key: string]: any } }>,
    buildMethod: (key: string, extra: { [key: string]: string }) => ColumnDefinition | Column
  ): (ColumnDefinition | Column)[] {
    return columnOptions.map((column) => buildMethod(column.key, column.extra));
  }

  hooks.beforeEach(async function (this: TestContext) {
    this.tableManager = new TableManager();
    this.rowsFetcher = new RowsFetcher();
    this.handler = new TableHandler(this, this.tableManager, this.rowsFetcher);

    sinon.stub(this.tableManager, 'fetchColumnDefinitions').callsFake(() => {
      return Promise.resolve({
        column_definitions: builderHelper(COLUMN_DEFINITIONS, buildColumnDefinition)
      });
    });

    sinon.stub(this.tableManager, 'fetchColumns').callsFake(() => {
      return Promise.resolve({
        columns: builderHelper(COLUMNS, buildColumn)
      });
    });

    await this.handler.fetchColumnDefinitions();
    await this.handler.fetchColumns();
  });

  test('fields are not rendered in the DOM initially', async function (assert) {
    await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);

    assert.dom('.available-fields-wrapper').doesNotExist();
  });

  module('when a user clicks on manage column button, it is rendered', function () {
    test('it should open the available columns', async function (assert) {
      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');
      await waitFor('.available-fields-wrapper.visible');

      assert.dom('.available-fields-wrapper.visible').exists({ count: 1 });
    });

    test('The sticky columns of the table are not visible in the component', async function (assert: Assert) {
      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);

      await click('[data-control-name="manage-fields-button"]');
      assert.dom('[data-control-name="column_definition_toggle_checkbox_code"]').exists();
      assert.dom('[data-control-name="column_definition_toggle_checkbox_foo"]').exists();
      assert.dom('[data-control-name="column_definition_toggle_checkbox_bar"]').exists();
      assert.dom('[data-control-name="column_definition_toggle_checkbox_alone"]').doesNotExist();
    });

    module('when user manages categories', function () {
      test('it displays all categories', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
        await click('[data-control-name="manage-fields-button"]');

        assert.dom('.available-fields-wrapper__categories').exists({ count: 1 });
        assert.dom('[data-control-name="field_category_toggle_all_fields"]').exists({ count: 1 });
        assert.dom('[data-control-name="field_category_toggle_affiliation"]').exists({ count: 1 });
        assert.dom('[data-control-name="field_category_toggle_influencer"]').exists({ count: 1 });
      });

      test('it displays the default category as active', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
        await click('[data-control-name="manage-fields-button"]');

        assert.dom('[data-control-name="field_category_toggle_all_fields"]').hasClass('field-category--active');
      });

      test('it displays all the column definitions for default category', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);

        assert.expect(7);
        await click('[data-control-name="manage-fields-button"]');

        document.querySelectorAll('.fields-list .field').forEach((element, index) => {
          // index + 1 because the first column is not visible
          assert.strictEqual(
            element.firstElementChild?.getAttribute('data-control-name'),
            `column_definition_toggle_checkbox_${COLUMN_DEFINITIONS[index + 1].key}`
          );
        });

        const clusterNames = document.querySelectorAll('.fields-list .cluster-name');

        assert.strictEqual(clusterNames[0].textContent?.trim(), 'instagram');
        assert.strictEqual(clusterNames[1].textContent?.trim(), 'x');
        assert.strictEqual(clusterNames[2].textContent?.trim(), 'youtube');
      });

      test('it sets the category as active when user select a category', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
        await click('[data-control-name="manage-fields-button"]');
        await click('[data-control-name="field_category_toggle_affiliation"]');

        assert.dom('[data-control-name="field_category_toggle_affiliation"]').hasClass('field-category--active');
        assert.dom('[data-control-name="field_category_toggle_all_fields"]').doesNotHaveClass('field-category--active');
      });

      test('it displays the column definitions of active category with clustering key', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
        await click('[data-control-name="manage-fields-button"]');
        await click('[data-control-name="field_category_toggle_influencer"]');

        const columnDefinitionsVisible = document.querySelector('.fields-list')?.children || [];

        assert.strictEqual(columnDefinitionsVisible[0].textContent?.trim(), 'instagram');
        assert.strictEqual(
          columnDefinitionsVisible[1].firstElementChild?.getAttribute('data-control-name'),
          'column_definition_toggle_checkbox_foo'
        );
        assert.strictEqual(columnDefinitionsVisible[2].textContent?.trim(), 'x');
        assert.strictEqual(
          columnDefinitionsVisible[3].firstElementChild?.getAttribute('data-control-name'),
          'column_definition_toggle_checkbox_doe'
        );
        assert.strictEqual(columnDefinitionsVisible[4].textContent?.trim(), 'youtube');
        assert.strictEqual(
          columnDefinitionsVisible[5].firstElementChild?.getAttribute('data-control-name'),
          'column_definition_toggle_checkbox_bar'
        );
      });

      test('it display column definitions of active category without clustering key', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
        await click('[data-control-name="manage-fields-button"]');
        await click('[data-control-name="field_category_toggle_affiliation"]');

        const columnDefinitionsVisible = document.querySelector('.fields-list')?.children || [];

        assert.strictEqual(
          columnDefinitionsVisible[0].firstElementChild?.getAttribute('data-control-name'),
          'column_definition_toggle_checkbox_code'
        );
      });
    });

    module('when user manages column definition', function () {
      test('it displays the column in the table', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
        await click('[data-control-name="manage-fields-button"]');

        const columnDefinitionsChecked = document.querySelectorAll('.fields-list .field input:checked');
        assert.strictEqual(columnDefinitionsChecked.length, 1);
        assert.strictEqual(
          columnDefinitionsChecked[0].parentElement?.getAttribute('data-control-name'),
          'column_definition_toggle_checkbox_code'
        );
      });

      test('it searches in column definitions', async function (assert) {
        await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
        await click('[data-control-name="manage-fields-button"]');
        await fillIn('.search input', 'foo');

        assert.dom('.field').exists({ count: 1 });
        assert.dom('[data-control-name="column_definition_toggle_checkbox_foo"]').exists({ count: 1 });
      });
    });

    test('it removes the column in the table', async function (this: TestContext, assert) {
      assert.expect(2);
      const upsertColumnsMock = sinon.stub(this.tableManager, 'upsertColumns').callsFake((args: any) => {
        const { columns } = args;
        assert.deepEqual(columns, [
          {
            definition: {
              category: 'affiliation',
              clustering_key: '',
              facetable: false,
              facetable_by: ['value'],
              filterable: false,
              filterable_by: [],
              key: 'alone',
              name: 'Name: alone',
              orderable: false,
              orderable_by: [],
              size: 'M',
              type: 'text',
              position: {
                sticky: false
              }
            },
            filters: []
          }
        ]);
        return Promise.resolve({ columns: [] });
      });

      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');
      await click('[data-control-name="column_definition_toggle_checkbox_code"] input');
      assert.ok(upsertColumnsMock.calledOnce);
    });

    test('it adds the column in the table', async function (this: TestContext, assert) {
      assert.expect(4);
      const upsertColumnsMock = sinon.stub(this.tableManager, 'upsertColumns').callsFake((args: any) => {
        const { columns } = args;
        const updatedColumns = [
          {
            definition: {
              category: 'affiliation',
              clustering_key: '',
              facetable: false,
              facetable_by: ['value'],
              filterable: false,
              filterable_by: [],
              key: 'alone',
              name: 'Name: alone',
              orderable: false,
              orderable_by: [],
              size: 'M',
              type: 'text',
              position: {
                sticky: false
              }
            },
            filters: []
          },
          {
            definition: {
              key: 'code',
              type: 'text',
              name: 'Name: code',
              clustering_key: '',
              category: 'affiliation',
              size: 'M',
              orderable: false,
              orderable_by: [],
              filterable: false,
              filterable_by: [],
              facetable: false,
              facetable_by: ['value'],
              position: {
                sticky: false
              }
            },
            filters: []
          },
          {
            definition: {
              key: 'bar',
              type: 'text',
              name: 'Name: bar',
              clustering_key: 'youtube',
              category: 'influencer',
              size: 'M',
              orderable: false,
              orderable_by: [],
              filterable: false,
              filterable_by: [],
              facetable: false,
              facetable_by: ['value'],
              position: {
                sticky: false
              }
            },
            filters: []
          }
        ];

        assert.deepEqual(columns, updatedColumns);
        return Promise.resolve({
          columns: builderHelper(COLUMNS, buildColumn)
        });
      });

      const fetchRowsMock = sinon.stub(this.rowsFetcher, 'fetch').callsFake(() => {
        return Promise.resolve({ rows: [] });
      });
      this.didInsertColumn = sinon.stub();

      await render(
        hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} @didInsertColumn={{this.didInsertColumn}} />`
      );

      await click('[data-control-name="manage-fields-button"]');
      await click('[data-control-name="column_definition_toggle_checkbox_bar"] input');

      assert.ok(upsertColumnsMock.calledOnce);
      assert.ok(fetchRowsMock.calledOnce);
      assert.ok(this.didInsertColumn.calledOnce);
    });
  });

  module('when there are many column definitions', function (hooks) {
    const DEFINITIONS_COUNT = PAGE_SIZE * 2 + 50;

    async function scrollToBottom(): Promise<void> {
      const list = find('.fields-list') as HTMLElement;
      list.scrollTop = list.scrollHeight;
      await triggerEvent(list, 'scroll');
    }

    hooks.beforeEach(function (this: TestContext) {
      this.handler.columnDefinitions = Array.from({ length: DEFINITIONS_COUNT }, (_, index) =>
        buildColumnDefinition(`field_${String(index).padStart(3, '0')}`, { category: 'influencer' })
      );
    });

    test('it only renders the first page of fields', async function (assert) {
      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');

      assert.dom('.fields-list .field').exists({ count: PAGE_SIZE });
      assert.dom('[data-control-name="column_definition_toggle_checkbox_field_000"]').exists();
      assert.dom(`[data-control-name="column_definition_toggle_checkbox_field_${PAGE_SIZE}"]`).doesNotExist();
    });

    test('it renders the next page when the list is scrolled to its bottom', async function (assert) {
      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');

      await scrollToBottom();
      assert.dom('.fields-list .field').exists({ count: PAGE_SIZE * 2 });

      await scrollToBottom();
      assert.dom('.fields-list .field').exists({ count: DEFINITIONS_COUNT });

      await scrollToBottom();
      assert.dom('.fields-list .field').exists({ count: DEFINITIONS_COUNT });
    });

    test('it goes back to the first page when the search changes', async function (assert) {
      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');
      await scrollToBottom();
      assert.dom('.fields-list .field').exists({ count: PAGE_SIZE * 2 });

      await fillIn('.search input', 'field_2');
      assert.dom('.fields-list .field').exists({ count: 50 });

      await fillIn('.search input', '');
      assert.dom('.fields-list .field').exists({ count: PAGE_SIZE });
      assert.strictEqual(find('.fields-list')?.scrollTop, 0);
    });

    test('it goes back to the first page when the category changes', async function (assert) {
      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');
      await scrollToBottom();
      assert.dom('.fields-list .field').exists({ count: PAGE_SIZE * 2 });

      await click('[data-control-name="field_category_toggle_influencer"]');
      assert.dom('.fields-list .field').exists({ count: PAGE_SIZE });
    });
  });

  module('when a column is toggled', function (hooks) {
    hooks.beforeEach(function (this: TestContext) {
      sinon.stub(this.rowsFetcher, 'fetch').callsFake(() => Promise.resolve({ rows: [] }));
    });

    function fieldRow(name: string): Element | undefined {
      return findAll('.fields-list .field').find((element) => element.textContent?.includes(name));
    }

    test('it keeps the other fields rendered', async function (this: TestContext, assert) {
      sinon.stub(this.tableManager, 'upsertColumns').callsFake(() => {
        return Promise.resolve({
          columns: builderHelper([...COLUMNS, COLUMN_DEFINITIONS[4]], buildColumn) as Column[]
        });
      });

      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');
      const fooRow = fieldRow('Name: foo');

      await click('[data-control-name="column_definition_toggle_checkbox_bar"] input');
      await waitFor('[data-control-name="column_definition_toggle_checkbox_bar"] input:checked');

      assert.strictEqual(fieldRow('Name: foo'), fooRow);
      assert.dom('[data-control-name="column_definition_toggle_checkbox_bar"] input').isChecked();
    });

    test('it shows a spinner and ignores clicks while the column is being added', async function (this: TestContext, assert) {
      let resolveUpsert: (value: { columns: Column[] }) => void = () => {};
      const upsertColumnsMock = sinon.stub(this.tableManager, 'upsertColumns').callsFake(() => {
        return new Promise((resolve) => {
          resolveUpsert = resolve;
        });
      });

      await render(hbs`<HyperTableV2::ManageColumns @handler={{this.handler}} />`);
      await click('[data-control-name="manage-fields-button"]');
      await click('[data-control-name="column_definition_toggle_checkbox_bar"] input');

      assert.dom('[data-control-name="column_definition_toggle_checkbox_bar"]').doesNotExist();
      assert.dom('.fa-spinner', fieldRow('Name: bar')).exists();

      await click(fieldRow('Name: bar') as Element);
      assert.ok(upsertColumnsMock.calledOnce);

      resolveUpsert({ columns: builderHelper([...COLUMNS, COLUMN_DEFINITIONS[4]], buildColumn) as Column[] });
      await waitFor('[data-control-name="column_definition_toggle_checkbox_bar"] input:checked');

      assert.dom('.fa-spinner', fieldRow('Name: bar')).doesNotExist();
    });
  });
});
