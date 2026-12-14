'use strict';

const { name, version } = require('./package');

module.exports = {
  name,
  version,

  included(parent) {
    this._super.included.apply(this, arguments);

    if (parent.project.pkg.name === name)
      // eslint-disable-next-line n/no-unpublished-require -- only required when the addon is its own host (dummy app)
      this.options.babel.plugins.push(...require('ember-cli-code-coverage').buildBabelPlugin());
  },

  isDevelopingAddon() {
    return true;
  }
};
