import { getContext, type TestContext } from '@ember/test-helpers';

import { setupApplicationTest } from 'ember-qunit';
import { module, test } from 'qunit';
import { defer } from 'rsvp';
import sinon from 'sinon';

import TableHandler from '@upfluence/hypertable/core/handler';
import { FieldSize, type Row } from '@upfluence/hypertable/core/interfaces';
import BaseRenderingResolver from '@upfluence/hypertable/core/rendering-resolver';
import { TableManager, RowsFetcher, AllRowsFetcher } from '@upfluence/hypertable/test-support';

module('Unit | core/handler', function (hooks) {
  setupApplicationTest(hooks);

  hooks.beforeEach(function (this: TestContext) {
    this.tableManager = new TableManager();
    this.rowsFetcher = new RowsFetcher();
  });

  test('it works', function (this: TestContext, assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    assert.ok(handler);
  });

  test('it uses the base rendering resolver when non is passed', function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    assert.ok(handler.renderingResolver instanceof BaseRenderingResolver);
  });

  test('Handler#fetchColumns', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    assert.strictEqual(handler.columns.length, 0);
    await handler.fetchColumns();
    assert.strictEqual(handler.columns.length, 4);
  });

  test('Handler#fetchColumns triggers the columns-loaded event', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    const triggerEventSpy = sinon.spy(handler, 'triggerEvent');

    await handler.fetchColumns();

    assert.ok(triggerEventSpy.calledOnceWithExactly('columns-loaded'));
  });

  module('Handler#fetchRows', () => {
    test('it adds the correct number of rows', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      assert.strictEqual(handler.rows.length, 0);
      await handler.fetchRows();
      assert.strictEqual(handler.rows.length, 3);
    });

    test('it removes duplicated row by record_id', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      stubFetchRowForDuplication(handler);
      await handler.fetchRows();
      await handler.fetchRows();

      assert.strictEqual(handler.rows.length, 3);
      assert.strictEqual(handler.rows[0].record_id, 12);
      assert.strictEqual(handler.rows[0].foo, 'ekip');
      assert.strictEqual(handler.rows[1].record_id, 13);
      assert.strictEqual(handler.rows[1].foo, 'second');
      assert.strictEqual(handler.rows[2].record_id, 14);
      assert.strictEqual(handler.rows[2].foo, 'third');
    });

    module('when the table is reset before the rows are loaded', (hooks) => {
      hooks.beforeEach(function (this: TestContext) {
        this.outdatedRequest = defer();
        this.latestRequest = defer();
        this.outdatedResponse = { rows: [{ record_id: 1 }, { record_id: 2 }], meta: { total: 40 } };
        this.latestResponse = { rows: [{ record_id: 2 }, { record_id: 1 }], meta: { total: 60 } };
        this.handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
        sinon
          .stub(this.rowsFetcher, 'fetch')
          .onFirstCall()
          .returns(this.outdatedRequest.promise)
          .onSecondCall()
          .returns(this.latestRequest.promise);

        this.outdatedReset = this.handler.resetRows();
        this.latestReset = this.handler.resetRows();
      });

      test('it only keeps the rows of the latest request', async function (this: TestContext, assert: Assert) {
        this.outdatedRequest.resolve(this.outdatedResponse);
        await this.outdatedReset;
        this.latestRequest.resolve(this.latestResponse);
        await this.latestReset;

        assert.deepEqual(this.handler.rows, this.latestResponse.rows);
        assert.deepEqual(this.handler.rowsMeta, { total: 60 });
        assert.strictEqual(this.handler.currentPage, 2);
      });

      test('it only keeps the rows of the latest request when the outdated one is slower', async function (this: TestContext, assert: Assert) {
        this.latestRequest.resolve(this.latestResponse);
        await this.latestReset;
        this.outdatedRequest.resolve(this.outdatedResponse);
        await this.outdatedReset;

        assert.deepEqual(this.handler.rows, this.latestResponse.rows);
        assert.deepEqual(this.handler.rowsMeta, { total: 60 });
        assert.strictEqual(this.handler.currentPage, 2);
      });

      test('it keeps loading until the latest request is over', async function (this: TestContext, assert: Assert) {
        this.outdatedRequest.resolve(this.outdatedResponse);
        await this.outdatedReset;

        assert.true(this.handler.loadingRows);

        this.latestRequest.resolve(this.latestResponse);
        await this.latestReset;

        assert.false(this.handler.loadingRows);
      });

      test('it ignores the error of the outdated request', async function (this: TestContext, assert: Assert) {
        this.outdatedRequest.reject(new Error('timeout'));
        await this.outdatedReset;
        this.latestRequest.resolve(this.latestResponse);
        await this.latestReset;

        assert.false(this.handler.communicationError);
        assert.deepEqual(this.handler.rows, this.latestResponse.rows);
      });

      test('it reports the error of the latest request', async function (this: TestContext, assert: Assert) {
        this.outdatedRequest.resolve(this.outdatedResponse);
        await this.outdatedReset;
        this.latestRequest.reject(new Error('timeout'));
        await this.latestReset;

        assert.true(this.handler.communicationError);
        assert.false(this.handler.loadingRows);
      });
    });
  });

  test('Handler#addColumn', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    assert.strictEqual(handler.columns.length, 0);
    await handler.addColumn({
      key: 'foo',
      type: 'text',
      name: `foo`,
      clustering_key: '',
      category: '',
      size: FieldSize.Medium,
      orderable: false,
      orderable_by: [],
      filterable: false,
      filterable_by: [],
      facetable: false,
      facetable_by: ['value']
    });

    assert.strictEqual(handler.columns.length, 1);
    assert.strictEqual(handler.columns[0].definition.key, 'foo');
  });

  module('Handler#removeColumn', function () {
    test('when filter is empty', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const handlerTriggerEventSpy = sinon.spy(handler, 'triggerEvent');
      handler.columns = [
        {
          definition: {
            key: 'foo',
            type: 'text',
            name: `foo`,
            clustering_key: '',
            category: '',
            size: FieldSize.Medium,
            orderable: false,
            orderable_by: [],
            filterable: false,
            filterable_by: [],
            facetable: false,
            facetable_by: ['value']
          },
          filters: []
        }
      ];

      assert.strictEqual(handler.columns.length, 1);
      await handler.removeColumn(handler.columns[0].definition);
      assert.strictEqual(handler.columns.length, 0);
      assert.ok(handlerTriggerEventSpy.notCalled);
    });

    test('when filters is present', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const handlerTriggerEventSpy = sinon.spy(handler, 'triggerEvent');
      handler.columns = [
        {
          definition: {
            key: 'foo',
            type: 'text',
            name: `foo`,
            clustering_key: '',
            category: '',
            size: FieldSize.Medium,
            orderable: false,
            orderable_by: [],
            filterable: false,
            filterable_by: [],
            facetable: false,
            facetable_by: ['value']
          },
          filters: [{ key: 'value', value: '3' }]
        }
      ];

      assert.strictEqual(handler.columns.length, 1);
      await handler.removeColumn(handler.columns[0].definition);
      assert.strictEqual(handler.columns.length, 0);
      assert.ok(handlerTriggerEventSpy.calledOnceWithExactly('remove-column'));
    });
  });

  module('Handler#applyFilter', function (hooks) {
    hooks.beforeEach(async function (this: TestContext) {
      this.handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      await this.handler.fetchColumns();
    });

    test('new filters are added to the column', async function (this: TestContext, assert: Assert) {
      this.handler.columns[0].filters = [{ key: 'fizz', value: 'buzz' }];

      this.handler.applyFilters(this.handler.columns[0], [{ key: 'foo', value: 'bar' }]);

      assert.strictEqual(this.handler.columns[0].filters.length, 2);
      assert.deepEqual(this.handler.columns[0].filters, [
        {
          key: 'fizz',
          value: 'buzz'
        },
        {
          key: 'foo',
          value: 'bar'
        }
      ]);
    });

    test('new filters trigger event with the apply-filters event', async function (this: TestContext, assert: Assert) {
      const triggerEventSpy = sinon.spy(this.handler, 'triggerEvent');
      await this.handler.applyFilters(this.handler.columns[0], [{ key: 'foo', value: 'bar' }]);

      assert.ok(
        triggerEventSpy.calledOnceWithExactly('apply-filters', this.handler.columns[0], [{ key: 'foo', value: 'bar' }])
      );
    });

    test('existing filters are updated if they have the same key', function (this: TestContext, assert: Assert) {
      this.handler.columns[0].filters = [{ key: 'foo', value: 'bar' }];

      this.handler.applyFilters(this.handler.columns[0], [
        { key: 'foo', value: 'batman' },
        { key: 'fizz', value: 'buzz' }
      ]);

      assert.strictEqual(this.handler.columns[0].filters.length, 2);
      assert.deepEqual(this.handler.columns[0].filters, [
        { key: 'foo', value: 'batman' },
        { key: 'fizz', value: 'buzz' }
      ]);
    });

    test('Empty values in filters are cleared', function (this: TestContext, assert: Assert) {
      this.handler.columns[0].filters = [
        { key: 'foo', value: 'bar' },
        { key: 'fizz', value: 'buzz' }
      ];

      this.handler.applyFilters(this.handler.columns[0], [
        { key: 'foo', value: null },
        { key: 'fizz', value: 'buzz' }
      ]);

      assert.strictEqual(this.handler.columns[0].filters.length, 1);
      assert.deepEqual(this.handler.columns[0].filters, [{ key: 'fizz', value: 'buzz' }]);
    });
  });

  module('Handler#resetColumns', function () {
    test('the columns filters are order are properly reset', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      await handler.fetchColumns();

      handler.applyFilters(handler.columns[0], [{ key: 'foo', value: 'bar' }]);
      handler.applyOrder(handler.columns[1], 'asc');

      handler.resetColumns(handler.columns);

      assert.strictEqual(handler.columns.filter((column) => column.filters.length > 0 || column.order).length, 0);
      assert.strictEqual(handler.columns[0].filters.length, 0);
      assert.strictEqual(handler.columns[1].order, undefined);
    });

    test('it triggers the reset-columns event', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const triggerEventSpy = sinon.spy(handler, 'triggerEvent');

      await handler.fetchColumns();
      await handler.resetColumns(handler.columns);

      assert.ok(triggerEventSpy.calledWithExactly('reset-columns', handler.columns));
    });

    test('if all items where globally selected, the selection is properly reset', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      await handler.fetchColumns();
      await handler.fetchRows();

      handler.applyFilters(handler.columns[0], [{ key: 'foo', value: 'bar' }]);
      handler.applyOrder(handler.columns[1], 'asc');
      handler.selectAllGlobal();

      assert.strictEqual(handler.selection, 'all');

      await handler.resetColumns(handler.columns);

      assert.deepEqual(handler.selection, []);
    });

    test('if a precise selection where done, the selection is properly reset', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      await handler.fetchColumns();
      await handler.fetchRows();

      handler.applyFilters(handler.columns[0], [{ key: 'foo', value: 'bar' }]);
      handler.applyOrder(handler.columns[1], 'asc');
      handler.toggleSelectAll(true);

      assert.strictEqual(handler.selection.length, 3);

      handler.resetColumns(handler.columns);

      assert.strictEqual(handler.selection.length, 0);
    });
  });

  test('Handler#resetRows', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    const fetchSpy = sinon.spy(this.rowsFetcher, 'fetch');

    await handler.fetchRows();
    await handler.resetRows();

    assert.ok(fetchSpy.calledTwice);
    assert.ok(fetchSpy.calledWithExactly(1, 30));
    assert.strictEqual(handler.rows.length, 3);
  });

  test('Handler#resetRows triggers the reset-rows event', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    const triggerEventSpy = sinon.spy(handler, 'triggerEvent');

    await handler.fetchRows();
    await handler.resetRows();

    assert.ok(triggerEventSpy.calledOnceWithExactly('reset-rows'));
  });

  test('Handler#removeRow', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    const handlerTriggerEventSpy = sinon.spy(handler, 'triggerEvent');

    await handler.fetchRows();
    assert.strictEqual(handler.rows.length, 3);

    handler.removeRow(12);
    assert.strictEqual(handler.rows.length, 2);
    assert.strictEqual(handler.rows[0].recordId, 13);
    assert.ok(handlerTriggerEventSpy.calledOnceWithExactly('remove-row'));
  });

  module('Handler#prependRows', function (hooks) {
    hooks.beforeEach(async function (this: TestContext) {
      this.handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      this.rowsToPrepend = [
        { influencerId: 45, recordId: 15, record_id: 15, holderId: 57, holderType: 'list' },
        { influencerId: 46, recordId: 16, record_id: 16, holderId: 57, holderType: 'list' }
      ];

      await this.handler.fetchRows();
    });

    test('adds new rows at the beginning', async function (this: TestContext, assert: Assert) {
      const initialTotal = this.handler.rowsMeta.total;

      this.handler.prependRows(this.rowsToPrepend);

      assert.deepEqual(
        this.handler.rows.map((row: Row) => row.record_id),
        [15, 16, 12, 13, 14]
      );
      assert.strictEqual(this.handler.rowsMeta.total, initialTotal + 2);
    });

    test('does not prepend duplicate rows', function (this: TestContext, assert: Assert) {
      const triggerEventSpy = sinon.spy(this.handler, 'triggerEvent');
      const initialTotal = this.handler.rowsMeta.total;

      this.handler.prependRows([this.handler.rows[0], this.rowsToPrepend[0], this.rowsToPrepend[0]]);

      assert.deepEqual(
        this.handler.rows.map((row: Row) => row.record_id),
        [15, 12, 13, 14]
      );
      assert.strictEqual(this.handler.rowsMeta.total, initialTotal + 1);
      assert.ok(triggerEventSpy.calledOnceWithExactly('prepend-rows', [this.rowsToPrepend[0]]));
    });

    test('prepends rows without a record id', function (this: TestContext, assert: Assert) {
      const rows = [{ name: 'First row' }, { name: 'Second row' }];
      const initialTotal = this.handler.rowsMeta.total;

      this.handler.prependRows(rows);

      assert.deepEqual(this.handler.rows.slice(0, 2), rows);
      assert.strictEqual(this.handler.rowsMeta.total, initialTotal + 2);
    });

    test('triggers the prepend-rows event', function (this: TestContext, assert: Assert) {
      const triggerEventSpy = sinon.spy(this.handler, 'triggerEvent');
      const rows = [{ influencerId: 45, recordId: 15, record_id: 15, holderId: 57, holderType: 'list' }];

      this.handler.prependRows(rows);

      assert.ok(triggerEventSpy.calledOnceWithExactly('prepend-rows', rows));
    });
  });

  test('Handler#mutateRows', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    const handlerTriggerEventSpy = sinon.spy(handler, 'triggerEvent');

    await handler.fetchRows();

    let didRefresh = handler.mutateRow(12, (row: Row): boolean => {
      row.bar = 'woop woop';
      return true;
    });

    assert.strictEqual(handler.rows[0].bar, 'woop woop');
    assert.ok(handlerTriggerEventSpy.calledOnceWithExactly('mutate-rows'));
    assert.true(didRefresh);

    didRefresh = handler.mutateRow(13, (): boolean => false);
    assert.strictEqual(handler.rows[1].bar, 'second bar');
    assert.ok(handlerTriggerEventSpy.calledOnceWithExactly('mutate-rows'));
    assert.false(didRefresh);
  });

  test('Handler#applyOrder', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    const upsertColumnsSpy = sinon.spy(this.tableManager, 'upsertColumns');

    await handler.fetchColumns();
    handler.applyOrder(handler.columns[0], 'asc');

    assert.ok(upsertColumnsSpy.calledOnceWithExactly({ columns: handler.columns }));
    assert.strictEqual(handler.currentPage, 1);
  });

  test('Handler#applyOrder triggers the apply-order event', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    const triggerEventSpy = sinon.spy(handler, 'triggerEvent');

    await handler.fetchColumns();
    await handler.applyOrder(handler.columns[0], 'asc');

    assert.ok(triggerEventSpy.calledWithExactly('apply-order', handler.columns[0], 'asc'));
  });

  module('Handler#toggleSelectAll', () => {
    test('it selects all the loaded rows', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      assert.deepEqual(handler.selection, []);

      await handler.fetchRows();
      handler.toggleSelectAll(true);
      assert.strictEqual(handler.selection.length, 3);
    });

    test('it selects all the rows', async function (this: TestContext, assert: Assert) {
      this.rowsFetcher = new AllRowsFetcher();
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      assert.deepEqual(handler.selection, []);

      await handler.fetchRows();
      handler.toggleSelectAll(true);
      assert.strictEqual(handler.selection, 'all');
    });

    test('it clears the selected rows', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      assert.deepEqual(handler.selection, []);
      await handler.fetchRows();

      handler.toggleSelectAll(true);
      handler.toggleSelectAll(false);

      assert.deepEqual(handler.selection, []);
    });
  });

  test('Handler#selectAllGlobal', async function (this: TestContext, assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    populateSelectionAndExclusionHandler(handler);
    assert.strictEqual(handler.selection.length, 1);
    assert.strictEqual(handler.exclusion.length, 1);

    handler.selectAllGlobal();
    assert.strictEqual(handler.selection, 'all');
    assert.deepEqual(handler.exclusion, []);
  });

  test('Handler#clearSelection', async function (this: TestContext, assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    populateSelectionAndExclusionHandler(handler);
    assert.strictEqual(handler.selection.length, 1);
    assert.strictEqual(handler.exclusion.length, 1);

    handler.clearSelection();
    assert.deepEqual(handler.selection, []);
    assert.deepEqual(handler.exclusion, []);
  });

  test('Handler#updateSelection', async function (this: TestContext, assert: Assert) {
    const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
    await handler.fetchRows();

    assert.deepEqual(handler.selection, []);

    handler.updateSelection(handler.rows[0]);
    assert.deepEqual(handler.selection, [handler.rows[0]]);

    handler.updateSelection(handler.rows[0]);
    assert.deepEqual(handler.selection, []);
  });

  module('Handler#updateSelectionRange', (hooks) => {
    hooks.beforeEach(function (this: TestContext) {
      this.handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      this.handler.rows = buildRows([1, 2, 3, 4, 5, 6]);
      this.handler.rowsMeta = { total: 12 };
    });

    module('in array mode', () => {
      test('it selects the rows between the anchor and a row below it', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[1]);

        assert.true(this.handler.updateSelectionRange(this.handler.rows[4]));
        assert.deepEqual(this.handler.selection, this.handler.rows.slice(1, 5));
      });

      test('it selects the rows between the anchor and a row above it', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[4]);

        assert.true(this.handler.updateSelectionRange(this.handler.rows[1]));
        assert.deepEqual(this.handler.selection, this.handler.rows.slice(1, 5));
      });

      test('it keeps the rows selected outside of the range', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[5]);
        this.handler.updateSelection(this.handler.rows[0]);

        this.handler.updateSelectionRange(this.handler.rows[2]);

        assert.deepEqual(this.handler.selection, [this.handler.rows[5], ...this.handler.rows.slice(0, 3)]);
      });

      test('it unselects the range when the anchor has just been unselected', function (this: TestContext, assert: Assert) {
        this.handler.selection = [...this.handler.rows];
        this.handler.updateSelection(this.handler.rows[1]);

        this.handler.updateSelectionRange(this.handler.rows[4]);

        assert.deepEqual(this.handler.selection, [this.handler.rows[0], this.handler.rows[5]]);
      });

      test('it applies the state of the anchor, whatever the state of the clicked row', function (this: TestContext, assert: Assert) {
        this.handler.selection = [...this.handler.rows];
        this.handler.updateSelection(this.handler.rows[4]);
        this.handler.updateSelection(this.handler.rows[2]);

        this.handler.updateSelectionRange(this.handler.rows[4]);

        assert.deepEqual(this.handler.selection, [this.handler.rows[0], this.handler.rows[1], this.handler.rows[5]]);
      });

      test('it uses the clicked row as the next anchor', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[0]);
        this.handler.updateSelectionRange(this.handler.rows[1]);

        this.handler.updateSelectionRange(this.handler.rows[3]);

        assert.deepEqual(this.handler.selection, this.handler.rows.slice(0, 4));
      });

      test('it includes the rows being loaded', function (this: TestContext, assert: Assert) {
        this.handler.rows[2]._isLoading = true;
        this.handler.updateSelection(this.handler.rows[1]);

        this.handler.updateSelectionRange(this.handler.rows[3]);

        assert.deepEqual(this.handler.selection, this.handler.rows.slice(1, 4));
      });

      test('it switches to the global mode when the range completes the selection', function (this: TestContext, assert: Assert) {
        this.handler.rowsMeta = { total: 6 };
        this.handler.updateSelection(this.handler.rows[0]);

        this.handler.updateSelectionRange(this.handler.rows[5]);

        assert.strictEqual(this.handler.selection, 'all');
      });

      test('it stays in array mode when an unselected range leaves as many rows as the total', function (this: TestContext, assert: Assert) {
        const rowsFromPreviousFilters = buildRows([20, 21]);
        this.handler.rowsMeta = { total: 6 };
        this.handler.selection = [...rowsFromPreviousFilters, ...this.handler.rows];
        this.handler.updateSelection(this.handler.rows[0]);

        this.handler.updateSelectionRange(this.handler.rows[1]);

        assert.deepEqual(this.handler.selection, [...rowsFromPreviousFilters, ...this.handler.rows.slice(2)]);
      });
    });

    module('in global mode', (hooks) => {
      hooks.beforeEach(function (this: TestContext) {
        this.handler.selectAllGlobal();
      });

      test('it excludes the range when the anchor has just been excluded', function (this: TestContext, assert: Assert) {
        this.handler.updateExclusion(this.handler.rows[1]);

        assert.true(this.handler.updateSelectionRange(this.handler.rows[4]));
        assert.strictEqual(this.handler.selection, 'all');
        assert.deepEqual(this.handler.exclusion, this.handler.rows.slice(1, 5));
      });

      test('it restores the range when the anchor has just been restored', function (this: TestContext, assert: Assert) {
        this.handler.exclusion = this.handler.rows.slice(1, 5);
        this.handler.updateExclusion(this.handler.rows[2]);

        this.handler.updateSelectionRange(this.handler.rows[3]);

        assert.deepEqual(this.handler.exclusion, [this.handler.rows[1], this.handler.rows[4]]);
      });

      test('it clears the selection when the range excludes every row', function (this: TestContext, assert: Assert) {
        this.handler.rowsMeta = { total: 6 };
        this.handler.updateExclusion(this.handler.rows[0]);

        this.handler.updateSelectionRange(this.handler.rows[5]);

        assert.deepEqual(this.handler.selection, []);
        assert.deepEqual(this.handler.exclusion, []);
      });
    });

    module('when no range can be applied', () => {
      test('it returns false without any anchor', function (this: TestContext, assert: Assert) {
        assert.false(this.handler.updateSelectionRange(this.handler.rows[3]));
        assert.deepEqual(this.handler.selection, []);
      });

      test('it returns false when the clicked row is the anchor', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[3]);

        assert.false(this.handler.updateSelectionRange(this.handler.rows[3]));
        assert.deepEqual(this.handler.selection, [this.handler.rows[3]]);
      });

      test('it returns false when the anchor is unselected and nothing is selected in the range', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[1]);
        this.handler.updateSelection(this.handler.rows[1]);

        assert.false(this.handler.updateSelectionRange(this.handler.rows[4]));
        assert.deepEqual(this.handler.selection, []);
      });

      test('it returns false when the anchor is selected and the whole range is selected', function (this: TestContext, assert: Assert) {
        this.handler.selection = this.handler.rows.slice(0, 4);
        this.handler.updateSelection(this.handler.rows[4]);

        assert.false(this.handler.updateSelectionRange(this.handler.rows[1]));
        assert.deepEqual(this.handler.selection, this.handler.rows.slice(0, 5));
      });

      test('it returns false in global mode when no row of the range is excluded', function (this: TestContext, assert: Assert) {
        this.handler.selectAllGlobal();
        this.handler.updateExclusion(this.handler.rows[1]);
        this.handler.updateExclusion(this.handler.rows[1]);

        assert.false(this.handler.updateSelectionRange(this.handler.rows[4]));
        assert.deepEqual(this.handler.exclusion, []);
      });

      test('it returns false once the rows have been replaced', async function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[1]);

        await this.handler.resetRows();

        assert.false(this.handler.updateSelectionRange(this.handler.rows[2]));
      });

      test('it returns false when the anchor has been removed from the table', function (this: TestContext, assert: Assert) {
        const anchor = this.handler.rows[1];
        this.handler.updateSelection(anchor);
        this.handler.removeRow(anchor.record_id);

        assert.false(this.handler.updateSelectionRange(this.handler.rows[3]));
        assert.deepEqual(this.handler.selection, [anchor]);
      });

      test('it returns false after Handler#clearSelection', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[1]);
        this.handler.clearSelection();

        assert.false(this.handler.updateSelectionRange(this.handler.rows[3]));
      });

      test('it returns false after Handler#selectAllGlobal', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[1]);
        this.handler.selectAllGlobal();

        assert.false(this.handler.updateSelectionRange(this.handler.rows[3]));
      });

      test('it returns false after Handler#toggleSelectAll on the loaded rows', function (this: TestContext, assert: Assert) {
        this.handler.updateSelection(this.handler.rows[1]);
        this.handler.toggleSelectAll(true);

        assert.false(this.handler.updateSelectionRange(this.handler.rows[3]));
      });
    });

    test('the anchor still applies after rows have been prepended', function (this: TestContext, assert: Assert) {
      const [, anchor, thirdRow, fourthRow] = this.handler.rows;
      this.handler.updateSelection(anchor);
      this.handler.prependRows(buildRows([7]));

      this.handler.updateSelectionRange(fourthRow);

      assert.deepEqual(this.handler.selection, [anchor, thirdRow, fourthRow]);
    });
  });

  module('Handler#onBottomReached', function (hooks) {
    hooks.beforeEach(function (this: TestContext) {
      this.handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      this.fetchRowsSpy = sinon.spy(this.handler, 'fetchRows');
    });

    test('it does nothing if the maximum rows have been loaded already', async function (this: TestContext, assert: Assert) {
      sinon
        .stub(this.rowsFetcher, 'fetch')
        .callsFake((_: number, _1: number) => Promise.resolve({ rows: [], meta: { total: 0 } }));

      await this.handler.fetchRows();

      this.handler.onBottomReached();

      assert.ok(this.fetchRowsSpy.calledOnce);
    });

    test('it calls the Handler#fetchRows method if there are more rows to be fetched', async function (this: TestContext, assert: Assert) {
      await this.handler.fetchRows();
      this.handler.onBottomReached();

      assert.ok(this.fetchRowsSpy.calledTwice);
    });
  });

  module('Handler#fetchFacets', function () {
    test('it calls the fetchFacets method of the manager correctly', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const fetchFacetsSpy = sinon.spy(this.tableManager, 'fetchFacets');
      const resp = await handler.fetchFacets('foo', 'id');

      assert.ok(fetchFacetsSpy.calledOnceWithExactly('foo', 'id', undefined));
      assert.deepEqual(resp, {
        facets: [
          {
            identifier: 'band:1',
            payload: {
              name: 'The Foo Fighters'
            },
            count: 29
          },
          {
            identifier: 'band:2',
            payload: {
              name: 'Arctic Monkeys'
            },
            count: 4
          }
        ],
        filtering_key: 'id'
      });
    });
  });

  module('Handler#updateRowById', function () {
    test('it skips the row refresh if the record_id is not loaded yet', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const fetchByIdSpy = sinon.spy(this.rowsFetcher, 'fetchById');
      await handler.fetchRows();

      assert.strictEqual(handler.rows.find((r) => r.record_id === 12)!.bar, 'hello');
      await handler.updateRowById(667);

      assert.ok(fetchByIdSpy.notCalled);
      assert.strictEqual(handler.rows.find((r) => r.record_id === 12)!.bar, 'hello');
    });

    test('it calls the updateRowById method of the manager correctly', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const fetchByIdSpy = sinon.spy(this.rowsFetcher, 'fetchById');
      await handler.fetchRows();

      assert.strictEqual(handler.rows.find((r) => r.record_id === 12)!.bar, 'hello');
      await handler.updateRowById(12);

      assert.ok(fetchByIdSpy.calledOnceWithExactly(12));
      assert.strictEqual(handler.rows.find((r) => r.record_id === 12)!.bar, 'world');
    });
  });

  module('Handler#toggleRowLoadingState', function () {
    test('it skips if the record_id is not loaded yet', async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      await handler.fetchRows();

      assert.strictEqual(handler.rows.find((r) => r.record_id === 12)!._isLoading, undefined);
      await handler.toggleRowLoadingState(667);
      assert.strictEqual(handler.rows.find((r) => r.record_id === 12)!._isLoading, undefined);
    });

    test("calling the method properly updates the row's loading state", async function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      await handler.fetchRows();

      assert.strictEqual(handler.rows.find((r) => r.record_id === 12)!._isLoading, undefined);
      await handler.toggleRowLoadingState(12);
      assert.true(handler.rows.find((r) => r.record_id === 12)!._isLoading);
    });
  });

  module('Handler#teardown', function () {
    test('the currentPage is properly reset', function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);

      handler.currentPage = 2;
      assert.strictEqual(handler.currentPage, 2);

      handler.teardown();

      assert.strictEqual(handler.currentPage, 1);
    });
  });

  module('Events', function () {
    test('Handler#on - callbacks are called properly when an event is subscribed to', function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      assert.expect(1);
      handler.on('row-click', (row: Row) => {
        assert.strictEqual(row, handler.rows[0]);
      });

      handler.triggerEvent('row-click', handler.rows[0]);
    });

    test('Handler#off - unsubscribes the callback so it is no longer called', function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const callback = sinon.spy();

      handler.on('row-click', callback);
      handler.off('row-click', callback);
      handler.triggerEvent('row-click', handler.rows[0]);

      assert.ok(callback.notCalled);
    });

    test('Handler#off - only removes the targeted callback and leaves other listeners intact', function (this: TestContext, assert: Assert) {
      const handler = new TableHandler(getContext(), this.tableManager, this.rowsFetcher);
      const removedCallback = sinon.spy();
      const remainingCallback = sinon.spy();

      handler.on('row-click', removedCallback);
      handler.on('row-click', remainingCallback);
      handler.off('row-click', removedCallback);
      handler.triggerEvent('row-click', handler.rows[0]);

      assert.ok(removedCallback.notCalled);
      assert.ok(remainingCallback.calledOnce);
    });
  });

  function buildRows(recordIds: number[]): Row[] {
    return recordIds.map((recordId) => ({
      influencerId: recordId,
      recordId,
      record_id: recordId,
      holderId: 57,
      holderType: 'list'
    }));
  }

  function populateSelectionAndExclusionHandler(handler: TableHandler): void {
    const row = {
      influencerId: 42,
      recordId: 12,
      record_id: 12,
      holderId: 57,
      holderType: 'list',
      foo: 'ekip',
      bar: 'hello',
      total: 123,
      date: 1_643_386_394
    };
    handler.selection = [row];
    handler.exclusion = [row];
  }

  function stubFetchRowForDuplication(handler: TableHandler): void {
    sinon
      .stub(handler.rowsFetcher, 'fetch')
      .onFirstCall()
      .resolves({
        rows: [
          {
            influencerId: 42,
            recordId: 12,
            record_id: 12,
            holderId: 57,
            holderType: 'list',
            foo: 'ekip',
            bar: 'hello',
            total: 123,
            date: 1_643_386_394
          },
          {
            influencerId: 43,
            recordId: 13,
            record_id: 13,
            holderId: 57,
            holderType: 'list',
            foo: 'second',
            bar: 'second bar',
            total: 123_123,
            date: 0
          }
        ],
        meta: { total: 12 }
      })
      .onSecondCall()
      .resolves({
        rows: [
          {
            influencerId: 42,
            recordId: 12,
            record_id: 12,
            holderId: 57,
            holderType: 'list',
            foo: 'second duplication',
            bar: 'duplicate row',
            total: 123,
            date: 1_643_386_394
          },
          {
            influencerId: 44,
            recordId: 14,
            record_id: 14,
            holderId: 69,
            holderType: 'list',
            foo: 'third',
            bar: 'third bar',
            total: 123_123,
            date: 0
          }
        ],
        meta: { total: 12 }
      });
  }
});
