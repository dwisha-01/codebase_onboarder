import type { ArchitectureResponse, TechnologySignal } from '@onboarder/shared';
import type { DetectedConfig } from '../ingestion/config-detect.js';
import type { ParsedManifest } from '../ingestion/manifests.js';
import { normalizePythonDistribution } from '../analysis/stdlib.js';
import type { GraphEdgeData, GraphNodeData } from './build.js';

/** Monorepo-style containers whose children are the real modules (apps/web, packages/ui, src/api...). */
const CONTAINERS = new Set([
  'apps',
  'packages',
  'services',
  'libs',
  'modules',
  'plugins',
  'crates',
  'cmd',
  'src',
  'lib',
  'app',
  'internal',
  'pkg',
]);

/** Directory group used for the module map: "(root)", "docs", "apps/web", "src/api"... */
export function groupOf(filePath: string): string {
  const segments = filePath.split('/');
  if (segments.length === 1) return '(root)';
  if (segments.length > 2 && CONTAINERS.has(segments[0]!.toLowerCase()))
    return `${segments[0]}/${segments[1]}`;
  return segments[0]!;
}

export const LAYERS = [
  'routes',
  'controllers',
  'services',
  'models',
  'ui',
  'middleware',
  'config',
  'utilities',
  'tests',
] as const;
export type Layer = (typeof LAYERS)[number];

interface LayerRule {
  layer: Layer;
  directories: string[];
  file?: RegExp;
}

const LAYER_RULES: LayerRule[] = [
  {
    layer: 'tests',
    directories: ['test', 'tests', '__tests__', 'spec', 'specs', 'e2e', 'testing'],
    file: /\.(test|spec)\.[^.]+$|_test\.(go|py)$|^test_.+\.py$|Tests?\.(java|kt|cs)$/,
  },
  {
    layer: 'routes',
    directories: ['routes', 'router', 'routers', 'endpoints', 'urls'],
    file: /^(routes?|router|urls|endpoints)\.\w+$/i,
  },
  {
    layer: 'controllers',
    directories: ['controllers', 'controller', 'handlers', 'handler', 'resolvers'],
    file: /controller|handler|resolver/i,
  },
  { layer: 'middleware', directories: ['middleware', 'middlewares'], file: /middleware/i },
  {
    layer: 'services',
    directories: [
      'services',
      'service',
      'usecases',
      'use-cases',
      'use_cases',
      'domain',
      'business',
    ],
    file: /service|usecase/i,
  },
  {
    layer: 'models',
    directories: [
      'models',
      'model',
      'entities',
      'entity',
      'repositories',
      'repository',
      'repos',
      'dao',
      'db',
      'database',
      'migrations',
      'schemas',
      'prisma',
    ],
    file: /model|entity|repository|schema|dao/i,
  },
  {
    layer: 'ui',
    directories: [
      'components',
      'pages',
      'layouts',
      'screens',
      'widgets',
      'ui',
      'templates',
      'views',
    ],
    file: /\.(tsx|jsx|vue|svelte)$/,
  },
  {
    layer: 'config',
    directories: ['config', 'configs', 'settings'],
    file: /^(config|settings|configuration)\.\w+$/i,
  },
  {
    layer: 'utilities',
    directories: ['utils', 'util', 'helpers', 'helper', 'common', 'shared'],
    file: /^(utils?|helpers?)\.\w+$/i,
  },
];

/** Assigns a source file to a layer from its folders, file name, and detected endpoints. */
export function layerOf(
  filePath: string,
  endpointCount: number,
): { layer: Layer; evidence: string } | null {
  const segments = filePath.split('/');
  const base = segments[segments.length - 1]!;
  const dirs = segments.slice(0, -1).map((d) => d.toLowerCase());
  for (const rule of LAYER_RULES) {
    if (rule.layer === 'routes' && endpointCount > 0)
      return { layer: 'routes', evidence: 'defines HTTP endpoints' };
    const dir = dirs.find((d) => rule.directories.includes(d));
    if (
      dir &&
      !(rule.layer === 'ui' && dir === 'views' && !/\.(tsx|jsx|vue|svelte|html)$/.test(base))
    ) {
      return { layer: rule.layer, evidence: `in a "${dir}" folder` };
    }
    if (rule.file?.test(base)) return { layer: rule.layer, evidence: `file name "${base}"` };
  }
  // Server-side "views" folders (Django, Flask) handle requests: controller-like.
  if (dirs.includes('views') || base === 'views.py')
    return { layer: 'controllers', evidence: 'request handlers in "views"' };
  return null;
}

interface TechnologyRule {
  name: string;
  category: string;
  npm?: string[];
  pypi?: string[];
  /** Maven/Gradle group prefixes. */
  jvm?: string[];
  go?: string[];
  cargo?: string[];
  gems?: string[];
  composer?: string[];
  /** Tools from config detection (Phase 2). */
  configTools?: string[];
}

const TECHNOLOGY_RULES: TechnologyRule[] = [
  { name: 'TypeScript', category: 'language', npm: ['typescript'], configTools: ['TypeScript'] },
  { name: 'React', category: 'frontend', npm: ['react'] },
  { name: 'Next.js', category: 'framework', npm: ['next'], configTools: ['Next.js'] },
  { name: 'Vue', category: 'frontend', npm: ['vue'] },
  { name: 'Nuxt', category: 'framework', npm: ['nuxt'], configTools: ['Nuxt'] },
  {
    name: 'Svelte',
    category: 'frontend',
    npm: ['svelte', '@sveltejs/kit'],
    configTools: ['SvelteKit'],
  },
  { name: 'Angular', category: 'frontend', npm: ['@angular/core'], configTools: ['Angular'] },
  { name: 'Express', category: 'backend', npm: ['express'] },
  { name: 'Fastify', category: 'backend', npm: ['fastify'] },
  { name: 'NestJS', category: 'backend', npm: ['@nestjs/core'] },
  { name: 'Koa', category: 'backend', npm: ['koa'] },
  { name: 'Hono', category: 'backend', npm: ['hono'] },
  { name: 'Vite', category: 'build', npm: ['vite'], configTools: ['Vite'] },
  { name: 'webpack', category: 'build', npm: ['webpack'], configTools: ['webpack'] },
  {
    name: 'Tailwind CSS',
    category: 'styling',
    npm: ['tailwindcss'],
    configTools: ['Tailwind CSS'],
  },
  { name: 'Jest', category: 'testing', npm: ['jest'], configTools: ['Jest'] },
  { name: 'Vitest', category: 'testing', npm: ['vitest'], configTools: ['Vitest'] },
  { name: 'Mocha', category: 'testing', npm: ['mocha'] },
  {
    name: 'Playwright',
    category: 'testing',
    npm: ['@playwright/test', 'playwright'],
    configTools: ['Playwright'],
  },
  { name: 'Cypress', category: 'testing', npm: ['cypress'], configTools: ['Cypress'] },
  { name: 'Prisma', category: 'data', npm: ['prisma', '@prisma/client'] },
  { name: 'TypeORM', category: 'data', npm: ['typeorm'] },
  { name: 'Sequelize', category: 'data', npm: ['sequelize'] },
  { name: 'Mongoose', category: 'data', npm: ['mongoose'] },
  { name: 'Drizzle ORM', category: 'data', npm: ['drizzle-orm'] },
  {
    name: 'GraphQL',
    category: 'api',
    npm: ['graphql', '@apollo/server', 'apollo-server'],
    pypi: ['graphene', 'strawberry-graphql'],
  },
  { name: 'Django', category: 'backend', pypi: ['django'] },
  { name: 'Flask', category: 'backend', pypi: ['flask'] },
  { name: 'FastAPI', category: 'backend', pypi: ['fastapi'] },
  { name: 'SQLAlchemy', category: 'data', pypi: ['sqlalchemy'] },
  { name: 'Pydantic', category: 'library', pypi: ['pydantic'] },
  { name: 'Celery', category: 'jobs', pypi: ['celery'] },
  { name: 'pytest', category: 'testing', pypi: ['pytest'], configTools: ['pytest'] },
  { name: 'Spring Boot', category: 'backend', jvm: ['org.springframework.boot'] },
  { name: 'Spring', category: 'backend', jvm: ['org.springframework'] },
  { name: 'Hibernate', category: 'data', jvm: ['org.hibernate'] },
  { name: 'JUnit', category: 'testing', jvm: ['org.junit', 'junit'] },
  { name: 'Gin', category: 'backend', go: ['github.com/gin-gonic/gin'] },
  { name: 'Echo', category: 'backend', go: ['github.com/labstack/echo'] },
  { name: 'chi', category: 'backend', go: ['github.com/go-chi/chi'] },
  { name: 'Fiber', category: 'backend', go: ['github.com/gofiber/fiber'] },
  { name: 'GORM', category: 'data', go: ['gorm.io/gorm'] },
  { name: 'Actix Web', category: 'backend', cargo: ['actix-web'] },
  { name: 'Axum', category: 'backend', cargo: ['axum'] },
  { name: 'Tokio', category: 'library', cargo: ['tokio'] },
  { name: 'Ruby on Rails', category: 'backend', gems: ['rails'] },
  { name: 'Laravel', category: 'backend', composer: ['laravel/framework'] },
  { name: 'Redis', category: 'data', npm: ['redis', 'ioredis'], pypi: ['redis'] },
  {
    name: 'PostgreSQL',
    category: 'data',
    npm: ['pg', 'postgres'],
    pypi: ['psycopg2', 'psycopg2-binary', 'psycopg', 'asyncpg'],
  },
  { name: 'MongoDB', category: 'data', npm: ['mongodb'], pypi: ['pymongo', 'motor'] },
  { name: 'Docker', category: 'deployment', configTools: ['Docker', 'Docker Compose'] },
  { name: 'GitHub Actions', category: 'ci', configTools: ['GitHub Actions'] },
  { name: 'GitLab CI', category: 'ci', configTools: ['GitLab CI'] },
  { name: 'Kubernetes/Helm', category: 'deployment', configTools: ['Kubernetes/Helm'] },
  { name: 'Terraform', category: 'deployment', configTools: ['Terraform'] },
  { name: 'ESLint', category: 'tooling', npm: ['eslint'], configTools: ['ESLint'] },
  { name: 'Prettier', category: 'tooling', npm: ['prettier'], configTools: ['Prettier'] },
];

const MAX_EVIDENCE = 5;

/** Technologies with the files that show them: manifests that declare them, config files, and imports. */
export function detectTechnologies(
  manifests: ParsedManifest[],
  configs: DetectedConfig[],
  externalImports: { packageName: string; path: string }[],
): TechnologySignal[] {
  const importsByPackage = new Map<string, Set<string>>();
  for (const imp of externalImports) {
    const set = importsByPackage.get(imp.packageName) ?? new Set();
    set.add(imp.path);
    importsByPackage.set(imp.packageName, set);
  }
  const signals: TechnologySignal[] = [];
  for (const rule of TECHNOLOGY_RULES) {
    const evidence: { path: string; reason: string }[] = [];
    const names = new Set<string>();
    for (const manifest of manifests) {
      for (const dep of manifest.dependencies) {
        const matches =
          (manifest.ecosystem === 'npm' && rule.npm?.includes(dep.name)) ||
          (manifest.ecosystem === 'pypi' &&
            rule.pypi?.includes(normalizePythonDistribution(dep.name))) ||
          ((manifest.ecosystem === 'maven' || manifest.ecosystem === 'gradle') &&
            rule.jvm?.some(
              (g) => dep.name === g || dep.name.startsWith(`${g}:`) || dep.name.startsWith(`${g}.`),
            )) ||
          (manifest.ecosystem === 'go' &&
            rule.go?.some((m) => dep.name === m || dep.name.startsWith(`${m}/`))) ||
          (manifest.ecosystem === 'cargo' && rule.cargo?.includes(dep.name)) ||
          (manifest.ecosystem === 'rubygems' && rule.gems?.includes(dep.name)) ||
          (manifest.ecosystem === 'composer' && rule.composer?.includes(dep.name));
        if (matches) {
          names.add(dep.name);
          evidence.push({
            path: manifest.path,
            reason: `declares ${dep.name}${dep.version ? ` ${dep.version}` : ''} (${dep.scope})`,
          });
        }
      }
    }
    for (const config of configs) {
      if (rule.configTools?.includes(config.tool))
        evidence.push({ path: config.path, reason: `${config.tool} configuration` });
    }
    for (const name of names) {
      const files =
        importsByPackage.get(name) ?? importsByPackage.get(normalizePythonDistribution(name));
      if (files && files.size > 0) {
        const first = [...files].sort()[0]!;
        evidence.push({
          path: first,
          reason: `imported in ${files.size} file${files.size === 1 ? '' : 's'}`,
        });
      }
    }
    if (evidence.length > 0)
      signals.push({
        name: rule.name,
        category: rule.category,
        evidence: evidence.slice(0, MAX_EVIDENCE),
      });
  }
  // Spring Boot implies Spring: keep only the more specific one when both matched on the same evidence.
  return signals.filter(
    (s) => !(s.name === 'Spring' && signals.some((o) => o.name === 'Spring Boot')),
  );
}

export interface ArchitectureInput {
  nodes: (GraphNodeData & { layer: Layer | null; layerEvidence: string | null })[];
  edges: GraphEdgeData[];
  technologies: TechnologySignal[];
  entryPoints: Map<string, string[]>;
}

const MAX_LAYER_FILES = 50;

export function buildArchitecture(
  input: ArchitectureInput,
): Omit<ArchitectureResponse, 'note' | 'layerEdges'> {
  const layers = LAYERS.map((layer) => {
    const members = input.nodes.filter((n) => n.layer === layer);
    const evidence = [...new Set(members.map((n) => n.layerEvidence!).filter(Boolean))].slice(0, 5);
    return {
      layer,
      fileCount: members.length,
      files: members.slice(0, MAX_LAYER_FILES).map((n) => n.path),
      evidence,
    };
  }).filter((l) => l.fileCount > 0);

  const groupOfPath = new Map(input.nodes.map((n) => [n.path, groupOf(n.path)]));
  const groups = new Map<
    string,
    { files: number; languages: Set<string>; internal: number; outgoing: Map<string, number> }
  >();
  for (const node of input.nodes) {
    const key = groupOfPath.get(node.path)!;
    const group = groups.get(key) ?? {
      files: 0,
      languages: new Set(),
      internal: 0,
      outgoing: new Map(),
    };
    group.files++;
    if (node.language) group.languages.add(node.language);
    groups.set(key, group);
  }
  for (const edge of input.edges) {
    const from = groupOfPath.get(edge.source);
    const to = groupOfPath.get(edge.target);
    if (!from || !to) continue;
    const group = groups.get(from)!;
    if (from === to) group.internal++;
    else group.outgoing.set(to, (group.outgoing.get(to) ?? 0) + 1);
  }

  return {
    layers,
    groups: [...groups.entries()]
      .sort((a, b) => b[1].files - a[1].files || (a[0] < b[0] ? -1 : 1))
      .map(([group, g]) => ({
        group,
        fileCount: g.files,
        languages: [...g.languages].sort(),
        internalEdges: g.internal,
        outgoing: [...g.outgoing.entries()]
          .sort((a, b) => b[1] - a[1] || (a[0] < b[0] ? -1 : 1))
          .map(([target, edges]) => ({ group: target, edges })),
      })),
    technologies: input.technologies,
    entryPoints: [...input.entryPoints.entries()]
      .sort((a, b) => (a[0] < b[0] ? -1 : 1))
      .map(([p, reasons]) => ({ path: p, reasons })),
  };
}
