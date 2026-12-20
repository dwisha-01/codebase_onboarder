export type ConfigCategory =
  | 'container'
  | 'typescript'
  | 'bundler'
  | 'framework'
  | 'lint'
  | 'format'
  | 'test'
  | 'ci'
  | 'environment'
  | 'build'
  | 'editor'
  | 'deployment';

export interface DetectedConfig {
  path: string;
  category: ConfigCategory;
  /** Human-readable tool name, e.g. "Vite", "GitHub Actions". */
  tool: string;
}

interface Rule {
  category: ConfigCategory;
  tool: string;
  /** Matches the lower-case base name, or the full lower-case path when `matchPath` is set. */
  pattern: RegExp;
  matchPath?: boolean;
}

const JS_EXT = '(?:js|cjs|mjs|ts|cts|mts)';

const RULES: Rule[] = [
  {
    category: 'container',
    tool: 'Docker',
    pattern: /^(dockerfile|containerfile)(\..+)?$|\.dockerfile$/,
  },
  {
    category: 'container',
    tool: 'Docker Compose',
    pattern: /^(docker-)?compose(\.[\w-]+)?\.ya?ml$/,
  },
  { category: 'container', tool: 'Docker', pattern: /^\.dockerignore$/ },
  { category: 'typescript', tool: 'TypeScript', pattern: /^tsconfig(\.[\w-]+)?\.json$/ },
  { category: 'typescript', tool: 'JavaScript (jsconfig)', pattern: /^jsconfig(\.[\w-]+)?\.json$/ },
  { category: 'bundler', tool: 'Vite', pattern: new RegExp(`^vite\\.config\\.${JS_EXT}$`) },
  {
    category: 'bundler',
    tool: 'webpack',
    pattern: new RegExp(
      `^webpack(\\.[\\w-]+)?\\.config\\.${JS_EXT}$|^webpack\\.config\\.${JS_EXT}$`,
    ),
  },
  { category: 'bundler', tool: 'Rollup', pattern: new RegExp(`^rollup\\.config\\.${JS_EXT}$`) },
  { category: 'bundler', tool: 'esbuild', pattern: new RegExp(`^esbuild\\.config\\.${JS_EXT}$`) },
  { category: 'bundler', tool: 'tsup', pattern: new RegExp(`^tsup\\.config\\.${JS_EXT}$`) },
  {
    category: 'bundler',
    tool: 'Babel',
    pattern: /^(\.babelrc(\.json|\.js)?|babel\.config\.(js|cjs|mjs|json))$/,
  },
  { category: 'framework', tool: 'Next.js', pattern: new RegExp(`^next\\.config\\.${JS_EXT}$`) },
  { category: 'framework', tool: 'Nuxt', pattern: new RegExp(`^nuxt\\.config\\.${JS_EXT}$`) },
  {
    category: 'framework',
    tool: 'SvelteKit',
    pattern: new RegExp(`^svelte\\.config\\.${JS_EXT}$`),
  },
  { category: 'framework', tool: 'Astro', pattern: new RegExp(`^astro\\.config\\.${JS_EXT}$`) },
  { category: 'framework', tool: 'Angular', pattern: /^angular\.json$/ },
  {
    category: 'framework',
    tool: 'Tailwind CSS',
    pattern: new RegExp(`^tailwind\\.config\\.${JS_EXT}$`),
  },
  {
    category: 'framework',
    tool: 'PostCSS',
    pattern: new RegExp(`^postcss\\.config\\.${JS_EXT}$|^\\.postcssrc(\\.json)?$`),
  },
  { category: 'framework', tool: 'Django', pattern: /^manage\.py$/ },
  {
    category: 'lint',
    tool: 'ESLint',
    pattern: new RegExp(`^\\.eslintrc(\\.(js|cjs|json|ya?ml))?$|^eslint\\.config\\.${JS_EXT}$`),
  },
  { category: 'lint', tool: 'Biome', pattern: /^biome\.jsonc?$/ },
  { category: 'lint', tool: 'Ruff', pattern: /^\.?ruff\.toml$/ },
  { category: 'lint', tool: 'Flake8', pattern: /^\.flake8$/ },
  { category: 'lint', tool: 'Pylint', pattern: /^\.pylintrc$/ },
  { category: 'lint', tool: 'RuboCop', pattern: /^\.rubocop\.ya?ml$/ },
  { category: 'lint', tool: 'golangci-lint', pattern: /^\.golangci\.ya?ml$/ },
  { category: 'lint', tool: 'Stylelint', pattern: /^\.stylelintrc(\.\w+)?$/ },
  {
    category: 'format',
    tool: 'Prettier',
    pattern: /^\.prettierrc(\.\w+)?$|^prettier\.config\.(js|cjs|mjs)$/,
  },
  { category: 'format', tool: 'rustfmt', pattern: /^\.?rustfmt\.toml$/ },
  { category: 'test', tool: 'Jest', pattern: new RegExp(`^jest\\.config\\.${JS_EXT}$`) },
  {
    category: 'test',
    tool: 'Vitest',
    pattern: new RegExp(`^vitest(\\.[\\w-]+)?\\.config\\.${JS_EXT}$`),
  },
  {
    category: 'test',
    tool: 'Playwright',
    pattern: new RegExp(`^playwright\\.config\\.${JS_EXT}$`),
  },
  { category: 'test', tool: 'Cypress', pattern: new RegExp(`^cypress\\.config\\.${JS_EXT}$`) },
  { category: 'test', tool: 'pytest', pattern: /^(pytest\.ini|conftest\.py)$/ },
  { category: 'test', tool: 'tox', pattern: /^tox\.ini$/ },
  {
    category: 'ci',
    tool: 'GitHub Actions',
    pattern: /^\.github\/workflows\/[^/]+\.ya?ml$/,
    matchPath: true,
  },
  { category: 'ci', tool: 'GitLab CI', pattern: /^\.gitlab-ci\.ya?ml$/ },
  { category: 'ci', tool: 'CircleCI', pattern: /^\.circleci\/config\.ya?ml$/, matchPath: true },
  { category: 'ci', tool: 'Travis CI', pattern: /^\.travis\.ya?ml$/ },
  { category: 'ci', tool: 'Azure Pipelines', pattern: /^azure-pipelines\.ya?ml$/ },
  { category: 'ci', tool: 'Jenkins', pattern: /^jenkinsfile$/ },
  { category: 'ci', tool: 'Bitbucket Pipelines', pattern: /^bitbucket-pipelines\.ya?ml$/ },
  {
    category: 'environment',
    tool: 'Environment example',
    pattern: /^\.env\.(example|sample|template|dist|defaults)$|^env\.example$/,
  },
  { category: 'environment', tool: 'Node version', pattern: /^\.(nvmrc|node-version)$/ },
  { category: 'environment', tool: 'Python version', pattern: /^\.python-version$/ },
  { category: 'environment', tool: 'asdf/mise', pattern: /^\.tool-versions$|^\.?mise\.toml$/ },
  { category: 'build', tool: 'Make', pattern: /^(gnu)?makefile$/ },
  { category: 'build', tool: 'Gradle settings', pattern: /^settings\.gradle(\.kts)?$/ },
  { category: 'build', tool: 'pnpm workspace', pattern: /^pnpm-workspace\.yaml$/ },
  { category: 'build', tool: 'Turborepo', pattern: /^turbo\.json$/ },
  { category: 'build', tool: 'Nx', pattern: /^nx\.json$/ },
  { category: 'build', tool: 'Lerna', pattern: /^lerna\.json$/ },
  { category: 'editor', tool: 'EditorConfig', pattern: /^\.editorconfig$/ },
  { category: 'deployment', tool: 'Vercel', pattern: /^vercel\.json$/ },
  { category: 'deployment', tool: 'Netlify', pattern: /^netlify\.toml$/ },
  { category: 'deployment', tool: 'Heroku', pattern: /^procfile$|^app\.json$/ },
  { category: 'deployment', tool: 'Fly.io', pattern: /^fly\.toml$/ },
  {
    category: 'deployment',
    tool: 'Kubernetes/Helm',
    pattern: /^chart\.ya?ml$|^kustomization\.ya?ml$/,
  },
  { category: 'deployment', tool: 'Terraform', pattern: /\.tf$/ },
  { category: 'deployment', tool: 'Serverless Framework', pattern: /^serverless\.ya?ml$/ },
];

/** Recognizes well-known configuration files from their forward-slash paths. */
export function detectConfigFiles(paths: string[]): DetectedConfig[] {
  const detected: DetectedConfig[] = [];
  for (const path of paths) {
    const lowerPath = path.toLowerCase();
    const base = lowerPath.slice(lowerPath.lastIndexOf('/') + 1);
    const rule = RULES.find((candidate) =>
      candidate.pattern.test(candidate.matchPath ? lowerPath : base),
    );
    if (rule) detected.push({ path, category: rule.category, tool: rule.tool });
  }
  return detected;
}
