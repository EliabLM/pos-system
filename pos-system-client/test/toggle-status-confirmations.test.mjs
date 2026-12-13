import assert from 'node:assert/strict';
import { test } from 'node:test';
import { loadWithMocks } from './load-with-mocks.mjs';

const SERVER_MESSAGE = 'Mensaje del servidor';

const createElement = (type, props, ...children) => ({ type, props: { ...props, children } });
Object.assign(globalThis, { React: { createElement, Fragment: 'Fragment' } });

const mocks = (hooks) => ({
  sonner: `export const toast = { success: () => {}, error: () => {} };`,
  sweetalert2: `
    export default {
      fire: (options) => {
        globalThis.confirmation.options = options;
        return new Promise(() => {});
      },
      showValidationMessage: (message) => globalThis.confirmation.messages.push(message),
      isLoading: () => false,
    };
  `,
  '@tabler/icons-react': ['Ban', 'DotsVertical', 'Edit', 'Eye', 'Lock', 'LockOpen', 'ToggleLeft', 'ToggleRight', 'Trash']
    .map((name) => `export const Icon${name} = () => null;`)
    .join('\n'),
  '@/components/ui/dropdown-menu': ['', 'Content', 'Item', 'Label', 'Separator', 'Trigger']
    .map((part) => `export const DropdownMenu${part} = 'DropdownMenu${part}';`)
    .join('\n'),
  '@/components/ui/button': `export const Button = 'Button';`,
  '@/store': `export const useStore = (select) => select({ user: { id: 'me', role: 'OWNER' } });`,
  ...hooks,
});

const writeHooks = (softDelete, toggle) => `
  export const ${softDelete} = () => ({ mutateAsync: async () => {} });
  export const ${toggle} = () => ({ mutateAsync: (input) => globalThis.confirmation.write(input) });
`;

const screens = [
  {
    name: 'clientes',
    entry: 'src/app/dashboard/customers/features/customer-actions.tsx',
    component: 'CustomerActions',
    hooks: { '@/hooks/useCustomers': writeHooks('useSoftDeleteCustomer', 'useToggleCustomerActiveStatus') },
  },
  {
    name: 'proveedores',
    entry: 'src/app/dashboard/suppliers/features/supplier-actions.tsx',
    component: 'SupplierActions',
    hooks: { '@/hooks/useSuppliers': writeHooks('useSoftDeleteSupplier', 'useToggleSupplierActiveStatus') },
  },
  {
    name: 'usuarios',
    entry: 'src/app/dashboard/users/features/action-component.tsx',
    component: 'UserActionComponent',
    hooks: { '@/hooks/useUsers': writeHooks('useSoftDeleteUser', 'useToggleUserStatus') },
  },
];

const textOf = (node) =>
  [node].flat(Infinity).map((child) => (typeof child === 'string' ? child : child?.props ? textOf(child.props.children) : '')).join('');

function findToggle(node) {
  for (const child of [node].flat(Infinity)) {
    if (!child?.props) continue;
    if (child.type === 'DropdownMenuItem' && /^(Desactivar|Activar)$/.test(textOf(child.props.children))) return child;
    const found = findToggle(child.props.children);
    if (found) return found;
  }
  return null;
}

async function openConfirmation(screen, write) {
  globalThis.confirmation = { messages: [], options: null, write };
  const loaded = await loadWithMocks(screen.entry, mocks(screen.hooks));
  const tree = loaded[screen.component]({ item: { id: 'x', isActive: true, role: 'ADMIN' } });
  findToggle(tree).props.onClick();
  return globalThis.confirmation;
}

for (const screen of screens) {
  test(`si desactivar en ${screen.name} falla, el diálogo muestra el mensaje del servidor y sigue abierto`, async () => {
    const confirmation = await openConfirmation(screen, async () => {
      throw new Error(SERVER_MESSAGE);
    });

    assert.equal(await confirmation.options.preConfirm(), false);
    assert.deepEqual(confirmation.messages, [SERVER_MESSAGE]);
  });

  test(`si desactivar en ${screen.name} funciona, la confirmación se cierra sin mensaje`, async () => {
    const confirmation = await openConfirmation(screen, async () => {});

    assert.notEqual(await confirmation.options.preConfirm(), false);
    assert.deepEqual(confirmation.messages, []);
  });
}
