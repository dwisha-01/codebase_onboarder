import { emptyParsedFile, type IdentifierRef, type ParsedFile, type SymbolKind } from '../types.js';
import { endLine, line, namedChildren, walk, withTree, type Node } from './tree-sitter.js';

/**
 * Receivers whose route calls count, e.g. `r.GET` (Gin), `e.POST` (Echo), `router.Get` (chi),
 * `mux.HandleFunc`. Plus the net/http package functions `http.HandleFunc` / `http.Handle`.
 */
const GO_ROUTE_RECEIVER = /^(app|server|router|mux|r|e|g|api|[a-z][A-Za-z0-9]*(Router|Mux|Group))$/;
const GO_HANDLE_METHODS = new Set(['HandleFunc', 'Handle']);
const GO_VERB_METHODS = new Map(
  ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'HEAD', 'OPTIONS'].flatMap((verb) => [
    [verb, verb],
    [verb[0] + verb.slice(1).toLowerCase(), verb], // chi/Fiber style: Get, Post
  ]),
);

/** Default package name for an import path: the last segment, minus a /vN suffix, "go-" prefix and dots. */
export function defaultGoPackageName(importPath: string): string {
  const segments = importPath.split('/');
  let last = segments[segments.length - 1] ?? importPath;
  if (/^v\d+$/.test(last) && segments.length > 1) last = segments[segments.length - 2]!;
  return last.replace(/^go-/, '').split('.')[0]!.replace(/-/g, '');
}

function stringValue(node: Node | null | undefined): string | null {
  if (!node) return null;
  if (node.type === 'interpreted_string_literal') {
    return namedChildren(node)
      .filter((c) => c.type === 'interpreted_string_literal_content')
      .map((c) => c.text)
      .join('');
  }
  if (node.type === 'raw_string_literal') return node.text.slice(1, -1);
  return null;
}

function frameworkFor(importPaths: string[]): string {
  if (importPaths.some((p) => p.includes('gin-gonic/gin'))) return 'Gin';
  if (importPaths.some((p) => p.includes('labstack/echo'))) return 'Echo';
  if (importPaths.some((p) => p.includes('go-chi/chi'))) return 'chi';
  if (importPaths.some((p) => p.includes('gofiber/fiber'))) return 'Fiber';
  if (importPaths.some((p) => p.includes('gorilla/mux'))) return 'gorilla/mux';
  return 'net/http';
}

export function parseGo(text: string): Promise<ParsedFile> {
  return withTree('go', text, (root) => {
    const result = emptyParsedFile('tree-sitter');
    result.hasSyntaxErrors = root.hasError;
    const topLevel = new Set<string>();

    const addSymbol = (
      name: string,
      kind: SymbolKind,
      node: Node,
      parent: string | null = null,
    ) => {
      result.symbols.push({
        name,
        kind,
        startLine: line(node),
        endLine: endLine(node),
        exported: /^[A-Z]/.test(name),
        parent,
      });
      if (!parent) topLevel.add(name);
    };

    for (const node of namedChildren(root)) {
      switch (node.type) {
        case 'package_clause':
          result.packageName = namedChildren(node)[0]?.text ?? null;
          break;
        case 'import_declaration':
          walk(node, (spec) => {
            if (spec.type !== 'import_spec') return undefined;
            const importPath = stringValue(spec.childForFieldName('path'));
            if (importPath === null) return false;
            const alias = spec.childForFieldName('name')?.text;
            if (alias === '_') {
              result.imports.push({
                specifier: importPath,
                line: line(spec),
                kind: 'side_effect',
                bindings: [],
              });
            } else {
              const local = alias ?? defaultGoPackageName(importPath);
              result.imports.push({
                specifier: importPath,
                line: line(spec),
                kind: 'static',
                bindings: [{ local, imported: '*', kind: 'namespace' }],
              });
            }
            return false;
          });
          break;
        case 'function_declaration':
          addSymbol(node.childForFieldName('name')!.text, 'function', node);
          break;
        case 'method_declaration': {
          const receiverType =
            node
              .childForFieldName('receiver')
              ?.text.match(/\*?\s*([A-Za-z_][A-Za-z0-9_]*)\s*(\[.*\])?\s*\)$/)?.[1] ?? null;
          addSymbol(node.childForFieldName('name')!.text, 'method', node, receiverType);
          break;
        }
        case 'type_declaration':
          for (const spec of namedChildren(node).filter(
            (c) => c.type === 'type_spec' || c.type === 'type_alias',
          )) {
            const typeNode = spec.childForFieldName('type');
            const kind: SymbolKind =
              typeNode?.type === 'struct_type'
                ? 'struct'
                : typeNode?.type === 'interface_type'
                  ? 'interface'
                  : 'type';
            addSymbol(spec.childForFieldName('name')!.text, kind, spec);
          }
          break;
        case 'var_declaration':
        case 'const_declaration':
          walk(node, (spec) => {
            if (spec.type !== 'var_spec' && spec.type !== 'const_spec') return undefined;
            for (const nameNode of spec.childrenForFieldName('name')) {
              if (nameNode.text !== '_') addSymbol(nameNode.text, 'variable', spec);
            }
            return false;
          });
          break;
      }
    }

    // --- References: pkg.Member through imports, and top-level names ------
    const packages = new Set(result.imports.flatMap((i) => i.bindings.map((b) => b.local)));
    const references = new Map<string, IdentifierRef>();
    const add = (name: string, member: string | null, at: Node, binding: 'import' | 'local') => {
      const key = `${name}|${member ?? ''}|${line(at)}`;
      if (!references.has(key)) references.set(key, { name, member, line: line(at), binding });
    };
    const collect = (node: Node, shadowed: Set<string>) => {
      if (node.type === 'import_declaration' || node.type === 'package_clause') return;
      if (
        node.type === 'function_declaration' ||
        node.type === 'method_declaration' ||
        node.type === 'func_literal'
      ) {
        shadowed = new Set([...shadowed, ...goLocalNames(node)]);
      }
      if (node.type === 'selector_expression') {
        const operand = node.childForFieldName('operand');
        if (
          operand?.type === 'identifier' &&
          packages.has(operand.text) &&
          !shadowed.has(operand.text)
        ) {
          add(operand.text, node.childForFieldName('field')?.text ?? null, node, 'import');
          return;
        }
      }
      if (node.type === 'qualified_type') {
        const pkg = node.childForFieldName('package');
        if (pkg && packages.has(pkg.text)) {
          add(pkg.text, node.childForFieldName('name')?.text ?? null, node, 'import');
          return;
        }
      }
      if (
        (node.type === 'identifier' || node.type === 'type_identifier') &&
        topLevel.has(node.text) &&
        !shadowed.has(node.text)
      ) {
        const parent = node.parent;
        const isDeclarationName =
          !!parent &&
          ['function_declaration', 'type_spec', 'type_alias', 'var_spec', 'const_spec'].includes(
            parent.type,
          ) &&
          parent.childrenForFieldName('name').some((n) => n.id === node.id);
        if (!isDeclarationName) add(node.text, null, node, 'local');
        return;
      }
      for (const child of namedChildren(node)) collect(child, shadowed);
    };
    collect(root, new Set());
    result.references = [...references.values()].sort(
      (a, b) => a.line - b.line || a.name.localeCompare(b.name),
    );

    // --- Endpoints ----------------------------------------------------------
    const framework = frameworkFor(result.imports.map((i) => i.specifier));
    walk(root, (node) => {
      if (node.type !== 'call_expression') return undefined;
      const fn = node.childForFieldName('function');
      if (fn?.type !== 'selector_expression') return undefined;
      const receiver = fn.childForFieldName('operand');
      const method = fn.childForFieldName('field')?.text ?? '';
      if (receiver?.type !== 'identifier') return undefined;
      const isHttpPackage = receiver.text === 'http' && packages.has('http');
      if (!isHttpPackage && !GO_ROUTE_RECEIVER.test(receiver.text)) return undefined;
      const args = namedChildren(node.childForFieldName('arguments')!);
      const pattern = stringValue(args[0]);
      if (pattern === null) return undefined;
      const handler =
        args[1] && (args[1].type === 'identifier' || args[1].type === 'selector_expression')
          ? args[1].text
          : null;

      if (GO_HANDLE_METHODS.has(method)) {
        // Go 1.22 patterns may carry a method: "GET /items/{id}".
        const match = /^(?:([A-Z]+)\s+)?(\/\S*)$/.exec(pattern);
        if (match)
          result.endpoints.push({
            method: match[1] ?? 'ALL',
            path: match[2]!,
            line: line(node),
            framework: isHttpPackage ? 'net/http' : framework,
            handler,
          });
      } else if (!isHttpPackage && GO_VERB_METHODS.has(method) && pattern.startsWith('/')) {
        result.endpoints.push({
          method: GO_VERB_METHODS.get(method)!,
          path: pattern,
          line: line(node),
          framework,
          handler,
        });
      }
      return undefined;
    });
    return result;
  });
}

/** Parameters, named results and := / var names inside a function: they shadow package-level names. */
function goLocalNames(fn: Node): string[] {
  const names: string[] = [];
  for (const field of ['parameters', 'result', 'receiver']) {
    const list = fn.childForFieldName(field);
    if (!list) continue;
    walk(list, (node) => {
      if (node.type === 'parameter_declaration' || node.type === 'variadic_parameter_declaration') {
        node.childrenForFieldName('name').forEach((n) => names.push(n.text));
        return false;
      }
      return undefined;
    });
  }
  const body = fn.childForFieldName('body');
  if (body) {
    walk(body, (node) => {
      if (node.type === 'func_literal') return false;
      if (node.type === 'short_var_declaration') {
        const left = node.childForFieldName('left');
        if (left) namedChildren(left).forEach((n) => n.type === 'identifier' && names.push(n.text));
      }
      if (node.type === 'var_spec')
        node.childrenForFieldName('name').forEach((n) => names.push(n.text));
      return undefined;
    });
  }
  return names;
}
