import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand, emptyState, seedProducts} from './domain.js';
import {activeShift, expectedAmounts} from './cashShifts.js';

const shiftId = 'turno-juliana';
const day = n => new Date(Date.UTC(2026,11,n,14));
const opening = {shiftId, openingCash:5000};
const run = (state,type,data,operatorId='juliana',date=1) => applyCommand(state,
  {id:crypto.randomUUID(),type,data},{operatorId,actor:operatorId,now:day(date)});
function legacyState() {
  const state = emptyState();
  state.products = seedProducts();
  state.products[0].variants[0].stock = 10;
  state.orders = [{id:'older',status:'delivered',channel:'presencial',posReference:'legacy-transaction'}];
  delete state.cashShifts;
  return state;
}
function payment(state,method) {
  const product = state.products[0];
  return {shiftId,reference:crypto.randomUUID(),method,items:[{productId:product.id,variantId:product.variants[0].id,qty:1}],
    customer:{name:'Cliente balcão'},shipping:0,expectedTotal:8990,receivedAmount:10000,confirmReceived:true};
}

test('turno confere fundo, dinheiro líquido de troco, Pix, cartão, suprimento, retirada e faltas por meio', () => {
  let state = run(legacyState(),'shifts.open',opening);
  assert.equal(state.cashShifts[0].openedAt,day(1).toISOString());
  for (const method of ['cash','pix','card']) {
    state = run(state,'pos.checkout',payment(state,method));
    assert.equal(state.orders[0].shiftId,shiftId);
    assert.equal(state.orders[0].posOperatorId,'juliana');
  }
  assert.equal(state.cashShifts[0].saleCount,3);
  assert.equal(state.products[0].variants[0].stock,7);
  const supply = {shiftId,direction:'in',amount:1500,reason:'Fundo de troco',reference:'suprimento-001'};
  state = run(state,'shifts.move',supply);
  assert.equal(run(state,'shifts.move',supply),state);
  const withdrawal = {...supply,reference:'retirada-001',direction:'out',amount:500,reason:'Depósito no cofre'};
  state = run(state,'shifts.move',withdrawal);
  const expected = {cash:14990,pix:8990,card:8990};
  const counted = {cash:14790,pix:8990,card:9500};
  assert.deepEqual(expectedAmounts(state.cashShifts[0]),expected);
  assert.throws(()=>run(state,'shifts.close',{shiftId,expected:{...expected,cash:0},counted}),/mudou/);
  assert.throws(()=>run(state,'shifts.close',{shiftId,expected,counted:{cash:14790,pix:8990}}),/valor/);
  const close = {shiftId,expected,counted};
  state = run(state,'shifts.close',close,'juliana',2);
  const closing = structuredClone(state.cashShifts[0]);
  assert.equal(closing.closedAt,day(2).toISOString());
  assert.deepEqual(closing.differences,{cash:-200,pix:0,card:510});
  assert.equal(activeShift(state.cashShifts,'juliana'),undefined);
  assert.equal(run(state,'shifts.move',withdrawal),state);
  assert.equal(run(state,'shifts.close',close),state);
  assert.equal(run(state,'shifts.open',opening),state);
  assert.throws(()=>run(state,'shifts.close',{...close,counted:{...counted,cash:0}}),/fechado/);
  const duplicate = {...payment(state,'card'),reference:state.orders[0].posReference};
  assert.equal(run(state,'pos.checkout',duplicate),state);
  assert.throws(()=>run(state,'pos.checkout',payment(state,'card')),/caixa/);
  state = run(state,'orders.refund',{id:state.orders[0].id,reason:'Devolução',restock:true},'gerente',3);
  assert.deepEqual(state.cashShifts[0],closing);
  state = run(state,'shifts.open',{shiftId:'turno-seguinte',openingCash:100});
  assert.deepEqual(expectedAmounts(state.cashShifts[0]),{cash:100,pix:0,card:0});
  assert.equal(state.orders.at(-1).shiftId,undefined);
});

test('turno só aceita a conta autenticada, valores e referências coerentes, e rejeita venda sem vínculo', () => {
  const initial = legacyState();
  assert.throws(()=>run(initial,'shifts.open',{...opening,operatorId:'juliana'},null),/conta/);
  assert.throws(()=>run(initial,'shifts.open',{...opening,openingCash:-1}),/válido/);
  assert.throws(()=>run(initial,'pos.checkout',payment(initial,'pix')),/Abra seu caixa/);
  let state = run(initial,'shifts.open',opening);
  const otherId = 'turno-alberto';
  assert.throws(()=>run(state,'shifts.open',{...opening,shiftId:otherId}),/outro/);
  assert.throws(()=>run(state,'shifts.open',opening,'alberto'),/registrado/);
  state = run(state,'shifts.open',{shiftId:otherId,openingCash:800},'alberto');
  const foreignSale = payment(state,'pix');
  assert.throws(()=>run(state,'pos.checkout',foreignSale,'alberto'),/caixa/);
  delete foreignSale.shiftId;
  assert.throws(()=>run(state,'pos.checkout',foreignSale),/atualize/);
  const move = {shiftId,direction:'out',amount:300,reference:'cash-move-123',reason:'Sangria'};
  assert.throws(()=>run(state,'shifts.move',move,'alberto'),/próprio/);
  assert.throws(()=>run(state,'shifts.move',{...move,amount:5001}),/excede/);
  assert.throws(()=>run(state,'shifts.move',{...move,reason:''}),/motivo/);
  state = run(state,'shifts.move',move);
  assert.throws(()=>run(state,'shifts.move',{...move,amount:301}),/referência/);
  assert.equal(state.orders.length,1);
  assert.equal(state.products[0].variants[0].stock,10);
  assert.equal(expectedAmounts(activeShift(state.cashShifts,'alberto')).cash,800);
});
