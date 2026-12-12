import { createRequire } from 'node:module';
import { isDirective } from './no-comments.mjs';

const requireFromCore = createRequire(new URL('../../packages/core/package.json', import.meta.url));

function outline(ts, fileName, code) {
  const source = ts.createSourceFile(fileName, code, ts.ScriptTarget.Latest, false);
  const isComment = (node) =>
    ts.isJSDoc(node) ||
    (ts.isJsxExpression(node) && !node.expression) ||
    (ts.isJsxText(node) && node.containsOnlyTriviaWhiteSpaces);
  const visit = (node) => {
    const children = node.getChildren(source).filter((child) => !isComment(child));
    return children.length > 0 ? [node.kind, ...children.map(visit)] : [node.kind, node.getText(source)];
  };
  return JSON.stringify(visit(source));
}

function compile(ts, fileName, code) {
  if (/\.d\.[cm]?ts$/.test(fileName)) return '';
  const { outputText, diagnostics } = ts.transpileModule(code, {
    fileName,
    reportDiagnostics: true,
    compilerOptions: {
      allowJs: true,
      jsx: ts.JsxEmit.ReactJSX,
      module: ts.ModuleKind.ESNext,
      removeComments: true,
      target: ts.ScriptTarget.ESNext,
      verbatimModuleSyntax: true,
    },
  });
  if (diagnostics.length > 0) {
    throw new Error(`${fileName}: ${ts.flattenDiagnosticMessageText(diagnostics[0].messageText, ' ')}`);
  }
  return outline(ts, 'compiled.js', outputText);
}

function directives(fileName, code) {
  const { ast } = requireFromCore('@typescript-eslint/parser').parseForESLint(code, {
    comment: true,
    ecmaFeatures: { jsx: !/\.[cm]?ts$/.test(fileName) },
    filePath: fileName,
    range: true,
  });
  const kept = ast.comments.filter((comment) => isDirective(comment, fileName)).map(({ value }) => value.trim());
  return JSON.stringify([code.match(/^#!.*/)?.[0] ?? null, ...kept]);
}

export function codeDifference(fileName, before, after) {
  const ts = requireFromCore('typescript');
  if (compile(ts, fileName, before) !== compile(ts, fileName, after)) return 'cambia el código compilado';
  if (outline(ts, fileName, before) !== outline(ts, fileName, after)) return 'cambia el código o sus tipos';
  if (directives(fileName, before) !== directives(fileName, after)) return 'cambia una directiva';
  return null;
}
