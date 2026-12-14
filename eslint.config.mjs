// @ts-check
import { defineConfig } from 'eslint/config';
import upfluence from '@upfluence/w-conf/eslint';

export default defineConfig(...upfluence, {
  rules: {
    // TODO(eslint-wave-2): re-enable, 3 reports left (no autofix at these sites)
    'unicorn/prefer-early-return': 'off',
    // TODO(eslint-wave-2): re-enable, 2 reports left (declaration split from its assignment by the prefer-ternary autofix)
    'prefer-const': 'off'
  }
});