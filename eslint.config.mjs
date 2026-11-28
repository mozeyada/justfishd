import base from '@justfishd/config/eslint-base';

export default [
  ...base,
  {
    files: ['*.mjs', '*.js'],
  },
  {
    ignores: ['docs/**', '.railway/**'],
  },
];
