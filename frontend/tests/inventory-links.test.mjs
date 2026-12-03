import { test } from 'node:test';
import assert from 'node:assert/strict';
import { inventoryLabelUrl, inventoryReturnPath } from '../lib/inventory-links.ts';

test('após login preserva somente destinos internos de detalhe do estoque', () => {
  assert.equal(inventoryReturnPath('/inventory/cma123-item_9'), '/inventory/cma123-item_9');

  for (const target of [
    null, '', '/inventory', '/inventory/', '/inventory/item/edit', '/inventory/item?retorno=/login',
    '/inventory/item\n', '/inventory/%2e%2e', '/inventory/%2f%2fevil.example',
    '/inventory/\\evil.example', '//evil.example/inventory/item',
    'https://evil.example/inventory/item', 'javascript:alert(1)', '/admin/users',
  ]) {
    assert.equal(inventoryReturnPath(target), null, String(target));
  }
});

test('a etiqueta usa a origem configurada e o identificador estável do equipamento', () => {
  assert.equal(
    inventoryLabelUrl('item-42', 'https://labcontrol.example'),
    'https://labcontrol.example/inventory/item-42',
  );
  assert.equal(inventoryLabelUrl('item-42', 'http://localhost:3000/'), 'http://localhost:3000/inventory/item-42');

  for (const invalidBase of [
    'javascript:alert(1)', 'https://user@labcontrol.example', 'https://labcontrol.example/api',
    'https://labcontrol.example/#label', 'https://labcontrol.example/?preview=true',
  ]) {
    assert.equal(inventoryLabelUrl('item-42', invalidBase), null, invalidBase);
  }
  assert.equal(inventoryLabelUrl('../login', 'https://labcontrol.example'), null);
});
