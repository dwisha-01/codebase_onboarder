import {
  emptyParsedFile,
  type DetectedEndpoint,
  type IdentifierRef,
  type ImportBinding,
  type ParsedFile,
} from '../types.js';
import { endLine, line, namedChildren, walk, withTree, type Node } from './tree-sitter.js';

const PY_ROUTE_RECEIVER =
  /^(app|server|router|api|bp|blueprint|[a-z][a-z0-9_]*_(bp|router|blueprint|api|app))$/;
const PY_HTTP_DECORATORS = new Set(['get', 'post', 'put', 'patch', 'delete', 'head', 'options']);

/** Text of a plain string literal (no f-string interpolation), else null. */
function stringLiteral(node: Node | null | undefined): string | null {
  if (!node || node.type !== 'string') return null;
  const parts = namedChildren(node);
  if (parts.some((part) => part.type === 'interpolation')) return null;
  return parts
    .filter((part) => part.type === 'string_content')
    .map((part) => part.text)
    .join('');
}

function definitionOf(node: Node): Node | null {
  if (node.type === 'function_definition' || node.type === 'class_definition') return node;
  if (node.type === 'decorated_definition') return node.childForFieldName('definition');
  return null;
}

/** True when `node` sits in the body of `if TYPE_CHECKING:` / `if typing.TYPE_CHECKING:` (not its else branch). */
function underTypeChecking(node: Node): boolean {
  let child: Node = node;
  let parent = node.parent;
  while (parent) {
    if (
      parent.type === 'if_statement' &&
      /\bTYPE_CHECKING\b/.test(parent.childForFieldName('condition')?.text ?? '')
    ) {
      return parent.childForFieldName('consequence')?.id === child.id;
    }
    child = parent;
    parent = parent.parent;
  }
  return false;
}

export function parsePython(text: string): Promise<ParsedFile> {
  return withTree('python', text, (root) => {
    const result = emptyParsedFile('tree-sitter');
    result.hasSyntaxErrors = root.hasError;

    // --- Imports (anywhere in the file) ---------------------------------
    walk(root, (node) => {
      if (node.type === 'import_statement') {
        for (const child of namedChildren(node)) {
          if (child.type === 'dotted_name') {
            // `import a.b` binds the top-level name `a`.
            result.imports.push({
              specifier: child.text,
              line: line(node),
              kind: 'static',
              bindings: [{ local: child.text.split('.')[0]!, imported: '*', kind: 'namespace' }],
              typeOnly: underTypeChecking(node),
            });
          } else if (child.type === 'aliased_import') {
            const name = child.childForFieldName('name')!.text;
            const alias = child.childForFieldName('alias')!.text;
            result.imports.push({
              specifier: name,
              line: line(node),
              kind: 'static',
              bindings: [{ local: alias, imported: '*', kind: 'namespace' }],
              typeOnly: underTypeChecking(node),
            });
          }
        }
        return false;
      }
      if (node.type === 'import_from_statement') {
        const moduleNode = node.childForFieldName('module_name');
        if (!moduleNode) return false;
        const bindings: ImportBinding[] = [];
        for (const nameNode of node.childrenForFieldName('name')) {
          if (nameNode.type === 'dotted_name') {
            bindings.push({ local: nameNode.text, imported: nameNode.text, kind: 'named' });
          } else if (nameNode.type === 'aliased_import') {
            bindings.push({
              local: nameNode.childForFieldName('alias')!.text,
              imported: nameNode.childForFieldName('name')!.text,
              kind: 'named',
            });
          }
        }
        if (namedChildren(node).some((child) => child.type === 'wildcard_import')) {
          bindings.push({ local: '*', imported: '*', kind: 'namespace' });
        }
        result.imports.push({
          specifier: moduleNode.text,
          line: line(node),
          kind: 'static',
          bindings,
          typeOnly: underTypeChecking(node),
        });
        return false;
      }
      return undefined;
    });

    // --- Symbols ----------------------------------------------------------
    let allList: Set<string> | null = null;
    const topLevel = new Set<string>();
    for (const statement of namedChildren(root)) {
      const definition = definitionOf(statement);
      if (definition) {
        const name = definition.childForFieldName('name')!.text;
        const isClass = definition.type === 'class_definition';
        result.symbols.push({
          name,
          kind: isClass ? 'class' : 'function',
          startLine: line(statement),
          endLine: endLine(statement),
          exported: true,
          parent: null,
        });
        topLevel.add(name);
        if (isClass) {
          for (const member of namedChildren(definition.childForFieldName('body')!)) {
            const method = definitionOf(member);
            if (method?.type === 'function_definition') {
              result.symbols.push({
                name: method.childForFieldName('name')!.text,
                kind: 'method',
                startLine: line(member),
                endLine: endLine(member),
                exported: true,
                parent: name,
              });
            }
          }
        }
        continue;
      }
      if (statement.type === 'expression_statement') {
        const assignment = namedChildren(statement)[0];
        const left =
          assignment?.type === 'assignment' ? assignment.childForFieldName('left') : null;
        if (left?.type === 'identifier') {
          if (left.text === '__all__') {
            const right = assignment!.childForFieldName('right');
            allList = new Set(
              right
                ? namedChildren(right)
                    .map(stringLiteral)
                    .filter((v): v is string => v !== null)
                : [],
            );
          } else {
            result.symbols.push({
              name: left.text,
              kind: 'variable',
              startLine: line(statement),
              endLine: endLine(statement),
              exported: true,
              parent: null,
            });
            topLevel.add(left.text);
          }
        }
      }
    }
    // Public API: __all__ when present, otherwise names without a leading underscore.
    for (const symbol of result.symbols) {
      if (symbol.parent)
        symbol.exported = !symbol.name.startsWith('_') || symbol.name.startsWith('__');
      else symbol.exported = allList ? allList.has(symbol.name) : !symbol.name.startsWith('_');
    }

    // --- References -------------------------------------------------------
    // Any imported name may be a module (`from . import util`), so `name.attr` records attr as the member.
    const imported = new Set<string>();
    for (const imp of result.imports) {
      for (const b of imp.bindings) if (b.local !== '*') imported.add(b.local);
    }
    const references = new Map<string, IdentifierRef>();
    const collect = (node: Node, shadowed: Set<string>) => {
      const type = node.type;
      if (
        type === 'import_statement' ||
        type === 'import_from_statement' ||
        type === 'future_import_statement'
      )
        return;
      if (type === 'function_definition' || type === 'lambda') {
        shadowed = new Set([...shadowed, ...localNames(node)]);
      }
      if (type === 'identifier') {
        const parent = node.parent;
        const isDeclarationName =
          (parent?.type === 'function_definition' || parent?.type === 'class_definition') &&
          parent.childForFieldName('name')?.id === node.id;
        const isAttributeName =
          parent?.type === 'attribute' && parent.childForFieldName('attribute')?.id === node.id;
        const isKeyword =
          parent?.type === 'keyword_argument' && parent.childForFieldName('name')?.id === node.id;
        const name = node.text;
        if (!isDeclarationName && !isAttributeName && !isKeyword && !shadowed.has(name)) {
          const isImport = imported.has(name);
          if (isImport || topLevel.has(name)) {
            const isTopLevelAssignmentTarget =
              parent?.type === 'assignment' &&
              parent.parent?.parent?.type === 'module' &&
              parent.childForFieldName('left')?.id === node.id;
            if (!isTopLevelAssignmentTarget) {
              const member =
                isImport &&
                parent?.type === 'attribute' &&
                parent.childForFieldName('object')?.id === node.id
                  ? (parent.childForFieldName('attribute')?.text ?? null)
                  : null;
              const key = `${name}|${member ?? ''}|${line(node)}`;
              if (!references.has(key))
                references.set(key, {
                  name,
                  member,
                  line: line(node),
                  binding: isImport ? 'import' : 'local',
                });
            }
          }
        }
        return;
      }
      for (const child of namedChildren(node)) collect(child, shadowed);
    };
    collect(root, new Set());
    result.references = [...references.values()].sort(
      (a, b) => a.line - b.line || a.name.localeCompare(b.name),
    );

    // --- Endpoints (Flask / FastAPI decorators) ---------------------------
    const framework = result.imports.some(
      (i) => i.specifier === 'fastapi' || i.specifier.startsWith('fastapi.'),
    )
      ? 'FastAPI'
      : result.imports.some((i) => i.specifier === 'flask' || i.specifier.startsWith('flask.'))
        ? 'Flask'
        : 'Python web framework';
    walk(root, (node) => {
      if (node.type !== 'decorated_definition') return undefined;
      const definition = node.childForFieldName('definition');
      const handler = definition?.childForFieldName('name')?.text ?? null;
      for (const decorator of namedChildren(node).filter((child) => child.type === 'decorator')) {
        for (const endpoint of endpointsFromDecorator(decorator, handler, framework))
          result.endpoints.push(endpoint);
      }
      return undefined;
    });
    return result;
  });
}

/** Parameters and assigned names of a function: these shadow module-level names inside it. */
function localNames(fn: Node): string[] {
  const names: string[] = [];
  const params = fn.childForFieldName('parameters');
  if (params) {
    walk(params, (node) => {
      if (node.type === 'identifier') names.push(node.text);
      if (node.type === 'default_parameter' || node.type === 'typed_default_parameter') {
        const name = node.childForFieldName('name');
        if (name) names.push(name.text);
        return false;
      }
      return undefined;
    });
  }
  const body = fn.childForFieldName('body');
  if (body) {
    walk(body, (node) => {
      if (node.type === 'function_definition' || node.type === 'class_definition') return false;
      if (node.type === 'assignment' || node.type === 'augmented_assignment') {
        const left = node.childForFieldName('left');
        if (left?.type === 'identifier') names.push(left.text);
      }
      if (node.type === 'for_statement') {
        const left = node.childForFieldName('left');
        if (left?.type === 'identifier') names.push(left.text);
      }
      return undefined;
    });
  }
  return names;
}

function endpointsFromDecorator(
  decorator: Node,
  handler: string | null,
  framework: string,
): DetectedEndpoint[] {
  const call = namedChildren(decorator)[0];
  if (call?.type !== 'call') return [];
  const fn = call.childForFieldName('function');
  if (fn?.type !== 'attribute') return [];
  const receiver = fn.childForFieldName('object');
  const method = fn.childForFieldName('attribute')?.text ?? '';
  if (receiver?.type !== 'identifier' || !PY_ROUTE_RECEIVER.test(receiver.text)) return [];

  const args = namedChildren(call.childForFieldName('arguments')!);
  const path = stringLiteral(args.find((arg) => arg.type === 'string'));
  if (path === null || !path.startsWith('/')) return [];
  const at = line(decorator);

  if (PY_HTTP_DECORATORS.has(method)) {
    return [{ method: method.toUpperCase(), path, line: at, framework, handler }];
  }
  if (method === 'route' || method === 'api_route') {
    const methodsArg = args.find(
      (arg) => arg.type === 'keyword_argument' && arg.childForFieldName('name')?.text === 'methods',
    );
    const values = methodsArg
      ? namedChildren(methodsArg.childForFieldName('value')!)
          .map(stringLiteral)
          .filter((v): v is string => v !== null)
      : [];
    const methods = values.length > 0 ? values.map((v) => v.toUpperCase()) : ['GET'];
    return methods.map((m) => ({
      method: m,
      path,
      line: at,
      framework: method === 'route' && framework === 'Python web framework' ? 'Flask' : framework,
      handler,
    }));
  }
  return [];
}
