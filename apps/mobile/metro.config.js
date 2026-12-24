// Metro (the React Native bundler) for a pnpm monorepo: watch the whole repo so the shared
// package (TypeScript source, imported with `.js` specifiers as Node ESM requires) bundles too.
const path = require('node:path');
const fs = require('node:fs');
const { getDefaultConfig } = require('expo/metro-config');

const projectRoot = __dirname;
const workspaceRoot = path.resolve(projectRoot, '../..');
const config = getDefaultConfig(projectRoot);

config.watchFolders = [workspaceRoot];
config.resolver.nodeModulesPaths = [
  path.resolve(projectRoot, 'node_modules'),
  path.resolve(workspaceRoot, 'node_modules'),
];

// `import './schemas/auth.js'` in packages/shared means `./schemas/auth.ts`.
const defaultResolve = config.resolver.resolveRequest;
config.resolver.resolveRequest = (context, moduleName, platform) => {
  if (moduleName.startsWith('.') && moduleName.endsWith('.js')) {
    const candidate = path.resolve(path.dirname(context.originModulePath), moduleName);
    const ts = candidate.replace(/\.js$/, '.ts');
    if (!fs.existsSync(candidate) && fs.existsSync(ts)) {
      return context.resolveRequest(context, moduleName.replace(/\.js$/, '.ts'), platform);
    }
  }
  return (defaultResolve ?? context.resolveRequest)(context, moduleName, platform);
};

module.exports = config;
