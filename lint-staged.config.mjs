const storefrontPrefix = 'apps/storefront/';
const sellerPrefix = 'apps/seller/';

function toRelativeFiles(files, prefix) {
  return files
    .filter((file) => file.startsWith(prefix))
    .map((file) => file.slice(prefix.length));
}

function quoteFiles(files) {
  return files.map((file) => JSON.stringify(file)).join(' ');
}

function createLintCommands({ cwd, files }) {
  if (files.length === 0) {
    return [];
  }

  const commands = [];
  const fastFiles = files.filter((file) => /\.[cm]?[jt]s$/.test(file));

  if (fastFiles.length > 0) {
    commands.push(`pnpm --dir ${cwd} exec oxlint --fix ${quoteFiles(fastFiles)}`);
  }

  commands.push(
    `pnpm --dir ${cwd} exec eslint --fix --no-warn-ignored ${quoteFiles(files)}`,
  );

  return commands;
}

export default {
  'apps/storefront/**/*.{js,ts,vue}': (files) =>
    createLintCommands({
      cwd: 'apps/storefront',
      files: toRelativeFiles(files, storefrontPrefix),
    }),
  'apps/seller/**/*.{js,ts,vue}': (files) =>
    createLintCommands({
      cwd: 'apps/seller',
      files: toRelativeFiles(files, sellerPrefix),
    }),
  'packages/**/*.{js,ts,vue}': ['pnpm lint:packages:fix'],
};
