// @ts-check
import { defineConfig } from 'eslint/config';
import upfluence from '@upfluence/w-conf/eslint';

export default defineConfig(...upfluence, {
  rules: {
    // TODO(eslint-wave-2): re-enable, 1 report left (ember-cli-code-coverage required in index.js)
    'n/no-unpublished-require': 'off'
  }
});