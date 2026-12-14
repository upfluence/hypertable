// @ts-check
import { defineConfig } from 'eslint/config';
import upfluence from '@upfluence/w-conf/eslint';

export default defineConfig(...upfluence, {
  rules: {
    // TODO(eslint-wave-2): re-enable, 3 reports left (no autofix at these sites)
    'unicorn/prefer-early-return': 'off',
    // TODO(eslint-wave-2): re-enable, 2 reports left (declaration split from its assignment by the prefer-ternary autofix)
    'prefer-const': 'off',
    // TODO(eslint-wave-2): re-enable, 1 report left (the autofix uses Array#findLast, below the iOS 15.0 floor)
    'unicorn/prefer-array-find': 'off',
    // TODO(eslint-wave-2): re-enable, 1 report left (ember-cli-code-coverage required in index.js)
    'n/no-unpublished-require': 'off',
    // TODO(eslint-wave-2): re-enable, 11 reports left (renames, reviewed on the review branch)
    'unicorn/name-replacements': 'off'
  }
});