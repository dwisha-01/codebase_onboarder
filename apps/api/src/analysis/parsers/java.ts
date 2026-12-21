import {
  emptyParsedFile,
  type DetectedEndpoint,
  type IdentifierRef,
  type ParsedFile,
  type SymbolKind,
} from '../types.js';
import { endLine, line, namedChildren, walk, withTree, type Node } from './tree-sitter.js';

const TYPE_DECLARATIONS: Record<string, SymbolKind> = {
  class_declaration: 'class',
  interface_declaration: 'interface',
  enum_declaration: 'enum',
  record_declaration: 'class',
  annotation_type_declaration: 'interface',
};

const SPRING_MAPPINGS: Record<string, string | null> = {
  GetMapping: 'GET',
  PostMapping: 'POST',
  PutMapping: 'PUT',
  DeleteMapping: 'DELETE',
  PatchMapping: 'PATCH',
  RequestMapping: null, // method comes from the `method` argument, else ALL
};

function isPublic(declaration: Node): boolean {
  const modifiers = namedChildren(declaration).find((child) => child.type === 'modifiers');
  return modifiers ? /\bpublic\b/.test(modifiers.text) : false;
}

function annotations(declaration: Node): Node[] {
  const modifiers = namedChildren(declaration).find((child) => child.type === 'modifiers');
  return modifiers
    ? namedChildren(modifiers).filter(
        (m) => m.type === 'annotation' || m.type === 'marker_annotation',
      )
    : [];
}

function stringValue(node: Node | null | undefined): string | null {
  if (!node || node.type !== 'string_literal') return null;
  return namedChildren(node)
    .filter((part) => part.type === 'string_fragment')
    .map((part) => part.text)
    .join('');
}

/** Paths and HTTP method declared by a Spring mapping annotation. */
function readMapping(
  annotation: Node,
): { name: string; paths: string[]; methods: string[] } | null {
  const name = annotation.childForFieldName('name')?.text ?? '';
  if (!(name in SPRING_MAPPINGS)) return null;
  const args = annotation.childForFieldName('arguments');
  const paths: string[] = [];
  const methods: string[] = [];
  const addPaths = (value: Node | null) => {
    if (!value) return;
    if (value.type === 'element_value_array_initializer')
      namedChildren(value).forEach((v) => addPaths(v));
    else {
      const text = stringValue(value);
      if (text !== null) paths.push(text);
    }
  };
  for (const arg of args ? namedChildren(args) : []) {
    if (arg.type === 'element_value_pair') {
      const key = arg.childForFieldName('key')?.text;
      const value = arg.childForFieldName('value');
      if (key === 'value' || key === 'path') addPaths(value);
      if (key === 'method' && value) {
        for (const match of value.text.matchAll(/RequestMethod\.([A-Z]+)/g))
          methods.push(match[1]!);
      }
    } else {
      addPaths(arg);
    }
  }
  const fixed = SPRING_MAPPINGS[name];
  return { name, paths, methods: fixed ? [fixed] : methods.length > 0 ? methods : ['ALL'] };
}

function joinRoute(prefix: string, path: string): string {
  if (!prefix) return path;
  if (!path) return prefix;
  return `${prefix.replace(/\/+$/, '')}/${path.replace(/^\/+/, '')}`;
}

export function parseJava(text: string): Promise<ParsedFile> {
  return withTree('java', text, (root) => {
    const result = emptyParsedFile('tree-sitter');
    result.hasSyntaxErrors = root.hasError;

    for (const node of namedChildren(root)) {
      if (node.type === 'package_declaration') {
        result.packageName =
          namedChildren(node).find((c) => c.type === 'scoped_identifier' || c.type === 'identifier')
            ?.text ?? null;
      }
      if (node.type === 'import_declaration') {
        const isStatic = node.children.some((c) => c?.type === 'static');
        const isWildcard = namedChildren(node).some((c) => c.type === 'asterisk');
        const name = namedChildren(node).find(
          (c) => c.type === 'scoped_identifier' || c.type === 'identifier',
        )?.text;
        if (!name) continue;
        const segments = name.split('.');
        if (isWildcard) {
          result.imports.push({
            specifier: name,
            line: line(node),
            kind: 'static',
            bindings: [{ local: '*', imported: '*', kind: 'namespace' }],
          });
        } else if (isStatic) {
          // import static a.b.Util.helper -> module a.b.Util, binding helper
          const member = segments.pop()!;
          result.imports.push({
            specifier: segments.join('.'),
            line: line(node),
            kind: 'static',
            bindings: [{ local: member, imported: member, kind: 'named' }],
          });
        } else {
          const simple = segments[segments.length - 1]!;
          result.imports.push({
            specifier: name,
            line: line(node),
            kind: 'static',
            bindings: [{ local: simple, imported: simple, kind: 'named' }],
          });
        }
      }
    }

    // --- Types, methods and Spring endpoints --------------------------------
    const declaredTypes = new Set<string>();
    const visitType = (declaration: Node, parent: string | null, routePrefix: string) => {
      const kind = TYPE_DECLARATIONS[declaration.type];
      if (!kind) return;
      const name = declaration.childForFieldName('name')?.text;
      if (!name) return;
      declaredTypes.add(name);
      result.symbols.push({
        name,
        kind,
        startLine: line(declaration),
        endLine: endLine(declaration),
        exported: isPublic(declaration),
        parent,
      });

      let prefix = routePrefix;
      for (const annotation of annotations(declaration)) {
        const mapping = readMapping(annotation);
        if (mapping?.name === 'RequestMapping' && mapping.paths[0] !== undefined)
          prefix = joinRoute(routePrefix, mapping.paths[0]);
      }

      const body = declaration.childForFieldName('body');
      for (const member of body ? namedChildren(body) : []) {
        if (TYPE_DECLARATIONS[member.type]) {
          visitType(member, name, prefix);
          continue;
        }
        if (member.type !== 'method_declaration' && member.type !== 'constructor_declaration')
          continue;
        const methodName = member.childForFieldName('name')?.text;
        if (!methodName) continue;
        result.symbols.push({
          name: methodName,
          kind: 'method',
          startLine: line(member),
          endLine: endLine(member),
          exported: isPublic(member),
          parent: name,
        });
        for (const annotation of annotations(member)) {
          const mapping = readMapping(annotation);
          if (!mapping) continue;
          const paths = mapping.paths.length > 0 ? mapping.paths : [''];
          for (const path of paths) {
            const route = joinRoute(prefix, path);
            // Strict: the effective route must be a literal path that starts with "/".
            if (!route.startsWith('/')) continue;
            for (const method of mapping.methods) {
              result.endpoints.push({
                method,
                path: route,
                line: line(annotation),
                framework: 'Spring',
                handler: `${name}.${methodName}`,
              } satisfies DetectedEndpoint);
            }
          }
        }
      }
    };
    for (const node of namedChildren(root)) visitType(node, null, '');

    // --- References to imported classes/members and declared types --------
    const imported = new Set(
      result.imports.flatMap((i) => i.bindings.map((b) => b.local)).filter((n) => n !== '*'),
    );
    const references = new Map<string, IdentifierRef>();
    walk(root, (node) => {
      if (node.type === 'import_declaration' || node.type === 'package_declaration') return false;
      if (node.type !== 'identifier' && node.type !== 'type_identifier') return undefined;
      const parent = node.parent;
      const name = node.text;
      if (
        parent &&
        TYPE_DECLARATIONS[parent.type] &&
        parent.childForFieldName('name')?.id === node.id
      )
        return undefined;
      const isImport = imported.has(name);
      if (!isImport && !declaredTypes.has(name)) return undefined;
      // Only the object side of `obj.member` refers to the import; the member name itself does not.
      if (parent?.type === 'field_access' && parent.childForFieldName('field')?.id === node.id)
        return undefined;
      // `obj.m()` -> m is a member name; a bare `m()` is a call to a statically imported or own method.
      if (
        parent?.type === 'method_invocation' &&
        parent.childForFieldName('name')?.id === node.id &&
        parent.childForFieldName('object')
      ) {
        return undefined;
      }
      let member: string | null = null;
      if (
        parent?.type === 'method_invocation' &&
        parent.childForFieldName('object')?.id === node.id
      )
        member = parent.childForFieldName('name')?.text ?? null;
      if (parent?.type === 'field_access' && parent.childForFieldName('object')?.id === node.id)
        member = parent.childForFieldName('field')?.text ?? null;
      const key = `${name}|${member ?? ''}|${line(node)}`;
      if (!references.has(key))
        references.set(key, {
          name,
          member,
          line: line(node),
          binding: isImport ? 'import' : 'local',
        });
      return undefined;
    });
    result.references = [...references.values()].sort(
      (a, b) => a.line - b.line || a.name.localeCompare(b.name),
    );
    return result;
  });
}
