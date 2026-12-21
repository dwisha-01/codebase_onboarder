import { describe, expect, it } from 'vitest';
import { analyzeFixture, symbolRows } from './helpers/analyze-fixture.js';

describe('symbol references (TypeScript)', () => {
  it('links only files that actually use an imported name (the a.ts / b.ts / c.ts case)', async () => {
    const output = await analyzeFixture({
      'b.ts': 'export function foo() {\n  return 1;\n}\nexport const other = 2;\n',
      'a.ts': 'import { foo } from "./b";\n\nfoo();\n',
      'c.ts':
        'import { foo } from "./b";\n\nexport const unused = "foo is not called here"; // foo\n',
    });

    expect(symbolRows(output)).toEqual([['a.ts', 3, 'b.ts', 'foo']]);
    // c.ts still imports foo (the binding is stored), it just never references it.
    const cImports = output.sources.find((s) => s.path === 'c.ts')!.imports;
    expect(cImports[0]!.bindings).toEqual([{ local: 'foo', imported: 'foo', kind: 'named' }]);
    expect(
      output.sources
        .find((s) => s.path === 'c.ts')!
        .parsed.references.filter((r) => r.name === 'foo'),
    ).toEqual([]);
  });

  it('follows aliases, default imports, namespace imports and re-exports through a barrel', async () => {
    const output = await analyzeFixture({
      'src/lib/math.ts':
        'export function add(a: number, b: number) { return a + b; }\nexport default function multiply() {}\n',
      'src/lib/strings.ts': 'export const shout = (s: string) => s.toUpperCase();\n',
      'src/lib/index.ts':
        "export { add as sum } from './math';\nexport * from './strings';\nexport { default as times } from './math';\n",
      'src/app.ts': [
        "import { sum, shout, times } from './lib';",
        "import * as math from './lib/math';",
        "import multiply from './lib/math';",
        "import { add as plus } from './lib/math';",
        'sum(1, 2); shout("x"); times();',
        'math.add(1, 2);',
        'multiply();',
        'plus(3, 4);',
      ].join('\n'),
    });
    expect(symbolRows(output)).toEqual([
      ['src/app.ts', 5, 'src/lib/strings.ts', 'shout'],
      ['src/app.ts', 5, 'src/lib/math.ts', 'add'],
      ['src/app.ts', 5, 'src/lib/math.ts', 'multiply'],
      ['src/app.ts', 6, 'src/lib/math.ts', 'add'],
      ['src/app.ts', 7, 'src/lib/math.ts', 'multiply'],
      ['src/app.ts', 8, 'src/lib/math.ts', 'add'],
    ]);
  });

  it('understands CommonJS exports (module.exports, exports.x, re-exported requires)', async () => {
    const output = await analyzeFixture({
      'lib/app.js':
        'exports.listen = function listen() {};\nexports.use = use;\nfunction use() {}\n',
      'lib/express.js': [
        "var proto = require('./app');",
        'exports = module.exports = createApplication;',
        'function createApplication() {}',
        'exports.json = function json() {};',
        'module.exports.Router = Router;',
        'function Router() {}',
      ].join('\n'),
      'index.js': "'use strict';\nmodule.exports = require('./lib/express');\n",
      'util.js':
        'function a() {}\nconst b = () => {};\nmodule.exports = { a, bee: b, c: function () {} };\n',
      'examples/hello.js': [
        "var express = require('../');",
        "var util = require('../util');",
        "var { listen } = require('../lib/app');",
        'var app = express();',
        'app.use(express.json());',
        'var r = express.Router();',
        'util.a(); util.bee(); util.c();',
        'listen();',
      ].join('\n'),
    });
    expect(
      output.symbolReferences.map((r) => [
        r.sourceLine,
        r.localName,
        r.member,
        r.targetFile,
        r.targetSymbol,
      ]),
    ).toEqual([
      [4, 'express', null, 'lib/express.js', 'createApplication'],
      [5, 'express', 'json', 'lib/express.js', 'json'],
      [6, 'express', 'Router', 'lib/express.js', 'Router'],
      [7, 'util', 'a', 'util.js', 'a'],
      [7, 'util', 'bee', 'util.js', 'b'],
      [7, 'util', 'c', 'util.js', 'c'],
      [8, 'listen', null, 'lib/app.js', 'listen'],
    ]);
    // `module.exports = require('./lib/express')` is a re-export, not a second plain require.
    expect(output.sources.find((s) => s.path === 'index.js')!.imports.map((i) => i.kind)).toEqual([
      'reexport',
    ]);
  });

  it('treats properties assigned on the module.exports object as exported symbols', async () => {
    const output = await analyzeFixture({
      'lib/application.js':
        'var app = exports = module.exports = {};\napp.listen = function listen() {};\napp.settings = {};\n',
      'lib/response.js':
        'var res = Object.create(null);\nmodule.exports = res;\nres.json = function json() {};\nvar other = {};\nother.hidden = 1;\n',
      'main.js':
        "var app = require('./lib/application');\nvar res = require('./lib/response');\napp.listen(); res.json(); app.settings;\n",
    });
    const exported = (path: string) =>
      output.sources
        .find((s) => s.path === path)!
        .parsed.symbols.filter((s) => s.exported)
        .map((s) => s.name);
    expect(exported('lib/application.js')).toEqual(['listen', 'settings']);
    expect(exported('lib/response.js')).toEqual(['json']);
    expect(output.symbolReferences.map((r) => [r.member, r.targetFile, r.targetSymbol])).toEqual([
      ['listen', 'lib/application.js', 'listen'],
      ['settings', 'lib/application.js', 'settings'],
      ['json', 'lib/response.js', 'json'],
    ]);
  });

  it('records unresolved targets with a reason instead of dropping them', async () => {
    const output = await analyzeFixture({
      'b.ts': 'export const real = 1;\n',
      'a.ts': "import { missing } from './b';\nmissing;\n",
    });
    expect(output.symbolReferences).toEqual([
      expect.objectContaining({
        sourceFile: 'a.ts',
        targetFile: 'b.ts',
        targetSymbol: null,
        reason: 'export not found in target file',
      }),
    ]);
  });

  it('ignores shadowed names, strings and comments, and third-party imports', async () => {
    const output = await analyzeFixture({
      'package.json': '{"dependencies":{"lodash":"^4"}}',
      'b.ts': 'export function foo() {}\n',
      'a.ts': [
        "import { foo } from './b';",
        "import _ from 'lodash';",
        'function run(foo: number) { return foo + 1; }',
        "const label = 'foo';",
        '/* foo() */',
        '_.map([], run);',
      ].join('\n'),
    });
    expect(output.symbolReferences).toEqual([]);
  });
});

describe('symbol references (Python, Java, Go)', () => {
  it('resolves Python names, package re-exports and module members', async () => {
    const output = await analyzeFixture({
      'app/models/user.py': 'class User:\n    pass\n\ndef make_user():\n    return User()\n',
      'app/models/__init__.py': 'from .user import User\n',
      'app/util.py': 'def slug(s):\n    return s\n',
      'app/main.py': [
        'from app.models import User',
        'from . import util',
        'import app.util as u',
        'User()',
        'util.slug("a")',
        'u.slug("b")',
      ].join('\n'),
    });
    expect(symbolRows(output)).toEqual([
      ['app/main.py', 4, 'app/models/user.py', 'User'],
      ['app/main.py', 5, 'app/util.py', 'slug'],
      ['app/main.py', 6, 'app/util.py', 'slug'],
    ]);
  });

  it('resolves Java classes, members and static imports via package declarations', async () => {
    const output = await analyzeFixture({
      'src/main/java/com/acme/util/Strings.java':
        'package com.acme.util;\npublic class Strings {\n  public static String trim(String s) { return s; }\n}\n',
      'src/main/java/com/acme/App.java': [
        'package com.acme;',
        'import com.acme.util.Strings;',
        'import static com.acme.util.Strings.trim;',
        'public class App {',
        '  void run() { Strings.trim(" a "); trim("b"); }',
        '}',
      ].join('\n'),
    });
    // Line 5 has both `Strings.trim(...)` (class + member) and the statically imported `trim(...)`.
    expect(
      output.symbolReferences.map((r) => [r.localName, r.member, r.targetFile, r.targetSymbol]),
    ).toEqual([
      ['Strings', 'trim', 'src/main/java/com/acme/util/Strings.java', 'Strings.trim'],
      ['trim', null, 'src/main/java/com/acme/util/Strings.java', 'Strings.trim'],
    ]);
  });

  it('resolves Go package members to the declaring file in the package directory', async () => {
    const output = await analyzeFixture({
      'go.mod': 'module github.com/acme/svc\n\ngo 1.22\n',
      'internal/config/config.go': 'package config\n\nfunc Port() int { return 8080 }\n',
      'internal/config/config_test.go': 'package config\n\nfunc Port() int { return 0 }\n',
      'cmd/server/main.go':
        'package main\n\nimport "github.com/acme/svc/internal/config"\n\nfunc main() { _ = config.Port() }\n',
    });
    expect(symbolRows(output)).toEqual([
      ['cmd/server/main.go', 5, 'internal/config/config.go', 'Port'],
    ]);
  });
});
