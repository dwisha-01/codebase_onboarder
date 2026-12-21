import { describe, expect, it } from 'vitest';
import { analyzeFixture, resolvedOf } from './helpers/analyze-fixture.js';

const brief = (
  r:
    { classification: string; resolvedPath: string | null; packageName: string | null } | undefined,
) => (r ? [r.classification, r.resolvedPath ?? r.packageName] : undefined);

describe('JavaScript/TypeScript import resolution', () => {
  it('resolves relative paths, index files, extension guessing and .js -> .ts', async () => {
    const out = await analyzeFixture({
      'src/a.ts': [
        "import './b';",
        "import './dir';",
        "import './c.js';",
        "import '../src/d';",
        "import './data.json';",
        "import './missing';",
        "import '../../outside';",
      ].join('\n'),
      'src/b.ts': '',
      'src/dir/index.tsx': '',
      'src/c.ts': '',
      'src/d.jsx': '',
      'src/data.json': '{}',
    });
    expect(brief(resolvedOf(out, 'src/a.ts', './b'))).toEqual(['internal', 'src/b.ts']);
    expect(brief(resolvedOf(out, 'src/a.ts', './dir'))).toEqual(['internal', 'src/dir/index.tsx']);
    expect(brief(resolvedOf(out, 'src/a.ts', './c.js'))).toEqual(['internal', 'src/c.ts']);
    expect(brief(resolvedOf(out, 'src/a.ts', '../src/d'))).toEqual(['internal', 'src/d.jsx']);
    expect(brief(resolvedOf(out, 'src/a.ts', './data.json'))).toEqual([
      'internal',
      'src/data.json',
    ]);
    expect(resolvedOf(out, 'src/a.ts', './missing')).toMatchObject({
      classification: 'unknown',
      reason: expect.stringContaining('not found'),
    });
    expect(resolvedOf(out, 'src/a.ts', '../../outside')).toMatchObject({
      classification: 'unknown',
      reason: expect.stringContaining('outside'),
    });
  });

  it('resolves tsconfig "paths" aliases (e.g. "@/components/x") and "baseUrl", using the nearest config and extends', async () => {
    const out = await analyzeFixture({
      'tsconfig.base.json':
        '{ "compilerOptions": { "baseUrl": ".", "paths": { "@shared/*": ["packages/shared/src/*"] } } }',
      'apps/web/tsconfig.json':
        '{\n  // comments are allowed\n  "extends": "../../tsconfig.base.json",\n  "compilerOptions": { "baseUrl": "./src", "paths": { "@/*": ["./*"] } }\n}',
      'apps/web/src/components/x.tsx': '',
      'apps/web/src/utils/format.ts': '',
      'apps/web/src/main.ts':
        "import '@/components/x';\nimport 'utils/format';\nimport '@shared/thing';\n",
      'packages/shared/src/thing.ts': '',
      'tools/script.ts': "import '@shared/thing';\n",
    });
    expect(resolvedOf(out, 'apps/web/src/main.ts', '@/components/x')).toMatchObject({
      classification: 'internal',
      resolvedPath: 'apps/web/src/components/x.tsx',
      reason: 'alias "@/*"',
    });
    expect(resolvedOf(out, 'apps/web/src/main.ts', 'utils/format')).toMatchObject({
      classification: 'internal',
      resolvedPath: 'apps/web/src/utils/format.ts',
      reason: 'baseUrl',
    });
    // apps/web/tsconfig.json overrides "paths", so @shared/* is not available there...
    expect(resolvedOf(out, 'apps/web/src/main.ts', '@shared/thing')?.classification).toBe(
      'unknown',
    );
    // ...but the root config is not the nearest for tools/, and tsconfig.base.json is not a tsconfig.json, so it stays unknown too.
    expect(resolvedOf(out, 'tools/script.ts', '@shared/thing')?.classification).toBe('unknown');
  });

  it('applies a root tsconfig.json to files below it', async () => {
    const out = await analyzeFixture({
      'tsconfig.json': '{ "compilerOptions": { "paths": { "~/*": ["src/*"] } } }',
      'src/lib/db.ts': '',
      'src/index.ts': "import { x } from '~/lib/db';\n",
    });
    expect(brief(resolvedOf(out, 'src/index.ts', '~/lib/db'))).toEqual([
      'internal',
      'src/lib/db.ts',
    ]);
  });

  it('resolves monorepo workspace packages by package.json name, mapping dist entries back to src', async () => {
    const out = await analyzeFixture({
      'package.json':
        '{ "name": "root", "workspaces": ["packages/*"], "dependencies": { "react": "^19" } }',
      'packages/ui/package.json': '{ "name": "@acme/ui", "main": "dist/index.js" }',
      'packages/ui/src/index.ts': '',
      'packages/ui/src/button.ts': '',
      'packages/core/package.json':
        '{ "name": "core", "exports": { ".": { "import": "./lib/main.mjs" } } }',
      'packages/core/lib/main.mjs': '',
      'apps/site/main.ts':
        "import '@acme/ui';\nimport '@acme/ui/button';\nimport 'core';\nimport 'react';\nimport 'react-dom/client';\nimport 'node:fs';\nimport 'path';\n",
    });
    const r = (s: string) => brief(resolvedOf(out, 'apps/site/main.ts', s));
    expect(r('@acme/ui')).toEqual(['internal', 'packages/ui/src/index.ts']);
    expect(r('@acme/ui/button')).toEqual(['internal', 'packages/ui/src/button.ts']);
    expect(r('core')).toEqual(['internal', 'packages/core/lib/main.mjs']);
    expect(r('react')).toEqual(['third_party', 'react']);
    expect(resolvedOf(out, 'apps/site/main.ts', 'react-dom/client')).toMatchObject({
      classification: 'unknown',
      packageName: 'react-dom',
    });
    expect(r('node:fs')).toEqual(['standard_library', 'node:fs']);
    expect(r('path')).toEqual(['standard_library', 'path']);
  });

  it('treats omitted files as existing targets', async () => {
    const out = await analyzeFixture(
      { 'src/a.ts': "import data from './huge.json';\n" },
      { omitted: ['src/huge.json'] },
    );
    expect(brief(resolvedOf(out, 'src/a.ts', './huge.json'))).toEqual([
      'internal',
      'src/huge.json',
    ]);
  });
});

describe('Python import resolution', () => {
  it('resolves relative and absolute modules, src layouts, stdlib and declared packages', async () => {
    const out = await analyzeFixture({
      'pyproject.toml':
        '[project]\nname = "acme"\ndependencies = ["requests", "PyYAML", "scikit-learn"]\n',
      'src/acme/__init__.py': '',
      'src/acme/core/__init__.py': '',
      'src/acme/core/engine.py': '',
      'src/acme/cli.py': [
        'from .core import engine',
        'from .core.engine import run',
        'from ..outside import x',
        'import acme.core.engine',
        'import os.path',
        'import requests',
        'import yaml',
        'from sklearn import svm',
        'import numpy',
      ].join('\n'),
    });
    const r = (s: string) => brief(resolvedOf(out, 'src/acme/cli.py', s));
    expect(r('.core')).toEqual(['internal', 'src/acme/core/__init__.py']);
    expect(r('.core.engine')).toEqual(['internal', 'src/acme/core/engine.py']);
    expect(r('..outside')?.[0]).toBe('unknown');
    expect(r('acme.core.engine')).toEqual(['internal', 'src/acme/core/engine.py']);
    expect(r('os.path')).toEqual(['standard_library', 'os']);
    expect(r('requests')).toEqual(['third_party', 'requests']);
    expect(r('yaml')).toEqual(['third_party', 'pyyaml']);
    expect(r('sklearn')).toEqual(['third_party', 'scikit-learn']);
    expect(resolvedOf(out, 'src/acme/cli.py', 'numpy')).toMatchObject({
      classification: 'unknown',
      packageName: 'numpy',
    });
  });
});

describe('Go and Java import resolution', () => {
  it('Go: module paths, standard library and required modules', async () => {
    const out = await analyzeFixture({
      'go.mod': 'module example.com/shop\n\ngo 1.22\n\nrequire github.com/gin-gonic/gin v1.10.0\n',
      'internal/cart/cart.go': 'package cart\n',
      'main.go':
        'package main\nimport (\n  "fmt"\n  "net/http"\n  "example.com/shop/internal/cart"\n  "example.com/shop/internal/missing"\n  "github.com/gin-gonic/gin/binding"\n  "github.com/other/lib"\n)\n',
    });
    const r = (s: string) => brief(resolvedOf(out, 'main.go', s));
    expect(r('fmt')).toEqual(['standard_library', 'fmt']);
    expect(r('net/http')).toEqual(['standard_library', 'net/http']);
    expect(r('example.com/shop/internal/cart')).toEqual(['internal', 'internal/cart/']);
    expect(r('example.com/shop/internal/missing')?.[0]).toBe('unknown');
    expect(r('github.com/gin-gonic/gin/binding')).toEqual([
      'third_party',
      'github.com/gin-gonic/gin',
    ]);
    expect(r('github.com/other/lib')?.[0]).toBe('unknown');
  });

  it('Java: package-to-path via package declarations, wildcards, JDK and declared groups', async () => {
    const out = await analyzeFixture({
      'pom.xml':
        '<project><dependencies><dependency><groupId>org.springframework.boot</groupId><artifactId>spring-boot-starter-web</artifactId></dependency></dependencies></project>',
      'service/src/main/java/com/acme/repo/UserRepo.java':
        'package com.acme.repo;\npublic class UserRepo {}\n',
      'web/src/main/java/com/acme/web/Ctl.java': [
        'package com.acme.web;',
        'import com.acme.repo.UserRepo;',
        'import com.acme.repo.*;',
        'import java.util.List;',
        'import org.springframework.boot.SpringApplication;',
        'import com.unknown.Thing;',
        'public class Ctl {}',
      ].join('\n'),
    });
    const r = (s: string) => brief(resolvedOf(out, 'web/src/main/java/com/acme/web/Ctl.java', s));
    expect(r('com.acme.repo.UserRepo')).toEqual([
      'internal',
      'service/src/main/java/com/acme/repo/UserRepo.java',
    ]);
    expect(r('com.acme.repo')).toEqual(['internal', 'service/src/main/java/com/acme/repo/']);
    expect(r('java.util.List')).toEqual(['standard_library', 'java.util']);
    expect(r('org.springframework.boot.SpringApplication')).toEqual([
      'third_party',
      'org.springframework.boot',
    ]);
    expect(r('com.unknown.Thing')?.[0]).toBe('unknown');
  });

  it('lexical languages: Rust crate modules, C headers and Ruby require_relative', async () => {
    const out = await analyzeFixture({
      'Cargo.toml': '[package]\nname = "app"\n[dependencies]\nserde = "1"\n',
      'src/main.rs': 'mod config;\nuse crate::net::client;\nuse std::io;\nuse serde::Serialize;\n',
      'src/config.rs': '',
      'src/net/client.rs': '',
      'c/main.c': '#include <stdio.h>\n#include "util.h"\n',
      'c/util.h': '',
      'lib/app.rb': "require_relative 'helpers/fmt'\n",
      'lib/helpers/fmt.rb': '',
    });
    expect(brief(resolvedOf(out, 'src/main.rs', 'config'))).toEqual(['internal', 'src/config.rs']);
    expect(brief(resolvedOf(out, 'src/main.rs', 'crate::net::client'))).toEqual([
      'internal',
      'src/net/client.rs',
    ]);
    expect(brief(resolvedOf(out, 'src/main.rs', 'std::io'))).toEqual(['standard_library', 'std']);
    expect(brief(resolvedOf(out, 'src/main.rs', 'serde::Serialize'))).toEqual([
      'third_party',
      'serde',
    ]);
    expect(brief(resolvedOf(out, 'c/main.c', 'stdio.h'))).toEqual(['standard_library', 'stdio.h']);
    expect(brief(resolvedOf(out, 'c/main.c', 'util.h'))).toEqual(['internal', 'c/util.h']);
    expect(brief(resolvedOf(out, 'lib/app.rb', './helpers/fmt'))).toEqual([
      'internal',
      'lib/helpers/fmt.rb',
    ]);
  });
});
