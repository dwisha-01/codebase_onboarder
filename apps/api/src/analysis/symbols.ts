import path from 'node:path';
import type { ResolvedImport } from './resolver.js';
import type { ImportBinding, ImportDecl, ParsedFile } from './types.js';

const posix = path.posix;

export interface ResolvedImportDecl extends ImportDecl {
  resolved: ResolvedImport;
}

export interface AnalyzedSource {
  path: string;
  language: string | null;
  parsed: ParsedFile;
  imports: ResolvedImportDecl[];
}

/** A use of an imported name, linked to the file and exported symbol it comes from. */
export interface SymbolReference {
  sourceFile: string;
  sourceLine: number;
  /** Name as written in the source file (the import's local name). */
  localName: string;
  /** Member accessed through a namespace/module/package import, if any. */
  member: string | null;
  targetFile: string | null;
  /** Declared name in the target file, e.g. "foo" or "UserService.find". Null when it could not be confirmed. */
  targetSymbol: string | null;
  /** Set when the target file or symbol could not be fully resolved. */
  reason: string | null;
}

interface Target {
  file: string | null;
  symbol: string | null;
  reason: string | null;
}

const MAX_DEPTH = 8;
const isDirectory = (p: string) => p.endsWith('/');
const dirOfTarget = (p: string) => (p === '/' ? '' : p.replace(/\/$/, ''));
const dirOf = (p: string) => {
  const d = posix.dirname(p);
  return d === '.' ? '' : d;
};

export class SymbolResolver {
  private readonly byPath: Map<string, AnalyzedSource>;

  constructor(sources: AnalyzedSource[]) {
    this.byPath = new Map(sources.map((source) => [source.path, source]));
  }

  /** Links every reference to an import of an internal file. */
  resolveAll(): SymbolReference[] {
    const rows: SymbolReference[] = [];
    for (const source of this.byPath.values()) {
      const seen = new Set<string>();
      for (const ref of source.parsed.references) {
        if (ref.binding !== 'import') continue;
        const found = this.bindingFor(source, ref.name);
        if (
          !found ||
          found.decl.resolved.classification !== 'internal' ||
          !found.decl.resolved.resolvedPath
        )
          continue;
        const target = this.resolveBinding(source, found.decl, found.binding, ref.member);
        const key = `${ref.line}|${ref.name}|${ref.member ?? ''}`;
        if (seen.has(key)) continue;
        seen.add(key);
        rows.push({
          sourceFile: source.path,
          sourceLine: ref.line,
          localName: ref.name,
          member: ref.member,
          targetFile: target.file,
          targetSymbol: target.symbol,
          reason: target.reason,
        });
      }
    }
    return rows;
  }

  private bindingFor(
    source: AnalyzedSource,
    local: string,
  ): { decl: ResolvedImportDecl; binding: ImportBinding } | null {
    for (const decl of source.imports) {
      if (decl.kind === 'reexport') continue;
      const binding = decl.bindings.find((b) => b.local === local);
      if (binding) return { decl, binding };
    }
    return null;
  }

  private resolveBinding(
    source: AnalyzedSource,
    decl: ResolvedImportDecl,
    binding: ImportBinding,
    member: string | null,
  ): Target {
    const target = decl.resolved.resolvedPath!;
    switch (source.language) {
      case 'Python':
        // `import a.b` binds `a`; `a.b` then names the module itself, not a symbol inside it.
        if (
          binding.kind === 'namespace' &&
          decl.specifier.includes('.') &&
          binding.local === decl.specifier.split('.')[0]
        ) {
          return {
            file: isDirectory(target) ? null : target,
            symbol: null,
            reason: 'module import',
          };
        }
        return this.resolvePython(target, binding, member);
      case 'Java':
        return this.resolveJava(target, binding, member);
      case 'Go':
        return this.resolveGo(target, member);
      default: {
        if (binding.kind === 'namespace') {
          if (member !== null) return this.lookupJsExport(target, member, 0, new Set());
          // `const express = require('x'); express()` uses module.exports itself (the CommonJS default).
          if (decl.kind === 'require') {
            const viaDefault = this.lookupJsExport(target, 'default', 0, new Set());
            if (viaDefault.symbol) return viaDefault;
          }
          return { file: target, symbol: null, reason: 'namespace object used directly' };
        }
        return this.lookupJsExport(target, binding.imported, 0, new Set());
      }
    }
  }

  /** Finds where `name` exported from `file` is declared, following aliases and re-exports. */
  private lookupJsExport(file: string, name: string, depth: number, visited: Set<string>): Target {
    const notFound: Target = { file, symbol: null, reason: 'export not found in target file' };
    const key = `${file}#${name}`;
    if (depth > MAX_DEPTH || visited.has(key))
      return { file, symbol: null, reason: 're-export chain too deep or circular' };
    visited.add(key);
    const source = this.byPath.get(file);
    if (!source) return { file, symbol: null, reason: 'target file was not parsed' };
    const parsed = source.parsed;

    const alias = parsed.exportAliases.find((a) => a.exported === name);
    const localName = alias ? alias.local : name === 'default' ? null : name;
    if (localName) {
      const symbol = parsed.symbols.find(
        (s) => s.parent === null && s.name === localName && (s.exported || alias),
      );
      if (symbol) return { file, symbol: symbol.name, reason: null };
      if (alias) {
        // `import { x } from './y'; export { x as z }`: follow the import.
        const viaImport = this.bindingFor(source, localName);
        if (
          viaImport?.decl.resolved.resolvedPath &&
          viaImport.decl.resolved.classification === 'internal'
        ) {
          return viaImport.binding.kind === 'namespace'
            ? {
                file: viaImport.decl.resolved.resolvedPath,
                symbol: null,
                reason: 'namespace re-export',
              }
            : this.lookupJsExport(
                viaImport.decl.resolved.resolvedPath,
                viaImport.binding.imported,
                depth + 1,
                visited,
              );
        }
      }
    }

    for (const decl of source.imports) {
      if (
        decl.kind !== 'reexport' ||
        decl.resolved.classification !== 'internal' ||
        !decl.resolved.resolvedPath
      )
        continue;
      const binding = decl.bindings.find((b) => b.local === name);
      if (binding) {
        return binding.imported === '*'
          ? { file: decl.resolved.resolvedPath, symbol: null, reason: 'namespace re-export' }
          : this.lookupJsExport(decl.resolved.resolvedPath, binding.imported, depth + 1, visited);
      }
    }
    if (name !== 'default') {
      for (const decl of source.imports) {
        if (
          decl.kind !== 'reexport' ||
          !decl.bindings.some((b) => b.local === '*' && b.imported === '*')
        )
          continue;
        if (decl.resolved.classification !== 'internal' || !decl.resolved.resolvedPath) continue;
        const found = this.lookupJsExport(decl.resolved.resolvedPath, name, depth + 1, visited);
        if (found.symbol) return found;
      }
    }
    if (
      name === 'default' &&
      parsed.symbols.some((s) => s.parent === null && s.name === 'default')
    ) {
      return { file, symbol: 'default', reason: null };
    }
    return notFound;
  }

  private resolvePython(target: string, binding: ImportBinding, member: string | null): Target {
    const moduleFile = (dir: string, name: string): string | null => {
      for (const candidate of [
        `${dir ? `${dir}/` : ''}${name}.py`,
        `${dir ? `${dir}/` : ''}${name}/__init__.py`,
      ]) {
        if (this.byPath.has(candidate)) return candidate;
      }
      return null;
    };
    const lookupIn = (file: string, name: string, depth = 0): Target => {
      const source = this.byPath.get(file);
      if (!source) return { file, symbol: null, reason: 'target file was not parsed' };
      if (source.parsed.symbols.some((s) => s.parent === null && s.name === name))
        return { file, symbol: name, reason: null };
      // Packages often re-export names in __init__.py: `from .models import User`.
      const viaImport = this.bindingFor(source, name);
      if (
        depth < MAX_DEPTH &&
        viaImport?.decl.resolved.classification === 'internal' &&
        viaImport.decl.resolved.resolvedPath &&
        !isDirectory(viaImport.decl.resolved.resolvedPath)
      ) {
        return viaImport.binding.kind === 'namespace'
          ? { file: viaImport.decl.resolved.resolvedPath, symbol: null, reason: 'module import' }
          : lookupIn(viaImport.decl.resolved.resolvedPath, viaImport.binding.imported, depth + 1);
      }
      const submodule = file.endsWith('__init__.py') ? moduleFile(dirOf(file), name) : null;
      if (submodule) return { file: submodule, symbol: null, reason: 'module import' };
      return {
        file,
        symbol: null,
        reason: 'name not defined at the top level of the target module',
      };
    };

    const packageDir = isDirectory(target)
      ? dirOfTarget(target)
      : target.endsWith('__init__.py')
        ? dirOf(target)
        : null;
    if (binding.kind === 'namespace') {
      if (member === null)
        return { file: isDirectory(target) ? null : target, symbol: null, reason: 'module import' };
      if (isDirectory(target)) {
        const sub = moduleFile(packageDir!, member);
        return sub
          ? { file: sub, symbol: null, reason: 'module import' }
          : { file: null, symbol: null, reason: 'namespace package member not found' };
      }
      return lookupIn(target, member);
    }
    // from X import name: a submodule of package X takes priority, as in Python.
    if (packageDir !== null) {
      const sub = moduleFile(packageDir, binding.imported);
      if (sub)
        return member
          ? lookupIn(sub, member)
          : { file: sub, symbol: null, reason: 'module import' };
    }
    if (isDirectory(target))
      return { file: null, symbol: null, reason: 'namespace package member not found' };
    return lookupIn(target, binding.imported);
  }

  private resolveJava(target: string, binding: ImportBinding, member: string | null): Target {
    if (isDirectory(target)) return { file: null, symbol: null, reason: 'wildcard package import' };
    const source = this.byPath.get(target);
    if (!source) return { file: target, symbol: null, reason: 'target file was not parsed' };
    const symbols = source.parsed.symbols;
    const typeName = posix.basename(target, '.java');
    if (symbols.some((s) => s.parent === null && s.name === binding.imported)) {
      // Imported class; with `Cls.member` prefer the specific method or field-like member.
      if (member && symbols.some((s) => s.parent === binding.imported && s.name === member)) {
        return { file: target, symbol: `${binding.imported}.${member}`, reason: null };
      }
      return { file: target, symbol: binding.imported, reason: null };
    }
    // Static import of a member: import static a.b.Util.helper
    const method = symbols.find((s) => s.name === binding.imported && s.parent === typeName);
    if (method) return { file: target, symbol: `${typeName}.${method.name}`, reason: null };
    return { file: target, symbol: null, reason: 'class or member not found in target file' };
  }

  private resolveGo(target: string, member: string | null): Target {
    if (member === null) return { file: null, symbol: null, reason: 'package used directly' };
    const dir = dirOfTarget(target);
    for (const source of this.byPath.values()) {
      if (
        dirOf(source.path) !== dir ||
        !source.path.endsWith('.go') ||
        source.path.endsWith('_test.go')
      )
        continue;
      if (source.parsed.symbols.some((s) => s.parent === null && s.name === member))
        return { file: source.path, symbol: member, reason: null };
    }
    return { file: null, symbol: null, reason: 'exported name not found in package directory' };
  }
}
