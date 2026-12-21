// @ts-nocheck

import { createSharedConfig, ignoresConfig } from '@arc/eslint-config';

export default [
  ...(await createSharedConfig({
    ignoreScriptFiles: true,
    tsconfigRootDir: import.meta.dirname,
  })),
  ignoresConfig,
];
