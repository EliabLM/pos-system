import assert from 'node:assert/strict';
import { test } from 'node:test';
import { setImmediate } from 'node:timers/promises';
import { loadWithMocks } from './load-with-mocks.mjs';

const SERVER_MESSAGE = 'Mensaje del servidor';
const SUPPLIER = { id: 'x', name: 'Distribuidora', isActive: true };

const createElement = (type, props, ...children) => ({ type, props: { ...props, children } });
Object.assign(globalThis, { React: { createElement, Fragment: 'Fragment' } });

const exportsOf = (names) => names.map((name) => `export const ${name} = '${name}';`).join('\n');
const parts = (prefix, names) => exportsOf(names.map((name) => `${prefix}${name}`));

const mocks = {
  react: `
    export default globalThis.React;
    export const useState = (initial) => [initial, () => {}];
    export const useEffect = () => {};
  `,
  'react-hook-form': `
    export const useForm = () => ({
      handleSubmit: (submit) => submit,
      register: () => ({}),
      reset: () => {},
      formState: { errors: {} },
    });
  `,
  '@hookform/resolvers/yup': `export const yupResolver = () => () => {};`,
  '@tanstack/react-query': `
    export const useQuery = () => ({});
    export const useQueryClient = () => ({ invalidateQueries: () => {} });
    export const useMutation = (options) => {
      const mutateAsync = async (input) => {
        try {
          const data = await options.mutationFn(input);
          options.onSuccess?.(data, input);
          return data;
        } catch (error) {
          options.onError?.(error, input);
          throw error;
        }
      };
      return {
        mutateAsync,
        mutate: (input, callbacks) => {
          mutateAsync(input).then(callbacks?.onSuccess, callbacks?.onError);
        },
      };
    };
  `,
  '@/actions/supplier': `
    const write = (status) => async () => globalThis.screen.failure
      ? { status: 500, message: globalThis.screen.failure, data: null }
      : { status, message: 'ok', data: { id: 'x', isActive: false } };
    export const createSupplier = write(201);
    export const updateSupplier = write(200);
    export const softDeleteSupplier = write(200);
    export const toggleSupplierActiveStatus = write(200);
    export const getSuppliers = write(200);
    export const getSupplierPurchaseHistory = write(200);
    export const getSupplierStatistics = write(200);
  `,
  sonner: `
    export const toast = {
      success: (message) => globalThis.screen.notices.push(['success', message]),
      error: (message) => globalThis.screen.notices.push(['error', message]),
    };
  `,
  sweetalert2: `
    export default {
      fire: (options) => new Promise((close) => { globalThis.screen.dialog = { options, close }; }),
      showValidationMessage: (message) => globalThis.screen.dialogMessages.push(message),
      isLoading: () => false,
    };
  `,
  '@tabler/icons-react': ['DotsVertical', 'Edit', 'Trash', 'Eye', 'ToggleLeft', 'ToggleRight']
    .map((name) => `export const Icon${name} = () => null;`)
    .join('\n'),
  '@/store': `export const useStore = (select) => select({ user: { id: 'me', organizationId: 'org' } });`,
  '@/components/ui/button': parts('Button', ['']),
  '@/components/ui/input': parts('Input', ['']),
  '@/components/ui/label': parts('Label', ['']),
  '@/components/ui/textarea': parts('Textarea', ['']),
  '@/components/ui/switch': parts('Switch', ['']),
  '@/components/ui/dropdown-menu': parts('DropdownMenu', ['', 'Content', 'Item', 'Label', 'Separator', 'Trigger']),
  '@/components/ui/sheet': parts('Sheet', ['Content', 'Header', 'Title', 'Description', 'Footer', 'Close']),
  '@/components/ui/form': parts('Form', ['', 'Field', 'Item', 'Label', 'Control', 'Message']),
  '@/components/ui/dialog': parts('Dialog', ['', 'Content', 'Description', 'Footer', 'Header', 'Title']),
};

const textOf = (node) =>
  [node].flat(Infinity).map((child) => (typeof child === 'string' ? child : child?.props ? textOf(child.props.children) : '')).join('');

function find(node, matches) {
  for (const child of [node].flat(Infinity)) {
    if (!child?.props) continue;
    if (matches(child)) return child;
    const found = find(child.props.children, matches);
    if (found) return found;
  }
  return null;
}

async function render(entry, props, failure) {
  globalThis.screen = { failure, notices: [], dialog: null, dialogMessages: [] };
  const loaded = await loadWithMocks(entry, mocks);
  return (loaded.SupplierActions ?? loaded.default)(props);
}

const noop = () => {};

async function submit(entry, props, failure) {
  const tree = await render(entry, props, failure);
  const data = { name: 'Distribuidora', isActive: true };
  await find(tree, (node) => node.type === 'form').props.onSubmit(data);
  await setImmediate();
  return globalThis.screen;
}

const form = (itemSelected) => (failure) =>
  submit(
    'src/app/dashboard/suppliers/features/supplier-form.tsx',
    { itemSelected, setItemSelected: noop, setSheetOpen: noop },
    failure
  );

const purchaseDialog = (failure) =>
  submit(
    'src/app/dashboard/purchases/new/features/create-supplier-dialog.tsx',
    { open: true, onOpenChange: noop, onSupplierCreated: noop },
    failure
  );

const confirm = (label, item) => async (failure) => {
  const tree = await render('src/app/dashboard/suppliers/features/supplier-actions.tsx', { item }, failure);
  find(tree, (node) => node.type === 'DropdownMenuItem' && textOf(node.props.children) === label).props.onClick();
  const { dialog } = globalThis.screen;
  const value = await dialog.options.preConfirm();
  if (value !== false) dialog.close({ isConfirmed: true, value });
  await setImmediate();
  return globalThis.screen;
};

const toasting = [
  { name: 'crear', run: form(null), success: 'Proveedor creado exitosamente' },
  { name: 'editar', run: form(SUPPLIER), success: 'Proveedor actualizado exitosamente' },
  { name: 'crear desde una compra', run: purchaseDialog, success: 'Proveedor creado correctamente' },
];

const confirming = [
  { name: 'activar', run: confirm('Activar', { ...SUPPLIER, isActive: false }), success: 'Proveedor activado exitosamente' },
  { name: 'desactivar', run: confirm('Desactivar', SUPPLIER), success: 'Proveedor desactivado exitosamente' },
  { name: 'eliminar', run: confirm('Eliminar', SUPPLIER), success: 'Proveedor eliminado exitosamente' },
];

for (const { name, run, success } of [...toasting, ...confirming]) {
  test(`${name} un proveedor muestra un solo aviso cuando sale bien`, async () => {
    const screen = await run(null);

    assert.deepEqual(screen.notices, [['success', success]]);
  });
}

for (const { name, run } of toasting) {
  test(`si ${name} un proveedor falla, sale un solo aviso con el mensaje del servidor`, async () => {
    const screen = await run(SERVER_MESSAGE);

    assert.deepEqual(screen.notices, [['error', SERVER_MESSAGE]]);
  });
}

for (const { name, run } of confirming) {
  test(`si ${name} un proveedor falla, el error sale solo dentro del diálogo`, async () => {
    const screen = await run(SERVER_MESSAGE);

    assert.deepEqual(screen.dialogMessages, [SERVER_MESSAGE]);
    assert.deepEqual(screen.notices, []);
  });
}
