export const RULE = 'pos-app/reread-throws';

const NAME = /^reread/;
const ALWAYS_SWALLOWS = new Set([
  'allSettled',
  'catch',
  'ensureInfiniteQueryData',
  'ensureQueryData',
  'invalidateQueries',
  'prefetchInfiniteQuery',
  'prefetchQuery',
  'resetQueries',
]);
const OPTIONS_POSITION = { refetch: 0, refetchQueries: 1 };

const nameOf = (node) => (node?.type === 'MemberExpression' ? node.property.name : node?.name);
const isFunction = (node) => /Function/.test(node?.type ?? '') && Boolean(node.body);

const throwsOnError = (options) =>
  options?.type === 'ObjectExpression' &&
  options.properties.some((property) => nameOf(property.key) === 'throwOnError' && property.value.value === true);

function swallows(call) {
  const name = nameOf(call.callee);
  if (ALWAYS_SWALLOWS.has(name)) return true;
  if (name === 'then') return call.arguments.length > 1;
  return name in OPTIONS_POSITION && !throwsOnError(call.arguments[OPTIONS_POSITION[name]]);
}

function calls(node, keys) {
  switch (node?.type) {
    case 'CallExpression': {
      const { callee, arguments: args } = node;
      const name = nameOf(callee);
      if (swallows(node)) return [node];
      if (name === 'then' || name === 'finally') return calls(callee.object, keys);
      if (name === 'all') return args.flatMap((arg) => calls(arg, keys));
      if (name === 'map' && isFunction(args[0])) return outcomes(args[0], keys);
      return [node];
    }
    case 'ArrayExpression':
      return node.elements.flatMap((element) => calls(element, keys));
    case 'ConditionalExpression':
      return [...calls(node.consequent, keys), ...calls(node.alternate, keys)];
    case 'LogicalExpression':
      return [...calls(node.left, keys), ...calls(node.right, keys)];
    case 'ChainExpression':
    case 'TSAsExpression':
    case 'TSNonNullExpression':
      return calls(node.expression, keys);
    case 'AwaitExpression':
      return calls(node.argument, keys);
    default:
      return [];
  }
}

function* ownNodes(node, keys) {
  yield node;
  for (const key of keys[node.type] ?? []) {
    for (const child of [node[key]].flat()) {
      if (child && !isFunction(child)) yield* ownNodes(child, keys);
    }
  }
}

function outcomes({ body }, keys) {
  if (body.type !== 'BlockStatement') return calls(body, keys);
  return [...ownNodes(body, keys)].flatMap((node) => {
    if (node.type === 'ReturnStatement' || node.type === 'AwaitExpression') return calls(node.argument, keys);
    return [];
  });
}

function readsAgain(node) {
  let current = node;
  while (current?.type === 'CallExpression') {
    if (nameOf(current.callee) === 'reread') return true;
    current = current.callee.type === 'MemberExpression' ? current.callee.object : null;
  }
  return false;
}

const rethrows = (handler, keys) => [...ownNodes(handler.body, keys)].some((node) => node.type === 'ThrowStatement');

const rule = {
  meta: {
    type: 'problem',
    docs: { description: 'Una relectura que descarta un intento tiene que fallar cuando la lectura falla' },
    schema: [],
    messages: {
      swallowed:
        'Esta relectura se traga el error: sin red, Descartar desbloquea el formulario sin haber leído. Usa `reread()` de `app-session` o `refetchQueries` con `{ throwOnError: true }` (ADR 0051).',
      nothing:
        'Esta relectura no espera ni devuelve ninguna lectura. Devuelve `reread()` de `app-session` o `refetchQueries` con `{ throwOnError: true }` (ADR 0051).',
      name: 'A `reread` solo se pasa una función cuyo nombre empiece por `reread`, para que esta regla la revise, o `reread()` de `app-session` escrito ahí (ADR 0051).',
    },
  },
  create(context) {
    const keys = context.sourceCode.visitorKeys;
    const checked = new Set();
    const reported = new Set();
    const report = (descriptor) => {
      if (reported.has(descriptor.node)) return;
      reported.add(descriptor.node);
      context.report(descriptor);
    };

    function check(node) {
      if (checked.has(node)) return;
      checked.add(node);
      const found = outcomes(node, keys);
      if (found.length === 0) report({ node, messageId: 'nothing' });
      for (const call of found.filter(swallows)) report({ node: call, messageId: 'swallowed' });
      if (node.body.type !== 'BlockStatement') return;
      for (const inner of ownNodes(node.body, keys)) {
        if (inner.type === 'TryStatement' && inner.handler && !rethrows(inner.handler, keys)) {
          report({ node: inner.handler, messageId: 'swallowed' });
        }
      }
    }

    function checkPassed(node) {
      if (!node) return;
      if (isFunction(node)) return check(node);
      if (node.type === 'ConditionalExpression') return [node.consequent, node.alternate].forEach(checkPassed);
      if (node.type === 'Identifier' || node.type === 'MemberExpression') {
        if (!NAME.test(nameOf(node) ?? '')) context.report({ node, messageId: 'name' });
      }
    }

    return {
      'CallExpression[callee.property.name="catch"]': (call) => {
        if (readsAgain(call.callee.object)) report({ node: call, messageId: 'swallowed' });
      },
      TryStatement: (node) => {
        if (!node.handler || rethrows(node.handler, keys)) return;
        const awaitsReread = [...ownNodes(node.block, keys)].some(
          (inner) => inner.type === 'AwaitExpression' && calls(inner.argument, keys).some(readsAgain),
        );
        if (awaitsReread) report({ node: node.handler, messageId: 'swallowed' });
      },
      'FunctionDeclaration[id.name=/^reread/]': check,
      'VariableDeclarator[id.name=/^reread/]': ({ init }) => isFunction(init) && check(init),
      'Property[key.name="reread"]': ({ value, parent }) => parent.type === 'ObjectExpression' && checkPassed(value),
      'JSXAttribute[name.name="reread"]': ({ value }) => checkPassed(value?.expression),
    };
  },
};

export function rereadPolicy() {
  return {
    name: 'pos/relecturas',
    files: ['**/*.{js,jsx,ts,tsx,mts,cts}'],
    plugins: { 'pos-app': { rules: { 'reread-throws': rule } } },
    rules: { [RULE]: 'error' },
  };
}
