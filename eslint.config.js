// ESLint flat config — typescript-eslint recommended をそのまま使う
import tseslint from 'typescript-eslint';

export default tseslint.config(
  {
    ignores: ['dist/**', 'node_modules/**', 'site/**', 'create-draft/template/**'],
  },
  ...tseslint.configs.recommended,
);
