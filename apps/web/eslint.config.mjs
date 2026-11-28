import ts from '@justfishd/config/eslint-ts';
import globals from 'globals';

export default [
  ...ts,
  {
    files: ['**/*.{ts,tsx}'],
    languageOptions: {
      globals: { ...globals.browser },
      parserOptions: {
        projectService: true,
        tsconfigRootDir: import.meta.dirname,
      },
    },
  },
  {
    files: ['**/*.{ts,tsx}'],
    rules: {
      'no-restricted-imports': [
        'error',
        {
          paths: [
            {
              name: 'pg',
              message: 'No database access in the web app (AGENTS.md rule 3).',
            },
            {
              name: 'drizzle-orm',
              message: 'No database access in the web app (AGENTS.md rule 3).',
            },
            {
              name: '@justfishd/api',
              message: 'The web app calls the API over HTTP; it never imports API internals.',
            },
          ],
        },
      ],
    },
  },
  {
    ignores: ['next-env.d.ts', '.next/**'],
  },
];
