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
  {
    files: ['src/routes/**/*.ts'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'pg',
              message: 'Routes have no direct database access (AGENTS.md rule 3).',
            },
            {
              name: 'drizzle-orm',
              message: 'Routes have no direct database access (AGENTS.md rule 3).',
            },
          ],
          patterns: [
            {
              group: ['../db/*', '../db/**'],
              message:
                'Routes reach the database through services and repositories, never directly (AGENTS.md rule 3).',
            },
            {
              group: ['../repositories/*', '../repositories/**'],
              message: 'Routes import services, not repositories (AGENTS.md rule 3).',
            },
          ],
        },
      ],
    },
  },
];
