// @ts-check
import js from '@eslint/js';
import tseslint from 'typescript-eslint';

export default tseslint.config(
  { ignores: ['dist/', 'coverage/', 'node_modules/', 'out/', '.port-source/'] },
  js.configs.recommended,
  ...tseslint.configs.strict,
  {
    rules: {
      // Data files (rubrics, payloads) are never executed.
      'no-eval': 'error',
      'no-implied-eval': 'error',
      'no-new-func': 'error',
      '@typescript-eslint/consistent-type-imports': 'error',
    },
  },
);
