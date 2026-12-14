import { action, set } from '@ember/object';
import { debounce } from '@ember/runloop';
import { isPresent } from '@ember/utils';
import Component from '@glimmer/component';
import { tracked } from '@glimmer/tracking';

const SEARCH_DEBOUNCE = 500;

export default class ViewsComponent extends Component {
  @tracked isHiddenAddViewModal = true;
  @tracked isHiddenUpdateViewModal = true;
  @tracked isHiddenDeleteViewModal = true;

  @tracked newViewName = '';
  @tracked selectedView = null;
  @tracked isDeleteViewLoading = false;
  @tracked _searchQuery = '';
  @tracked filteredViews = [];

  filterViews() {
    this.filteredViews = this.args.manager.views.filter((view) =>
      view.name.toLowerCase().includes(this._searchQuery.toLowerCase())
    );
  }

  @action
  onSearchChange() {
    debounce(this, this.filterViews, SEARCH_DEBOUNCE);
  }

  @action
  addPredefinedView(view) {
    if (!this.args.manager.hooks.onAddView) {
      return;
    }

    this.args.manager.hooks.onAddView(view.name, view.table);
    set(
      this.args.manager,
      'predefinedViews',
      this.args.manager.predefinedViews.filter((predefinedView) => predefinedView !== view)
    );
    this.selectView(view);
  }

  @action
  addView() {
    if (!(this.args.manager.hooks.onAddView && isPresent(this.newViewName))) {
      return;
    }

    this.args.manager.hooks.onAddView(this.newViewName);
    this.isHiddenAddViewModal = !this.isHiddenAddViewModal;
  }

  @action
  updateView() {
    if (!(this.args.manager.hooks.onUpdateView && this.selectedView)) {
      return;
    }

    this.args.manager.hooks.onUpdateView(this.selectedView);
    this.isHiddenUpdateViewModal = !this.isHiddenUpdateViewModal;
  }

  @action
  deleteView() {
    if (!(this.args.manager.hooks.onDeleteView && this.selectedView)) {
      return;
    }

    this.isDeleteViewLoading = true;
    this.args.manager.hooks
      .onDeleteView(this.selectedView)
      .then(() => {
        this.isHiddenDeleteViewModal = !this.isHiddenDeleteViewModal;
      })
      .finally(() => {
        this.isDeleteViewLoading = true;
      });
  }

  @action
  selectView(view) {
    if (!this.args.manager.hooks.onSelectView) {
      return;
    }

    this.selectedView = view;
    this.args.manager.hooks.onSelectView(view);
  }

  @action
  toggleAddViewModal(event) {
    event?.stopPropagation();
    this.newViewName = '';
    this.isHiddenAddViewModal = !this.isHiddenAddViewModal;
  }

  @action
  toggleUpdateViewModal(selectedView) {
    this.selectedView = selectedView;
    this.isHiddenUpdateViewModal = !this.isHiddenUpdateViewModal;
  }

  @action
  toggleDeleteViewModal(selectedView) {
    this.selectedView = selectedView;
    this.isHiddenDeleteViewModal = !this.isHiddenDeleteViewModal;
  }
}
