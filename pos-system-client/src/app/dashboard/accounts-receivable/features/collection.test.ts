import assert from 'node:assert/strict';
import { test } from 'node:test';
import {
  collectionOpenLabel,
  collectionOpenedText,
  collectionPanelOf,
  collectionTargetOf,
  editCustomerPath,
  noPhoneText,
} from './collection';

test('el botón dice Abrir WhatsApp, y Abrir de todos modos si hay una advertencia', () => {
  assert.equal(collectionOpenLabel([]), 'Abrir WhatsApp');
  assert.equal(collectionOpenLabel([{ kind: 'SUNDAY', title: 'Hoy es domingo.', detail: '' }]), 'Abrir de todos modos');
});

test('el aviso al abrir nombra al cliente', () => {
  assert.equal(collectionOpenedText('Marta'), 'Se abrió WhatsApp con el mensaje para Marta. Revísalo y envíalo desde allí.');
});

test('sin celular se pide agregarlo en la ficha', () => {
  assert.equal(noPhoneText, 'Para cobrarle por WhatsApp, agrégale un celular de 10 dígitos en su ficha.');
});

test('editar el cliente abre la lista de clientes buscando su nombre', () => {
  assert.equal(editCustomerPath({ firstName: 'Carmen', lastName: 'Ruiz' }), '/dashboard/customers?buscar=Carmen%20Ruiz');
});

test('solo un cliente con saldo pregunta por el mensaje; «Sin cliente» no', () => {
  assert.equal(collectionTargetOf({ id: 'c1' }, 250_000), 'c1');
  assert.equal(collectionTargetOf({ id: 'c1' }, 0), null);
  assert.equal(collectionTargetOf(null, 250_000), null);
});


test('con error de la consulta no hay mensaje listo, aunque haya datos de una consulta anterior', () => {
  const cached = { unavailable: null, url: 'https://wa.me/573001112233?text=Hola', message: 'Hola' };
  assert.equal(collectionPanelOf({ data: cached, isError: true }), 'error');
  assert.equal(collectionPanelOf({ data: undefined, isError: true }), 'error');
  assert.equal(collectionPanelOf({ data: cached, isError: false }), 'ready');
  assert.equal(collectionPanelOf({ data: undefined, isError: false }), 'loading');
  assert.equal(collectionPanelOf({ data: { unavailable: 'NO_PHONE', url: null, message: null }, isError: false }), 'unavailable');
});
