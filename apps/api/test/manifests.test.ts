import { describe, expect, it } from 'vitest';
import { detectConfigFiles } from '../src/ingestion/config-detect.js';
import { isManifestPath, parseManifest, parsePep508 } from '../src/ingestion/manifests.js';

const deps = (path: string, text: string) => {
  const result = parseManifest(path, text);
  expect(result?.error).toBeNull();
  return result!;
};

describe('package.json', () => {
  it('reads name, every dependency scope, scripts and workspaces', () => {
    const result = deps(
      'package.json',
      JSON.stringify({
        name: '@acme/web',
        dependencies: { react: '^19.0.0' },
        devDependencies: { vitest: '5.0.0' },
        peerDependencies: { 'react-dom': '*' },
        optionalDependencies: { fsevents: '2.3.3' },
        scripts: { dev: 'vite', test: 'vitest run' },
        workspaces: ['packages/*'],
      }),
    );
    expect(result).toMatchObject({
      ecosystem: 'npm',
      packageName: '@acme/web',
      workspaces: ['packages/*'],
    });
    expect(result.dependencies).toEqual([
      { name: 'react', version: '^19.0.0', scope: 'runtime' },
      { name: 'vitest', version: '5.0.0', scope: 'dev' },
      { name: 'react-dom', version: '*', scope: 'peer' },
      { name: 'fsevents', version: '2.3.3', scope: 'optional' },
    ]);
    expect(result.scripts).toEqual([
      { name: 'dev', command: 'vite' },
      { name: 'test', command: 'vitest run' },
    ]);
  });

  it('supports yarn-style workspaces objects and a BOM', () => {
    const result = deps('apps/x/package.json', '\uFEFF{"workspaces":{"packages":["a/*"]}}');
    expect(result.workspaces).toEqual(['a/*']);
  });

  it('reports malformed JSON instead of throwing', () => {
    const result = parseManifest('package.json', '{ not json');
    expect(result?.error).toBeTruthy();
    expect(result?.dependencies).toEqual([]);
  });
});

describe('requirements.txt', () => {
  it('parses specifiers, extras and markers and skips options, URLs and comments', () => {
    const result = deps(
      'requirements-dev.txt',
      [
        '# comment',
        'Django>=4.2,<5  # web',
        'requests[socks]==2.31.0 ; python_version >= "3.8"',
        'numpy',
        '-r base.txt',
        '--index-url https://example.com',
        '-e .',
        'git+https://github.com/a/b.git',
        '',
      ].join('\r\n'),
    );
    expect(result.dependencies).toEqual([
      { name: 'Django', version: '>=4.2,<5', scope: 'runtime' },
      { name: 'requests', version: '==2.31.0', scope: 'runtime' },
      { name: 'numpy', version: null, scope: 'runtime' },
    ]);
  });

  it('parsePep508 handles parenthesized versions', () => {
    expect(parsePep508('foo (>=1.0)')).toEqual({ name: 'foo', version: '>=1.0' });
    expect(parsePep508('!!!')).toBeNull();
  });
});

describe('pyproject.toml', () => {
  it('reads PEP 621 metadata, optional groups, build requirements and scripts', () => {
    const result = deps(
      'pyproject.toml',
      `
[build-system]
requires = ["hatchling>=1.0"]

[project]
name = "acme"
dependencies = ["fastapi>=0.110", "uvicorn[standard]"]

[project.optional-dependencies]
docs = ["mkdocs"]

[project.scripts]
acme = "acme.cli:main"

[dependency-groups]
test = ["pytest>=8"]
`,
    );
    expect(result.packageName).toBe('acme');
    expect(result.dependencies).toEqual(
      expect.arrayContaining([
        { name: 'fastapi', version: '>=0.110', scope: 'runtime' },
        { name: 'uvicorn', version: null, scope: 'runtime' },
        { name: 'mkdocs', version: null, scope: 'optional' },
        { name: 'pytest', version: '>=8', scope: 'test' },
        { name: 'hatchling', version: '>=1.0', scope: 'build' },
      ]),
    );
    expect(result.scripts).toEqual([{ name: 'acme', command: 'acme.cli:main' }]);
  });

  it('reads Poetry dependencies and groups, ignoring the python constraint', () => {
    const result = deps(
      'pyproject.toml',
      `
[tool.poetry]
name = "poet"
[tool.poetry.dependencies]
python = "^3.11"
flask = "^3.0"
sqlalchemy = { version = "^2.0", extras = ["asyncio"] }
[tool.poetry.group.dev.dependencies]
black = "^24"
`,
    );
    expect(result.packageName).toBe('poet');
    expect(result.dependencies).toEqual([
      { name: 'flask', version: '^3.0', scope: 'runtime' },
      { name: 'sqlalchemy', version: '^2.0', scope: 'runtime' },
      { name: 'black', version: '^24', scope: 'dev' },
    ]);
  });

  it('reports invalid TOML', () => {
    expect(parseManifest('pyproject.toml', '[project\nname=')?.error).toBeTruthy();
  });
});

describe('Cargo.toml', () => {
  it('reads dependency tables and workspace members', () => {
    const result = deps(
      'Cargo.toml',
      `
[package]
name = "crab"
[dependencies]
serde = { version = "1", features = ["derive"] }
tokio = "1.37"
[dev-dependencies]
insta = "1"
[build-dependencies]
cc = "1"
[workspace]
members = ["crates/*"]
`,
    );
    expect(result).toMatchObject({
      ecosystem: 'cargo',
      packageName: 'crab',
      workspaces: ['crates/*'],
    });
    expect(result.dependencies).toEqual([
      { name: 'serde', version: '1', scope: 'runtime' },
      { name: 'tokio', version: '1.37', scope: 'runtime' },
      { name: 'insta', version: '1', scope: 'dev' },
      { name: 'cc', version: '1', scope: 'build' },
    ]);
  });
});

describe('go.mod', () => {
  it('reads the module path and require blocks, marking indirect requirements', () => {
    const result = deps(
      'go.mod',
      `module github.com/acme/svc

go 1.22

require github.com/single/dep v1.0.0

require (
\tgithub.com/gin-gonic/gin v1.10.0
\tgolang.org/x/sys v0.20.0 // indirect
)
`,
    );
    expect(result.packageName).toBe('github.com/acme/svc');
    expect(result.dependencies).toEqual([
      { name: 'github.com/single/dep', version: 'v1.0.0', scope: 'runtime' },
      { name: 'github.com/gin-gonic/gin', version: 'v1.10.0', scope: 'runtime' },
      { name: 'golang.org/x/sys', version: 'v0.20.0', scope: 'optional' },
    ]);
  });
});

describe('pom.xml', () => {
  it('reads direct dependencies with scopes and ignores dependencyManagement, plugins and comments', () => {
    const result = deps(
      'pom.xml',
      `<project>
  <parent><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-parent</artifactId></parent>
  <groupId>com.acme</groupId>
  <artifactId>shop</artifactId>
  <modules><module>core</module></modules>
  <dependencyManagement><dependencies><dependency><groupId>x</groupId><artifactId>managed</artifactId></dependency></dependencies></dependencyManagement>
  <dependencies>
    <dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency>
    <dependency>
      <groupId>org.junit.jupiter</groupId><artifactId>junit-jupiter</artifactId>
      <version>5.10.0</version><scope>test</scope>
    </dependency>
    <!-- <dependency><groupId>old</groupId><artifactId>commented</artifactId></dependency> -->
    <dependency><groupId>lombok</groupId><artifactId>lombok</artifactId><scope>provided</scope><optional>true</optional></dependency>
  </dependencies>
  <build><plugins><plugin><dependencies><dependency><groupId>p</groupId><artifactId>plugin-dep</artifactId></dependency></dependencies></plugin></plugins></build>
</project>`,
    );
    expect(result).toMatchObject({
      ecosystem: 'maven',
      packageName: 'com.acme:shop',
      workspaces: ['core'],
    });
    expect(result.dependencies).toEqual([
      { name: 'org.springframework.boot:spring-boot-starter-web', version: null, scope: 'runtime' },
      { name: 'org.junit.jupiter:junit-jupiter', version: '5.10.0', scope: 'test' },
      { name: 'lombok:lombok', version: null, scope: 'optional' },
    ]);
  });
});

describe('build.gradle', () => {
  it('reads Groovy and Kotlin DSL coordinates and map-style declarations', () => {
    const groovy = deps(
      'app/build.gradle',
      `dependencies {
    implementation 'com.squareup.okhttp3:okhttp:4.12.0'
    testImplementation "junit:junit:4.13.2"
    compileOnly group: 'org.projectlombok', name: 'lombok', version: '1.18.30'
    // implementation 'commented:out:1'
}`,
    );
    expect(groovy.dependencies).toEqual([
      { name: 'com.squareup.okhttp3:okhttp', version: '4.12.0', scope: 'runtime' },
      { name: 'junit:junit', version: '4.13.2', scope: 'test' },
      { name: 'org.projectlombok:lombok', version: '1.18.30', scope: 'build' },
    ]);
    const kotlin = deps(
      'build.gradle.kts',
      'dependencies {\n  implementation("io.ktor:ktor-server-core:2.3.0")\n  api(platform("org.jetbrains.kotlin:kotlin-bom"))\n}',
    );
    expect(kotlin.dependencies).toEqual([
      { name: 'io.ktor:ktor-server-core', version: '2.3.0', scope: 'runtime' },
      { name: 'org.jetbrains.kotlin:kotlin-bom', version: null, scope: 'runtime' },
    ]);
  });
});

describe('composer.json and Gemfile', () => {
  it('reads composer require sections and scripts', () => {
    const result = deps(
      'composer.json',
      JSON.stringify({
        name: 'acme/site',
        require: { php: '>=8.2', 'laravel/framework': '^11.0' },
        'require-dev': { phpunit: '^10' },
        scripts: { test: ['phpunit', 'phpstan'] },
      }),
    );
    expect(result.packageName).toBe('acme/site');
    expect(result.dependencies.map((d) => [d.name, d.scope])).toEqual([
      ['php', 'runtime'],
      ['laravel/framework', 'runtime'],
      ['phpunit', 'dev'],
    ]);
    expect(result.scripts).toEqual([{ name: 'test', command: 'phpunit && phpstan' }]);
  });

  it('reads gems with groups', () => {
    const result = deps(
      'Gemfile',
      `source "https://rubygems.org"
gem "rails", "~> 7.1"
gem 'pg'
group :development, :test do
  gem "rspec-rails"
end
group :test do
  gem "capybara"
end
gem "debug", group: :development`,
    );
    expect(result.dependencies).toEqual([
      { name: 'rails', version: '~> 7.1', scope: 'runtime' },
      { name: 'pg', version: null, scope: 'runtime' },
      { name: 'rspec-rails', version: null, scope: 'dev' },
      { name: 'capybara', version: null, scope: 'test' },
      { name: 'debug', version: null, scope: 'dev' },
    ]);
  });
});

describe('isManifestPath / parseManifest dispatch', () => {
  it('recognizes manifests anywhere in the tree and ignores other files', () => {
    expect(isManifestPath('packages/a/package.json')).toBe(true);
    expect(isManifestPath('Cargo.toml')).toBe(true);
    expect(isManifestPath('src/index.ts')).toBe(false);
    expect(parseManifest('src/index.ts', '')).toBeNull();
  });
});

describe('detectConfigFiles', () => {
  it('recognizes common configuration files', () => {
    const found = detectConfigFiles([
      'Dockerfile',
      'docker-compose.yml',
      'apps/web/tsconfig.json',
      'jsconfig.json',
      'vite.config.ts',
      'webpack.config.js',
      'eslint.config.js',
      '.eslintrc.json',
      '.github/workflows/ci.yml',
      '.env.example',
      'Makefile',
      'src/index.ts',
      'docs/workflows/ci.yml',
    ]);
    expect(found.map((f) => [f.path, f.category, f.tool])).toEqual([
      ['Dockerfile', 'container', 'Docker'],
      ['docker-compose.yml', 'container', 'Docker Compose'],
      ['apps/web/tsconfig.json', 'typescript', 'TypeScript'],
      ['jsconfig.json', 'typescript', 'JavaScript (jsconfig)'],
      ['vite.config.ts', 'bundler', 'Vite'],
      ['webpack.config.js', 'bundler', 'webpack'],
      ['eslint.config.js', 'lint', 'ESLint'],
      ['.eslintrc.json', 'lint', 'ESLint'],
      ['.github/workflows/ci.yml', 'ci', 'GitHub Actions'],
      ['.env.example', 'environment', 'Environment example'],
      ['Makefile', 'build', 'Make'],
    ]);
  });
});
