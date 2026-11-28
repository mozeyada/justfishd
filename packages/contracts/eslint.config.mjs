import ts from '@justfishd/config/eslint-ts';
import globals from 'globals';

export default [
  ...ts,
  {
    files: ['**/*.ts'],
    languageOptions: {
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['test/**/*.ts'],
    languageOptions: {
      globals: { ...globals.vitest },
    },
  },
];
