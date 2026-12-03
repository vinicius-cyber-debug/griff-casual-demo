import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, emptyState, seedProducts } from './domain.js';
import { publicCatalog, storefrontCategories } from './catalog.js';

test('a categoria renomeada chega ao filtro do visitante junto com as peças ativas', () => {
  const initial = { ...emptyState(), products: seedProducts() };
  const next = applyCommand(initial, { id: 'rename-category', type: 'categories.save', data: { old: 'Camisetas', name: 'Básicas' } });
  const catalog = publicCatalog(next);
  assert.ok(catalog.products.some(product => product.category === 'Básicas'));
  assert.ok(catalog.categories.includes('Básicas'));
  assert.ok(!catalog.categories.includes('Camisetas'));
  assert.deepEqual(storefrontCategories(catalog.products, catalog.categories), catalog.categories);
  assert.ok(storefrontCategories(catalog.products).includes('Básicas'));
});

test('a vitrine mantém a ordem configurada, omite categorias sem peças ativas e dados privados', () => {
  const initial = { ...emptyState(), products: seedProducts() };
  const jacket = initial.products.find(p => p.category === 'Jaquetas');
  jacket.status = 'draft';
  initial.categories = ['Moletons', 'Camisetas', 'Jaquetas', 'Coleção futura'];
  const catalog = publicCatalog(initial);
  assert.deepEqual(catalog.categories.slice(0, 2), ['Moletons','Camisetas']);
  assert.ok(!catalog.categories.includes('Jaquetas') && !catalog.categories.includes('Coleção futura'));
  assert.ok(!('customers' in catalog) && !('cost' in catalog.products[0]));
});
