import test from 'node:test';
import assert from 'node:assert/strict';
import { normalizeMeasurements, productHash, readProductRoute, productShareUrl } from './productGuide.js';
import { applyCommand, emptyState, seedProducts } from './domain.js';
import { publicCatalog } from './catalog.js';

test('o link público preserva a pasta do Pages, abre a ficha pelo ID e exclui parâmetros privados', () => {
  const id = 'Peça A/B #2';
  const base = 'https://loja.example/griff-casual-demo/';
  const url = productShareUrl(new URL(base + '?admin=1&code=private#/admin'), id);
  assert.equal(url, base + productHash(id));
  assert.deepEqual(readProductRoute(new URL(url).hash), { id, guide: false });
  assert.deepEqual(readProductRoute(productHash(id,true)), { id, guide: true });
  assert.equal(productShareUrl(new URL(base + '?code=private&demo=1'), id), base + '?demo=1' + productHash(id));
  assert.equal(readProductRoute('#colecao'), null);
  for (const hash of ['#/produto/','#/produto/%E0%A4%A','#/produto/item/extra']) {
    assert.deepEqual(readProductRoute(hash), {id:'',guide:false});
  }
});

test('medidas são opcionais, vinculadas ao tamanho da peça e validadas antes de salvar', () => {
  const sizes = ['P','M'];
  assert.deepEqual(normalizeMeasurements([],sizes), []);
  assert.deepEqual(normalizeMeasurements([{size:'M',label:' Tórax ',cm:'52,5'}],sizes), [{size:'M',label:'Tórax',cm:52.5}]);
  for (const invalid of [{size:'G',label:'Ombro',cm:40},{size:'P',label:'',cm:1},
    ...[0,-1,'12.345','texto',501].map(cm => ({size:'M',label:'Manga',cm}))]) {
    assert.throws(() => normalizeMeasurements([invalid],sizes));
  }
  assert.throws(() => normalizeMeasurements([{size:'M',label:'Manga',cm:20},{size:'M',label:'manga',cm:25}],sizes), /mesmo tamanho/);
});

test('cadastro antigo, edição e catálogo público preservam medidas e a sequência das fotos', () => {
  const original = { ...emptyState(), products: seedProducts() };
  const item = original.products[0];
  const save = (state, id, data) => applyCommand(state, { id, type:'products.save', data });
  assert.deepEqual(publicCatalog(original).products[0].measurements, []);
  const photos = ['images/tee-black.jpg','images/tee-green.jpg'];
  const measurements = [{size:'M',label:'Comprimento',cm:73}];
  const edited = save(original,'guide-edit-first',{...item,images:photos,measurements});
  const legacyEdit = save(edited,'guide-edit-legacy',{...item,images:photos});
  const projected = publicCatalog(legacyEdit).products[0];
  assert.deepEqual(projected.measurements,measurements);
  assert.deepEqual(projected.images,photos);
  assert.ok(!('cost' in projected));
  const cleared = save(legacyEdit,'guide-edit-clear',{...item,measurements:[]});
  assert.deepEqual(publicCatalog(cleared).products[0].measurements,[]);
});
