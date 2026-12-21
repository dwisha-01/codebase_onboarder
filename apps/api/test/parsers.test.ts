import fs from 'node:fs';
import { describe, expect, it } from 'vitest';
import { extractComponentScript } from '../src/analysis/parsers/index.js';
import { defaultGoPackageName, parseGo } from '../src/analysis/parsers/go.js';
import { parseJava } from '../src/analysis/parsers/java.js';
import { parseLexical } from '../src/analysis/parsers/lexical.js';
import { parsePython } from '../src/analysis/parsers/python.js';
import { grammarPath, loadGrammar } from '../src/analysis/parsers/tree-sitter.js';
import { parseTypeScriptFiles } from '../src/analysis/parsers/typescript.js';

const ts = (text: string, path = 'file.ts') => parseTypeScriptFiles([{ path, text }]).get(path)!;
const endpointsOf = (p: { endpoints: { method: string; path: string }[] }) =>
  p.endpoints.map((e) => `${e.method} ${e.path}`);

describe('tree-sitter grammars (pinned with web-tree-sitter 0.27.3)', () => {
  it.each(['python', 'java', 'go'] as const)(
    '%s grammar file exists and loads',
    async (language) => {
      expect(fs.existsSync(grammarPath(language))).toBe(true);
      const grammar = await loadGrammar(language);
      expect(grammar.abiVersion).toBeGreaterThanOrEqual(14);
    },
  );
});

describe('TypeScript/JavaScript parser', () => {
  it('extracts every import form with its bindings and line', () => {
    const parsed = ts(
      [
        "import React from 'react';",
        "import * as path from 'node:path';",
        "import { a, b as c, default as d } from './x';",
        "import './styles.css';",
        "import type { T } from './types';",
        "export { e } from './e';",
        "export * from './all';",
        "const fs = require('fs');",
        "const { readFile: rf } = require('fs/promises');",
        "async function load() { return import('./lazy'); }",
      ].join('\n'),
    );
    expect(
      parsed.imports.map((i) => [
        i.specifier,
        i.line,
        i.kind,
        i.bindings.map((b) => `${b.local}<-${b.imported}:${b.kind}`),
      ]),
    ).toEqual([
      ['react', 1, 'static', ['React<-default:default']],
      ['node:path', 2, 'static', ['path<-*:namespace']],
      ['./x', 3, 'static', ['a<-a:named', 'c<-b:named', 'd<-default:default']],
      ['./styles.css', 4, 'side_effect', []],
      ['./types', 5, 'static', ['T<-T:named']],
      ['./e', 6, 'reexport', ['e<-e:named']],
      ['./all', 7, 'reexport', ['*<-*:namespace']],
      ['fs', 8, 'require', ['fs<-*:namespace']],
      ['fs/promises', 9, 'require', ['rf<-readFile:named']],
      ['./lazy', 10, 'dynamic', []],
    ]);
  });

  it('extracts symbols with kinds, export flags and line ranges', () => {
    const parsed = ts(
      [
        'export function load() {', // 1
        '  return 1;',
        '}',
        'export class Service {', // 4
        '  run() {}',
        '  get name() { return ""; }',
        '}',
        'interface Opts { a: string }', // 8
        'export type Id = string;',
        'export enum Color { Red }',
        'export const handler = () => {};',
        'const internal = 5;',
        'export default function App() {}',
      ].join('\n'),
    );
    expect(
      parsed.symbols.map((s) => [s.name, s.kind, s.startLine, s.endLine, s.exported, s.parent]),
    ).toEqual([
      ['load', 'function', 1, 3, true, null],
      ['Service', 'class', 4, 7, true, null],
      ['run', 'method', 5, 5, false, 'Service'],
      ['name', 'method', 6, 6, false, 'Service'],
      ['Opts', 'interface', 8, 8, false, null],
      ['Id', 'type', 9, 9, true, null],
      ['Color', 'enum', 10, 10, true, null],
      ['handler', 'function', 11, 11, true, null],
      ['internal', 'variable', 12, 12, false, null],
      ['App', 'function', 13, 13, true, null],
    ]);
    expect(parsed.exportAliases).toEqual([{ exported: 'default', local: 'App' }]);
  });

  it('records references from the syntax tree only (JSX, types, shorthand; not strings, comments or shadowed names)', () => {
    const parsed = ts(
      [
        "import { Button } from './Button';",
        "import type { Props } from './types';",
        "import * as api from './api';",
        'const value = 1;',
        'export function View(p: Props) {',
        '  const label = "Button value"; // Button',
        '  return <Button onClick={() => api.save({ value })} />;',
        '}',
        'function shadow(value: number) { return value; }',
      ].join('\n'),
      'view.tsx',
    );
    expect(parsed.references.map((r) => [r.name, r.member, r.line, r.binding])).toEqual([
      ['Props', null, 5, 'import'],
      ['api', 'save', 7, 'import'],
      ['Button', null, 7, 'import'],
      ['value', null, 7, 'local'],
    ]);
  });

  it('flags syntax errors as partial results', () => {
    expect(ts('export function broken( {').hasSyntaxErrors).toBe(true);
    expect(ts('export const ok = 1;').hasSyntaxErrors).toBe(false);
  });

  it('keeps Vue/Svelte script blocks at their original line numbers', () => {
    const script = extractComponentScript(
      '<template>\n  <div/>\n</template>\n<script setup lang="ts">\nimport x from "./x";\n</script>\n',
    );
    expect(script.split('\n')[4]).toBe('import x from "./x";');
    expect(script.split('\n')[0]).toBe('');
  });
});

describe('endpoint detection is strict', () => {
  it('detects routes on app/router/server/fastify objects with literal paths starting with "/"', () => {
    const parsed = ts(
      [
        "app.get('/users', listUsers);",
        "router.post('/users/:id', controller.update);",
        "userRouter.delete('/users/:id', remove);",
        "fastify.put('/items', async () => {});",
        "server.patch('/x', h);",
        "router.route('/books').get(list);",
        "app.all('/health', ok);",
      ].join('\n'),
    );
    expect(endpointsOf(parsed)).toEqual([
      'GET /users',
      'POST /users/:id',
      'DELETE /users/:id',
      'PUT /items',
      'PATCH /x',
      'GET /books',
      'ALL /health',
    ]);
    expect(parsed.endpoints[1]).toMatchObject({
      handler: 'controller.update',
      line: 2,
      framework: 'Express-style router',
    });
    expect(parsed.endpoints[3]!.framework).toBe('Fastify');
  });

  it('ignores headers.get("content-type") and other look-alikes', () => {
    const parsed = ts(
      [
        "const type = headers.get('content-type');",
        "req.headers.get('/not-a-route');",
        "map.get('/x');",
        "cache.post('/x', 1);",
        "client.get('/api/users');",
        "axios.get('/api/users');",
        "app.get('env');",
        'app.get(`/${dynamic}`);',
        "app.use('/api', router);",
        'app.listen(3000);',
        "// app.get('/commented', h);",
        'const s = "app.get(\'/in-string\', h)";',
      ].join('\n'),
    );
    expect(parsed.endpoints).toEqual([]);
  });

  it('Python: Flask and FastAPI decorators only', async () => {
    const parsed = await parsePython(
      [
        'from flask import Flask',
        'app = Flask(__name__)',
        '@app.route("/login", methods=["GET", "POST"])',
        'def login(): pass',
        '@bp.route("/about")',
        'def about(): pass',
        '@app.get("/fastish")',
        'def f(): pass',
        'def g():',
        '    r = requests.get("/api/x")',
        '    v = headers.get("content-type")',
        '@cache.get("/nope")',
        'def h(): pass',
        '@app.route("relative")',
        'def i(): pass',
      ].join('\n'),
    );
    expect(endpointsOf(parsed)).toEqual([
      'GET /login',
      'POST /login',
      'GET /about',
      'GET /fastish',
    ]);
    expect(parsed.endpoints[0]).toMatchObject({ framework: 'Flask', handler: 'login' });
  });

  it('Python: FastAPI routers', async () => {
    const parsed = await parsePython(
      'from fastapi import APIRouter\nrouter = APIRouter()\n@router.delete("/items/{id}")\nasync def remove(id: int): ...\n',
    );
    expect(parsed.endpoints).toEqual([
      { method: 'DELETE', path: '/items/{id}', line: 3, framework: 'FastAPI', handler: 'remove' },
    ]);
  });

  it('Java: Spring mappings with class prefixes; other annotations ignored', async () => {
    const parsed = await parseJava(
      [
        '@RestController',
        '@RequestMapping("/api")',
        'class C {',
        '  @GetMapping("/a") String a() { return ""; }',
        '  @PostMapping(path = "/b") void b() {}',
        '  @RequestMapping(value = "/c", method = RequestMethod.PUT) void c() {}',
        '  @Cacheable("/not-a-route") void d() {}',
        '  @GetMapping("relative") void e() {}',
        '  void f() { headers.get("/x"); }',
        '}',
      ].join('\n'),
    );
    expect(endpointsOf(parsed)).toEqual([
      'GET /api/a',
      'POST /api/b',
      'PUT /api/c',
      'GET /api/relative',
    ]);
  });

  it('Go: net/http, Gin and chi style registrations only', async () => {
    const parsed = await parseGo(
      [
        'package main',
        'import ("net/http"; "github.com/go-chi/chi/v5")',
        'func main() {',
        '  http.HandleFunc("/health", health)',
        '  http.Handle("GET /items/{id}", items)',
        '  router.Get("/users", users)',
        '  r.POST("/login", login)',
        '  client.Get("/api/x")',
        '  http.Get("https://example.com/")',
        '  w.Header().Get("Content-Type")',
        '}',
      ].join('\n'),
    );
    expect(endpointsOf(parsed)).toEqual([
      'ALL /health',
      'GET /items/{id}',
      'GET /users',
      'POST /login',
    ]);
  });
});

describe('Python parser', () => {
  it('extracts imports, symbols with __all__ export rules, and references', async () => {
    const parsed = await parsePython(
      [
        'import os',
        'from .db import session as s',
        '__all__ = ["public"]',
        'def public(): return s.query(os.getcwd())',
        'def _helper(): pass',
        'class Model:',
        '    def save(self): pass',
      ].join('\n'),
    );
    expect(
      parsed.imports.map((i) => [i.specifier, i.bindings.map((b) => `${b.local}<-${b.imported}`)]),
    ).toEqual([
      ['os', ['os<-*']],
      ['.db', ['s<-session']],
    ]);
    expect(parsed.symbols.map((s) => [s.name, s.kind, s.exported, s.parent])).toEqual([
      ['public', 'function', true, null],
      ['_helper', 'function', false, null],
      ['Model', 'class', false, null],
      ['save', 'method', true, 'Model'],
    ]);
    expect(parsed.references.map((r) => [r.name, r.member])).toEqual([
      ['os', 'getcwd'],
      ['s', 'query'],
    ]);
  });
});

describe('type-only imports', () => {
  it('Python: imports under `if TYPE_CHECKING:` are type-only, the else branch is not', async () => {
    const parsed = await parsePython(
      [
        'import typing as t',
        'if t.TYPE_CHECKING:',
        '    from .app import Flask',
        'else:',
        '    from .runtime import thing',
        'from .real import used',
      ].join('\n'),
    );
    expect(parsed.imports.map((i) => [i.specifier, !!i.typeOnly])).toEqual([
      ['typing', false],
      ['.app', true],
      ['.runtime', false],
      ['.real', false],
    ]);
  });

  it('TypeScript: `import type`, all-type named imports and `export type ... from` are type-only', () => {
    const parsed = ts(
      "import type { A } from './a';\nimport { type B, type C } from './b';\nimport { type D, e } from './d';\nexport type { F } from './f';\nimport g from './g';\n",
    );
    expect(parsed.imports.map((i) => [i.specifier, !!i.typeOnly])).toEqual([
      ['./a', true],
      ['./b', true],
      ['./d', false],
      ['./f', true],
      ['./g', false],
    ]);
  });
});

describe('Java and Go parsers', () => {
  it('Java: package, import kinds and public symbols', async () => {
    const parsed = await parseJava(
      'package a.b;\nimport java.util.List;\nimport a.c.*;\nimport static a.c.U.f;\npublic class X {\n  public void m() {}\n  private void n() {}\n}\n',
    );
    expect(parsed.packageName).toBe('a.b');
    expect(parsed.imports.map((i) => [i.specifier, i.bindings[0]!.local])).toEqual([
      ['java.util.List', 'List'],
      ['a.c', '*'],
      ['a.c.U', 'f'],
    ]);
    expect(
      parsed.symbols.map((s) => [s.name, s.kind, s.exported, s.parent, s.startLine, s.endLine]),
    ).toEqual([
      ['X', 'class', true, null, 5, 8],
      ['m', 'method', true, 'X', 6, 6],
      ['n', 'method', false, 'X', 7, 7],
    ]);
  });

  it('Go: package names, aliases, exported symbols and methods', async () => {
    const parsed = await parseGo(
      'package store\nimport (\n  db "database/sql"\n  _ "github.com/lib/pq"\n  "gopkg.in/yaml.v3"\n)\ntype Store struct{}\ntype Reader interface{}\nfunc (s *Store) Get() {}\nfunc helper() { _ = db.Open; _ = yaml.Marshal }\n',
    );
    expect(parsed.packageName).toBe('store');
    expect(parsed.imports.map((i) => [i.specifier, i.kind, i.bindings[0]?.local ?? null])).toEqual([
      ['database/sql', 'static', 'db'],
      ['github.com/lib/pq', 'side_effect', null],
      ['gopkg.in/yaml.v3', 'static', 'yaml'],
    ]);
    expect(parsed.symbols.map((s) => [s.name, s.kind, s.exported, s.parent])).toEqual([
      ['Store', 'struct', true, null],
      ['Reader', 'interface', true, null],
      ['Get', 'method', true, 'Store'],
      ['helper', 'function', false, null],
    ]);
    expect(
      parsed.references.filter((r) => r.binding === 'import').map((r) => `${r.name}.${r.member}`),
    ).toEqual(['db.Open', 'yaml.Marshal']);
    // The receiver `(s *Store)` is a use of the package's own Store type.
    expect(parsed.references.find((r) => r.binding === 'local')).toMatchObject({
      name: 'Store',
      line: 9,
    });
  });

  it.each([
    ['github.com/go-chi/chi/v5', 'chi'],
    ['gopkg.in/yaml.v3', 'yaml'],
    ['github.com/mattn/go-sqlite3', 'sqlite3'],
    ['net/http', 'http'],
  ])('default Go package name of %s is %s', (importPath, name) => {
    expect(defaultGoPackageName(importPath)).toBe(name);
  });
});

describe('lexical fallback', () => {
  it('finds imports and symbols for Rust, skipping comments, with brace-matched ranges', () => {
    const parsed = parseLexical(
      [
        'use std::fmt;',
        '// use fake::thing;',
        'mod config;',
        'pub struct Server {',
        '  port: u16,',
        '}',
        'fn main() {',
        '}',
      ].join('\n'),
      'Rust',
    );
    expect(parsed.parser).toBe('lexical');
    expect(parsed.imports.map((i) => i.specifier)).toEqual(['std::fmt', 'config']);
    expect(parsed.symbols.map((s) => [s.name, s.kind, s.startLine, s.endLine, s.exported])).toEqual(
      [
        ['Server', 'struct', 4, 6, true],
        ['main', 'function', 7, 8, false],
      ],
    );
    expect(parsed.references).toEqual([]);
  });

  it('marks Ruby require_relative paths as relative and skips block comments in C-like languages', () => {
    const ruby = parseLexical(
      "require 'json'\nrequire_relative 'lib/helper'\nclass App\nend\n",
      'Ruby',
    );
    expect(ruby.imports.map((i) => i.specifier)).toEqual(['json', './lib/helper']);
    const csharp = parseLexical('using System;\n/*\nusing Fake;\n*/\npublic class A {\n}\n', 'C#');
    expect(csharp.imports.map((i) => i.specifier)).toEqual(['System']);
    expect(csharp.symbols[0]).toMatchObject({
      name: 'A',
      exported: true,
      startLine: 5,
      endLine: 6,
    });
  });

  it('returns an empty result for unsupported languages', () => {
    expect(parseLexical('anything', 'Brainfuck').imports).toEqual([]);
  });
});
