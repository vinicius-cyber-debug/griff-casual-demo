import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand, emptyState, report, seedProducts} from './domain.js';
import {projectSnapshot} from './access.js';
import {listedStock, matchesOrder, stockBalances} from './operations.js';

const run = (s,type,data,day=1) => applyCommand(s,{id:crypto.randomUUID(),type,data},
  {actor:'Operador de despacho',now:new Date(Date.UTC(2026,11,day,12))});
const sums = rows => rows.reduce((n,r)=>({physical:n.physical+r.physical,reserved:n.reserved+r.reserved,
  available:n.available+r.available}),{physical:0,reserved:0,available:0});

function example() {
  const s = emptyState();
  s.products = seedProducts().slice(0,3);
  s.products.forEach((p,i)=>{ p.variants=[{...p.variants[0],stock:[5,7,11][i]}]; });
  s.settings.lowStock=3;
  return s;
}
function order(s,pIndex,qty,paid=false) {
  const p=s.products[pIndex];
  return run(s,'orders.create',{customer:{name:'Cliente particular',email:'privado@example.test'},
    items:[{productId:p.id,variantId:p.variants[0].id,qty}],paid,expectedTotal:p.price*qty,method:'pix'});
}

test('estoque físico inclui reservas e peças arquivadas, disponível e alerta incluem somente ativos', () => {
  let s=order(example(),0,2,true);
  s=order(s,1,3);
  s=run(s,'products.archive',{id:s.products[1].id});
  s.products[2].status='draft';
  const snapshot={state:s,version:4};
  for (const role of ['gerencia','estoque']) {
    const view=projectSnapshot(snapshot,{id:'staff',role}).state;
    const metrics=report(view);
    assert.equal(metrics.totalStock,3);assert.equal(metrics.physicalStock,23);
    assert.equal(metrics.low.length,1);
    const physical=listedStock(metrics,'physical',()=>true);
    assert.deepEqual(sums(physical),{physical:23,reserved:5,available:3});
    assert.deepEqual(sums(listedStock(metrics,'low',()=>true)),{physical:5,reserved:2,available:3});
    assert.deepEqual(sums(listedStock(metrics,'all',()=>true)),{physical:5,reserved:2,available:3});
    assert.deepEqual(sums(listedStock(metrics,'physical',v=>v.includes(s.products[1].variants[0].sku))),
      {physical:7,reserved:3,available:0});
    assert.deepEqual(sums(listedStock(metrics,'low',()=>false)),{physical:0,reserved:0,available:0});
    if (role==='estoque') {
      assert.deepEqual(view.orders,[]);assert.deepEqual(view.customers,[]);
      assert.ok(!JSON.stringify(view).includes('privado@example.test'));
      assert.ok(!JSON.stringify(view).includes('Cliente particular'));
      assert.ok(!JSON.stringify(view).includes('unitPrice'));
      assert.ok(!JSON.stringify(view).includes('"cost"'));
    }
  }
  const cash=projectSnapshot(snapshot,{id:'staff',role:'caixa'}).state;
  assert.equal(cash.reservedUnits,undefined);assert.equal(cash.archivedInventory,undefined);
});

test('filas acompanham pagamento, separação e despacho com saldo físico e registro de rastreio consistentes', () => {
  let s=order(example(),0,2);
  const id=s.orders[0].id;
  const count=filter=>s.orders.filter(o=>matchesOrder(o,filter)).length;
  assert.equal(count('awaiting-payment'),1);assert.equal(count('to-pack'),0);
  s=run(s,'orders.update',{id,markPaid:true});
  assert.equal(count('awaiting-payment'),0);assert.equal(count('to-pack'),1);
  s=run(s,'orders.update',{id,status:'preparing'});
  assert.equal(count('to-pack'),0);assert.equal(count('preparing'),1);
  const before=stockBalances(s);assert.equal(before.physicalStock,23);assert.equal(before.totalStock,21);
  s=run(s,'orders.update',{id,status:'shipped',tracking:'GRF-TEST-123'},2);
  assert.equal(count('preparing'),0);assert.equal(count('shipped'),1);
  assert.equal(s.orders[0].shippedAt,'2026-12-02T12:00:00.000Z');
  assert.equal(s.orders[0].shippedBy,'Operador de despacho');assert.equal(s.orders[0].tracking,'GRF-TEST-123');
  const after=stockBalances(s);assert.equal(after.physicalStock,21);assert.equal(after.totalStock,21);
  s=run(s,'orders.update',{id,notes:'Entregue ao transportador'},3);
  assert.equal(s.orders[0].shippedAt,'2026-12-02T12:00:00.000Z');
  s=run(s,'orders.update',{id,status:'delivered'},4);
  assert.equal(count('shipped'),0);assert.equal(count('delivered'),1);assert.equal(count('paid'),1);
  s=order(s,1,2);const waiting=s.orders[0].id;
  s=run(s,'orders.update',{id:waiting,status:'preparing'});
  assert.equal(count('pending'),0);assert.equal(count('awaiting-payment'),1);
  assert.throws(()=>run(s,'orders.update',{id:waiting,status:'shipped'}),/pagamento/);
  s=run(s,'orders.update',{id:waiting,status:'canceled'});
  assert.equal(count('awaiting-payment'),0);assert.equal(count('canceled'),1);
  assert.equal(stockBalances(s).physicalStock,21);
});
