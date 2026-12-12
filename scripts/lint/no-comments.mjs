export const RULE = 'pos/no-comments';

export const CODE_EXTENSIONS = ['js', 'jsx', 'cjs', 'mjs', 'ts', 'tsx', 'mts', 'cts'];

const RULE_NAME = /^[@\w][\w@./-]*$/;
const ESLINT_DIRECTIVE = /^\s*eslint-(disable-next-line|disable-line|disable|enable)(?=\s|$)([\s\S]*)$/;

function eslintDirective({ type, value }) {
  const [, kind, rest] = value.match(ESLINT_DIRECTIVE) ?? [];
  if (!kind) return null;
  const isLineScoped = kind.endsWith('-line');
  const names = rest
    .split(/\s-{2,}\s/)[0]
    .split(',')
    .map((name) => name.trim())
    .filter(Boolean);
  const isDirective = isLineScoped || type === 'Block';
  return { isDirective, isEnable: kind === 'enable', names };
}

function isAllowed(comment, isJavaScript) {
  const { type, value } = comment;
  if (type === 'Shebang') return true;

  const directive = eslintDirective(comment);
  if (directive) {
    const { isDirective, isEnable, names } = directive;
    return (
      isDirective &&
      (isEnable || names.length > 0) &&
      names.every((name) => RULE_NAME.test(name) && name !== RULE)
    );
  }

  if (type === 'Line') {
    return /^\s*@ts-expect-error(?=\s|:|$)/.test(value) || /^\/\s*<reference\s[^>]*\/>\s*$/.test(value);
  }
  return (
    /^\s*#__PURE__\s*$/.test(value) ||
    /^\s*@ts-expect-error(?=\s|:|$).*$/.test(value) ||
    (isJavaScript && /^\*\s*@type\s+\{[^\n]*\}\s*$/.test(value))
  );
}

const noComments = {
  meta: {
    type: 'suggestion',
    docs: { description: 'Prohíbe los comentarios que no son directivas de una herramienta' },
    schema: [],
    messages: {
      comment:
        'El código va sin comentarios. Si explica una decisión, escríbela en un ADR (docs/adr/); si justifica algo a medias, abre un issue; si no, bórralo.',
      directive:
        'Nombra la regla concreta en `eslint-disable`: sin nombre se apagan todas, y `pos/no-comments` no se desactiva.',
    },
  },
  create(context) {
    const { sourceCode, filename } = context;
    const isJavaScript = /\.[cm]?jsx?$/.test(filename);
    return {
      Program() {
        for (const comment of sourceCode.getAllComments()) {
          if (isAllowed(comment, isJavaScript)) continue;
          const messageId = eslintDirective(comment)?.isDirective ? 'directive' : 'comment';
          context.report({ loc: comment.loc, messageId });
        }
      },
    };
  },
};

export function commentPolicy({ parser } = {}) {
  return {
    name: 'pos/comentarios',
    files: CODE_EXTENSIONS.map((extension) => `**/*.${extension}`),
    ...(parser && {
      languageOptions: { parser, parserOptions: { ecmaFeatures: { jsx: true } } },
    }),
    plugins: { pos: { rules: { 'no-comments': noComments } } },
    rules: { [RULE]: 'error' },
  };
}
