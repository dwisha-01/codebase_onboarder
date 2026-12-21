import ts from 'typescript';
import {
  emptyParsedFile,
  HTTP_METHODS,
  ROUTER_RECEIVER,
  type DetectedEndpoint,
  type IdentifierRef,
  type ImportBinding,
  type ImportDecl,
  type ParsedFile,
  type SymbolDecl,
  type SymbolKind,
} from '../types.js';

export interface SourceInput {
  path: string;
  text: string;
}

const VIRTUAL_ROOT = '/__repo__/';

function scriptKindFor(path: string): ts.ScriptKind {
  const lower = path.toLowerCase();
  if (lower.endsWith('.tsx')) return ts.ScriptKind.TSX;
  if (lower.endsWith('.jsx')) return ts.ScriptKind.JSX;
  if (/\.(js|mjs|cjs)$/.test(lower)) return ts.ScriptKind.JS;
  return ts.ScriptKind.TS;
}

export function isTypeScriptFamily(path: string): boolean {
  return /\.(ts|tsx|mts|cts|js|jsx|mjs|cjs)$/i.test(path) && !/\.d\.ts$/i.test(path);
}

/**
 * Parses TypeScript/JavaScript files with the TypeScript compiler. Files are bound in one in-memory
 * program per batch (no lib, no module resolution), which is enough for the checker to tell whether
 * an identifier refers to an import or a top-level declaration, respecting shadowing.
 */
export function parseTypeScriptFiles(inputs: SourceInput[]): Map<string, ParsedFile> {
  const results = new Map<string, ParsedFile>();
  if (inputs.length === 0) return results;

  const sources = new Map<string, ts.SourceFile>();
  for (const input of inputs) {
    const fileName = VIRTUAL_ROOT + input.path;
    sources.set(
      fileName,
      ts.createSourceFile(
        fileName,
        input.text,
        ts.ScriptTarget.Latest,
        true,
        scriptKindFor(input.path),
      ),
    );
  }
  const options: ts.CompilerOptions = {
    noLib: true,
    noResolve: true,
    allowJs: true,
    checkJs: false,
    noEmit: true,
    jsx: ts.JsxEmit.Preserve,
    target: ts.ScriptTarget.Latest,
    module: ts.ModuleKind.ESNext,
    types: [],
  };
  const host: ts.CompilerHost = {
    getSourceFile: (fileName) => sources.get(fileName),
    getDefaultLibFileName: () => `${VIRTUAL_ROOT}lib.d.ts`,
    writeFile: () => {},
    getCurrentDirectory: () => '/',
    getDirectories: () => [],
    fileExists: (fileName) => sources.has(fileName),
    readFile: () => undefined,
    getCanonicalFileName: (fileName) => fileName,
    useCaseSensitiveFileNames: () => true,
    getNewLine: () => '\n',
  };
  const program = ts.createProgram({ rootNames: [...sources.keys()], options, host });
  const checker = program.getTypeChecker();

  for (const input of inputs) {
    const sourceFile = program.getSourceFile(VIRTUAL_ROOT + input.path);
    if (!sourceFile) continue;
    const parsed = analyzeSourceFile(sourceFile, checker);
    parsed.hasSyntaxErrors = program.getSyntacticDiagnostics(sourceFile).length > 0;
    results.set(input.path, parsed);
  }
  return results;
}

function hasModifier(node: ts.Node, kind: ts.SyntaxKind): boolean {
  return (
    ts.canHaveModifiers(node) && (ts.getModifiers(node)?.some((m) => m.kind === kind) ?? false)
  );
}

function stringLiteralText(node: ts.Node | undefined): string | null {
  if (!node) return null;
  if (ts.isStringLiteral(node) || ts.isNoSubstitutionTemplateLiteral(node)) return node.text;
  return null;
}

function analyzeSourceFile(sf: ts.SourceFile, checker: ts.TypeChecker): ParsedFile {
  const result = emptyParsedFile('typescript');
  const lineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getStart(sf)).line + 1;
  const endLineOf = (node: ts.Node) => sf.getLineAndCharacterOfPosition(node.getEnd()).line + 1;

  /** Symbols whose uses we record, keyed by checker symbol. */
  const tracked = new Map<
    ts.Symbol,
    { name: string; binding: 'import' | 'local'; namespace: boolean }
  >();
  /** Declaration-name identifiers (never counted as references). */
  const declarationNames = new Set<ts.Node>();

  const track = (nameNode: ts.Identifier, binding: 'import' | 'local', namespace = false) => {
    declarationNames.add(nameNode);
    const symbol = checker.getSymbolAtLocation(nameNode);
    if (symbol) tracked.set(symbol, { name: nameNode.text, binding, namespace });
  };

  const addSymbol = (
    name: string,
    kind: SymbolKind,
    node: ts.Node,
    exported: boolean,
    parent: string | null = null,
  ) => {
    result.symbols.push({
      name,
      kind,
      startLine: lineOf(node),
      endLine: endLineOf(node),
      exported,
      parent,
    } satisfies SymbolDecl);
  };

  /** require() calls already recorded as CommonJS re-exports (not repeated as plain requires). */
  const handledRequires = new Set<ts.Node>();

  /**
   * Identifiers that are the module.exports object: `module.exports = res`, `var app = exports = module.exports = {}`.
   * Properties assigned on them at the top level (`res.json = ...`) are exported symbols.
   */
  const exportObjects = new Set<string>();
  {
    const chainHasModuleExports = (expression: ts.Expression): ts.Expression | null => {
      let value = expression;
      let found = false;
      while (
        ts.isBinaryExpression(value) &&
        value.operatorToken.kind === ts.SyntaxKind.EqualsToken
      ) {
        const target = value.left;
        if (
          ts.isPropertyAccessExpression(target) &&
          ts.isIdentifier(target.expression) &&
          target.expression.text === 'module' &&
          target.name.text === 'exports'
        )
          found = true;
        value = value.right;
      }
      return found ? value : null;
    };
    for (const statement of sf.statements) {
      if (ts.isExpressionStatement(statement)) {
        const value = chainHasModuleExports(statement.expression);
        if (value && ts.isIdentifier(value)) exportObjects.add(value.text);
      } else if (ts.isVariableStatement(statement)) {
        for (const declaration of statement.declarationList.declarations) {
          if (
            ts.isIdentifier(declaration.name) &&
            declaration.initializer &&
            chainHasModuleExports(declaration.initializer)
          ) {
            exportObjects.add(declaration.name.text);
          }
        }
      }
    }
  }

  /**
   * CommonJS exports: `module.exports = X`, `exports = module.exports = X`, `module.exports = { a, b: c }`,
   * `module.exports = require('./x')`, and `exports.name = ...` / `module.exports.name = ...`.
   */
  const handleCommonJsExport = (statement: ts.ExpressionStatement) => {
    const isModuleExports = (node: ts.Expression) =>
      ts.isPropertyAccessExpression(node) &&
      ts.isIdentifier(node.expression) &&
      node.expression.text === 'module' &&
      node.name.text === 'exports';
    const isExportsIdentifier = (node: ts.Expression) =>
      ts.isIdentifier(node) && node.text === 'exports';
    const isAssignment = (node: ts.Expression): node is ts.BinaryExpression =>
      ts.isBinaryExpression(node) && node.operatorToken.kind === ts.SyntaxKind.EqualsToken;

    if (!isAssignment(statement.expression)) return;
    // `app.listen = function () {}` where `app` is the module.exports object.
    const left = statement.expression.left;
    if (
      ts.isPropertyAccessExpression(left) &&
      ts.isIdentifier(left.expression) &&
      exportObjects.has(left.expression.text)
    ) {
      const assigned = statement.expression.right;
      const isFunction = ts.isFunctionExpression(assigned) || ts.isArrowFunction(assigned);
      addSymbol(
        left.name.text,
        isFunction ? 'function' : ts.isClassExpression(assigned) ? 'class' : 'variable',
        statement,
        true,
      );
      return;
    }
    const targets: ts.Expression[] = [statement.expression.left];
    let value: ts.Expression = statement.expression.right;
    while (isAssignment(value)) {
      targets.push(value.left);
      value = value.right;
    }
    const isFunctionValue =
      ts.isFunctionExpression(value) || ts.isArrowFunction(value) || ts.isClassExpression(value);

    for (const target of targets) {
      if (isModuleExports(target) || isExportsIdentifier(target)) {
        if (!targets.some(isModuleExports)) continue; // a bare `exports = x` exports nothing
        if (ts.isIdentifier(value)) {
          result.exportAliases.push({ exported: 'default', local: value.text });
        } else if (
          ts.isCallExpression(value) &&
          ts.isIdentifier(value.expression) &&
          value.expression.text === 'require'
        ) {
          const specifier = stringLiteralText(value.arguments[0]);
          if (specifier !== null) {
            handledRequires.add(value);
            result.imports.push({
              specifier,
              line: lineOf(statement),
              kind: 'reexport',
              bindings: [
                { local: '*', imported: '*', kind: 'namespace' },
                { local: 'default', imported: 'default', kind: 'default' },
              ],
            });
          }
        } else if (ts.isObjectLiteralExpression(value)) {
          for (const property of value.properties) {
            if (ts.isShorthandPropertyAssignment(property)) {
              result.exportAliases.push({
                exported: property.name.text,
                local: property.name.text,
              });
            } else if (ts.isPropertyAssignment(property) && ts.isIdentifier(property.name)) {
              if (ts.isIdentifier(property.initializer))
                result.exportAliases.push({
                  exported: property.name.text,
                  local: property.initializer.text,
                });
              else
                addSymbol(
                  property.name.text,
                  ts.isFunctionLike(property.initializer) ? 'function' : 'variable',
                  property,
                  true,
                );
            } else if (ts.isMethodDeclaration(property) && ts.isIdentifier(property.name)) {
              addSymbol(property.name.text, 'function', property, true);
            }
          }
        } else if (isFunctionValue) {
          const name =
            (ts.isFunctionExpression(value) || ts.isClassExpression(value)) && value.name
              ? value.name.text
              : 'default';
          addSymbol(name, ts.isClassExpression(value) ? 'class' : 'function', statement, true);
          if (name !== 'default') result.exportAliases.push({ exported: 'default', local: name });
        }
        break;
      }
      // exports.name = ... / module.exports.name = ...
      if (
        ts.isPropertyAccessExpression(target) &&
        (isExportsIdentifier(target.expression) || isModuleExports(target.expression))
      ) {
        const name = target.name.text;
        if (ts.isIdentifier(value) && value.text !== name)
          result.exportAliases.push({ exported: name, local: value.text });
        else
          addSymbol(
            name,
            isFunctionValue ? (ts.isClassExpression(value) ? 'class' : 'function') : 'variable',
            statement,
            true,
          );
      }
    }
  };

  // --- Top-level statements: imports, exports, declarations -----------------
  for (const statement of sf.statements) {
    const exported = hasModifier(statement, ts.SyntaxKind.ExportKeyword);
    const isDefault = hasModifier(statement, ts.SyntaxKind.DefaultKeyword);

    if (ts.isImportDeclaration(statement)) {
      const specifier = stringLiteralText(statement.moduleSpecifier);
      if (specifier === null) continue;
      const bindings: ImportBinding[] = [];
      const clause = statement.importClause;
      if (clause?.name) {
        bindings.push({ local: clause.name.text, imported: 'default', kind: 'default' });
        track(clause.name, 'import');
      }
      const named = clause?.namedBindings;
      if (named && ts.isNamespaceImport(named)) {
        bindings.push({ local: named.name.text, imported: '*', kind: 'namespace' });
        track(named.name, 'import', true);
      } else if (named && ts.isNamedImports(named)) {
        for (const element of named.elements) {
          const imported = element.propertyName ? element.propertyName.text : element.name.text;
          bindings.push({
            local: element.name.text,
            imported,
            kind: imported === 'default' ? 'default' : 'named',
          });
          track(element.name, 'import');
        }
      }
      result.imports.push({
        specifier,
        line: lineOf(statement),
        kind: clause ? 'static' : 'side_effect',
        bindings,
        typeOnly:
          !!clause &&
          (clause.isTypeOnly ||
            (!clause.name &&
              !!named &&
              ts.isNamedImports(named) &&
              named.elements.length > 0 &&
              named.elements.every((element) => element.isTypeOnly))),
      });
      continue;
    }

    if (
      ts.isImportEqualsDeclaration(statement) &&
      ts.isExternalModuleReference(statement.moduleReference)
    ) {
      const specifier = stringLiteralText(statement.moduleReference.expression);
      if (specifier !== null) {
        result.imports.push({
          specifier,
          line: lineOf(statement),
          kind: 'require',
          bindings: [{ local: statement.name.text, imported: '*', kind: 'namespace' }],
        });
        track(statement.name, 'import', true);
      }
      continue;
    }

    if (ts.isExportDeclaration(statement)) {
      const specifier = stringLiteralText(statement.moduleSpecifier);
      const clause = statement.exportClause;
      if (specifier !== null) {
        const bindings: ImportBinding[] = [];
        if (!clause) bindings.push({ local: '*', imported: '*', kind: 'namespace' });
        else if (ts.isNamespaceExport(clause))
          bindings.push({ local: clause.name.text, imported: '*', kind: 'namespace' });
        else {
          for (const element of clause.elements) {
            const imported = element.propertyName ? element.propertyName.text : element.name.text;
            bindings.push({
              local: element.name.text,
              imported,
              kind: imported === 'default' ? 'default' : 'named',
            });
          }
        }
        result.imports.push({
          specifier,
          line: lineOf(statement),
          kind: 'reexport',
          bindings,
          typeOnly: statement.isTypeOnly,
        });
      } else if (clause && ts.isNamedExports(clause)) {
        for (const element of clause.elements) {
          const local = element.propertyName ? element.propertyName.text : element.name.text;
          result.exportAliases.push({ exported: element.name.text, local });
        }
      }
      continue;
    }

    if (
      ts.isExportAssignment(statement) &&
      !statement.isExportEquals &&
      ts.isIdentifier(statement.expression)
    ) {
      result.exportAliases.push({ exported: 'default', local: statement.expression.text });
      continue;
    }

    if (ts.isFunctionDeclaration(statement)) {
      const name = statement.name?.text ?? 'default';
      addSymbol(name, 'function', statement, exported);
      if (statement.name) track(statement.name, 'local');
      if (isDefault && statement.name)
        result.exportAliases.push({ exported: 'default', local: name });
    } else if (ts.isClassDeclaration(statement)) {
      const name = statement.name?.text ?? 'default';
      addSymbol(name, 'class', statement, exported);
      if (statement.name) track(statement.name, 'local');
      if (isDefault && statement.name)
        result.exportAliases.push({ exported: 'default', local: name });
      for (const member of statement.members) {
        if (
          (ts.isMethodDeclaration(member) ||
            ts.isGetAccessor(member) ||
            ts.isSetAccessor(member)) &&
          member.name &&
          ts.isIdentifier(member.name)
        ) {
          addSymbol(member.name.text, 'method', member, false, name);
        }
      }
    } else if (ts.isInterfaceDeclaration(statement)) {
      addSymbol(statement.name.text, 'interface', statement, exported);
      track(statement.name, 'local');
    } else if (ts.isTypeAliasDeclaration(statement)) {
      addSymbol(statement.name.text, 'type', statement, exported);
      track(statement.name, 'local');
    } else if (ts.isEnumDeclaration(statement)) {
      addSymbol(statement.name.text, 'enum', statement, exported);
      track(statement.name, 'local');
    } else if (ts.isModuleDeclaration(statement) && ts.isIdentifier(statement.name)) {
      addSymbol(statement.name.text, 'module', statement, exported);
      track(statement.name, 'local');
    } else if (ts.isExpressionStatement(statement)) {
      handleCommonJsExport(statement);
    } else if (ts.isVariableStatement(statement)) {
      for (const declaration of statement.declarationList.declarations) {
        // const x = require('y')  /  const { a, b: c } = require('y')
        const requireSpecifier =
          declaration.initializer &&
          ts.isCallExpression(declaration.initializer) &&
          ts.isIdentifier(declaration.initializer.expression) &&
          declaration.initializer.expression.text === 'require'
            ? stringLiteralText(declaration.initializer.arguments[0])
            : null;
        if (requireSpecifier !== null) {
          const bindings: ImportBinding[] = [];
          if (ts.isIdentifier(declaration.name)) {
            bindings.push({ local: declaration.name.text, imported: '*', kind: 'namespace' });
            track(declaration.name, 'import', true);
          } else if (ts.isObjectBindingPattern(declaration.name)) {
            for (const element of declaration.name.elements) {
              if (!ts.isIdentifier(element.name)) continue;
              const imported =
                element.propertyName && ts.isIdentifier(element.propertyName)
                  ? element.propertyName.text
                  : element.name.text;
              bindings.push({ local: element.name.text, imported, kind: 'named' });
              track(element.name, 'import');
            }
          }
          result.imports.push({
            specifier: requireSpecifier,
            line: lineOf(statement),
            kind: 'require',
            bindings,
          });
          continue;
        }
        if (!ts.isIdentifier(declaration.name)) continue;
        const init = declaration.initializer;
        const isFunction = !!init && (ts.isArrowFunction(init) || ts.isFunctionExpression(init));
        addSymbol(declaration.name.text, isFunction ? 'function' : 'variable', statement, exported);
        track(declaration.name, 'local');
      }
    }
  }

  // --- Whole-tree walk: nested require()/import(), references, endpoints ----
  const topLevelRequireLines = new Set(
    result.imports.filter((i) => i.kind === 'require').map((i) => `${i.line}:${i.specifier}`),
  );
  const references = new Map<string, IdentifierRef>();

  const visit = (node: ts.Node): void => {
    if (
      ts.isImportDeclaration(node) ||
      ts.isExportDeclaration(node) ||
      ts.isImportEqualsDeclaration(node)
    )
      return;

    if (ts.isCallExpression(node)) {
      // Dynamic import('x') and require('x') that are not top-level bindings.
      const specifier = stringLiteralText(node.arguments[0]);
      if (specifier !== null && node.expression.kind === ts.SyntaxKind.ImportKeyword) {
        result.imports.push({ specifier, line: lineOf(node), kind: 'dynamic', bindings: [] });
      } else if (
        specifier !== null &&
        ts.isIdentifier(node.expression) &&
        node.expression.text === 'require'
      ) {
        const key = `${lineOf(node)}:${specifier}`;
        if (!topLevelRequireLines.has(key) && !handledRequires.has(node))
          result.imports.push({ specifier, line: lineOf(node), kind: 'require', bindings: [] });
      }
      const endpoint = endpointFromCall(node, sf);
      if (endpoint) result.endpoints.push(endpoint);
    }

    if (
      ts.isIdentifier(node) &&
      !declarationNames.has(node) &&
      !ts.isExportSpecifier(node.parent)
    ) {
      let symbol = checker.getSymbolAtLocation(node);
      if (ts.isShorthandPropertyAssignment(node.parent) && node.parent.name === node) {
        symbol = checker.getShorthandAssignmentValueSymbol(node.parent);
      }
      const target = symbol ? tracked.get(symbol) : undefined;
      if (target) {
        let member: string | null = null;
        if (target.namespace) {
          if (ts.isPropertyAccessExpression(node.parent) && node.parent.expression === node)
            member = node.parent.name.text;
          else if (ts.isQualifiedName(node.parent) && node.parent.left === node)
            member = node.parent.right.text;
        }
        const line = lineOf(node);
        const key = `${target.name}|${member ?? ''}|${line}`;
        if (!references.has(key))
          references.set(key, { name: target.name, member, line, binding: target.binding });
      }
    }
    ts.forEachChild(node, visit);
  };
  ts.forEachChild(sf, visit);
  result.references = [...references.values()].sort(
    (a, b) => a.line - b.line || a.name.localeCompare(b.name),
  );
  return result;
}

/**
 * `app.get('/x', handler)`, `router.post('/x', ...)`, `fastify.delete('/x', ...)` and
 * `router.route('/x').get(handler)`. Only receivers matching ROUTER_RECEIVER and literal paths
 * starting with "/" count, so `headers.get('content-type')` or `app.get('env')` do not.
 */
function endpointFromCall(call: ts.CallExpression, sf: ts.SourceFile): DetectedEndpoint | null {
  if (!ts.isPropertyAccessExpression(call.expression)) return null;
  const method = call.expression.name.text;
  if (!HTTP_METHODS.has(method)) return null;
  const receiver = call.expression.expression;

  let path: string | null = null;
  let receiverName: string | null = null;
  let handlerArgs: readonly ts.Expression[] = call.arguments.slice(1);

  if (ts.isIdentifier(receiver)) {
    receiverName = receiver.text;
    path = stringLiteralText(call.arguments[0]);
  } else if (
    ts.isCallExpression(receiver) &&
    ts.isPropertyAccessExpression(receiver.expression) &&
    receiver.expression.name.text === 'route' &&
    ts.isIdentifier(receiver.expression.expression)
  ) {
    receiverName = receiver.expression.expression.text;
    path = stringLiteralText(receiver.arguments[0]);
    handlerArgs = call.arguments;
  }
  if (
    !receiverName ||
    !ROUTER_RECEIVER.test(receiverName) ||
    path === null ||
    !path.startsWith('/')
  )
    return null;

  const last = handlerArgs[handlerArgs.length - 1];
  const handler =
    last && (ts.isIdentifier(last) || ts.isPropertyAccessExpression(last))
      ? last.getText(sf)
      : null;
  return {
    method: method === 'all' ? 'ALL' : method.toUpperCase(),
    path,
    line: sf.getLineAndCharacterOfPosition(call.getStart(sf)).line + 1,
    framework: receiverName === 'fastify' ? 'Fastify' : 'Express-style router',
    handler,
  };
}

export type { ImportDecl };
