import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand,emptyState,seedProducts,orderQuote,toCents,report,csv} from './domain.js';
function state(){const s=emptyState();s.products=seedProducts();return s;}
const command=(type,data)=>({id:crypto.randomUUID(),type,data});
const sale=(s,extra={})=>({items:[{productId:s.products[0].id,variantId:s.products[0].variants[0].id,qty:1}],customer:{name:'Cliente teste'},expectedTotal:s.products[0].price,...extra});

test('pedido manual pago confere o total de itens, desconto e frete antes de reservar', () => {
  const original = state();
  original.products[0].price = 5000;
  original.coupons = [{code:'DEZ', type:'fixed', value:1000, minimum:0, active:true}];
  const draft = sale(original, {paid:true, coupon:'DEZ', shipping:1500, expectedTotal:10500});
  draft.items[0].qty = 2;
  const quote = orderQuote(original, draft);
  assert.deepEqual([quote.subtotal, quote.discount, quote.shipping, quote.total], [10000, 1000, 1500, 10500]);

  for (const expectedTotal of [undefined, 10000, '10500']) {
    assert.throws(() => applyCommand(original, command('orders.create', {...draft, expectedTotal})), /[Tt]otal/);
  }
  assert.equal(original.orders.length, 0);
  assert.equal(original.products[0].variants[0].stock, 2);
  const next = applyCommand(original, command('orders.create', draft));
  assert.equal(next.orders[0].total, 10500);
  assert.equal(next.orders[0].payment, 'paid');
  assert.equal(next.products[0].variants[0].stock, 0);
  const pending = applyCommand(original, command('orders.create', {...draft, paid:false, expectedTotal:undefined}));
  assert.equal(pending.orders[0].payment, 'pending');
  assert.equal(pending.orders[0].total, 10500);
});

test('cupom vale até 23h59m59s em Manaus e expira à meia-noite local', () => {
  const original = state();
  original.coupons = [{code:'DIA3', type:'fixed', value:1000, active:true, minimum:0, expires:'2026-12-03'}];
  const input = sale(original, {coupon:'DIA3', paid:true, expectedTotal:7990});
  const end = new Date('2026-12-03T23:59:59.999-04:00');
  const nextDay = new Date('2026-12-04T00:00:00-04:00');
  assert.equal(orderQuote(original, input, new Date('2026-12-03T20:01:00-04:00')).discount, 1000);
  assert.equal(applyCommand(original, command('orders.create', input), {now:end}).orders[0].total, 7990);
  assert.throws(() => applyCommand(original, command('orders.create', input), {now:nextDay}), /cupom expirou/);
});
test('preço e custo são determinados pelo catálogo, sem aceitar valor enviado pelo comprador',()=>{const s=state();const q=orderQuote(s,sale(s,{price:1,total:1}));assert.equal(q.total,8990);assert.equal(toCents('89,90'),8990);assert.throws(()=>toCents('-5'));assert.throws(()=>toCents('12.999'));});
test('reserva estoque e fotografa os preços do pedido sem alterar o estado anterior',()=>{const s=state();const next=applyCommand(s,command('orders.create',sale(s)));assert.equal(next.products[0].variants[0].stock,1);assert.equal(s.products[0].variants[0].stock,2);assert.equal(next.orders[0].items[0].unitPrice,8990);assert.equal(next.orders[0].payment,'pending');assert.equal(next.movements[0].delta,-1);});
test('linhas repetidas são somadas antes de validar estoque, evitando venda excedente',()=>{const s=state();const input=sale(s);input.items=[...input.items,...input.items,...input.items];assert.throws(()=>orderQuote(s,input),/Estoque insuficiente/);assert.equal(s.products[0].variants[0].stock,2);});
test('cancelamento devolve o estoque exatamente uma vez',()=>{let s=state();s=applyCommand(s,command('orders.create',sale(s)));const id=s.orders[0].id;s=applyCommand(s,command('orders.update',{id,status:'canceled'}));assert.equal(s.products[0].variants[0].stock,2);assert.throws(()=>applyCommand(s,command('orders.update',{id,status:'preparing'})),/não é permitida/);});
test('repetir o mesmo identificador não duplica pedido ou baixa de estoque',()=>{const s=state();const cmd=command('orders.create',sale(s));const next=applyCommand(s,cmd);const repeated=applyCommand(next,cmd);assert.equal(repeated.orders.length,1);assert.equal(repeated.products[0].variants[0].stock,1);});
test('pedido sem pagamento não pode ser enviado e estorno é registro separado',()=>{let s=state();s=applyCommand(s,command('orders.create',sale(s)));const id=s.orders[0].id;s=applyCommand(s,command('orders.update',{id,status:'preparing'}));assert.throws(()=>applyCommand(s,command('orders.update',{id,status:'shipped'})),/Registre o pagamento/);s=applyCommand(s,command('orders.update',{id,markPaid:true}));assert.throws(()=>applyCommand(s,command('orders.update',{id,status:'canceled'})),/estorno/);s=applyCommand(s,command('orders.refund',{id,reason:'Teste',restock:true}));assert.equal(s.orders[0].payment,'refunded');assert.equal(s.products[0].variants[0].stock,2);assert.throws(()=>applyCommand(s,command('orders.refund',{id,reason:'Duplicado',restock:true})),/Somente pedidos pagos/);});
test('cupons têm valor mínimo, validade e limite; total nunca fica negativo',()=>{const s=state();s.coupons=[{id:'coupon',code:'GRIFF',type:'fixed',value:99999,minimum:0,expires:'',limit:1,active:true}];assert.equal(orderQuote(s,sale(s,{coupon:'griff'})).total,0);const next=applyCommand(s,command('orders.create',sale(s,{coupon:'GRIFF'})));assert.throws(()=>orderQuote(next,sale(next,{coupon:'GRIFF'})),/limite de uso/);s.coupons[0].minimum=999999;assert.throws(()=>orderQuote(s,sale(s,{coupon:'GRIFF'})),/valor mínimo/);});
test('não permite estoque negativo, SKU repetido ou remoção de variação com histórico',()=>{let s=state();const p=s.products[0];assert.throws(()=>applyCommand(s,command('inventory.adjust',{productId:p.id,variantId:p.variants[0].id,delta:-3,reason:'Teste'})),/negativo/);assert.throws(()=>applyCommand(s,command('products.save',{...s.products[1],id:undefined,sku:p.sku})),/SKU/);s=applyCommand(s,command('orders.create',sale(s)));assert.throws(()=>applyCommand(s,command('products.save',{...s.products[0],variants:s.products[0].variants.slice(1)})),/não pode ser removida/);});
test('imagens executáveis e URLs externas não são aceitas no catálogo',()=>{const s=state();assert.throws(()=>applyCommand(s,command('products.save',{...s.products[0],images:['javascript:alert(1)']})),/Imagem inválida/);assert.throws(()=>applyCommand(s,command('products.save',{...s.products[0],images:['https://attacker.example/image.svg']})),/Imagem inválida/);});
test('recebimento em novembro e estorno em dezembro preservam o histórico, com e sem reposição', () => {
  const november = new Date('2026-11-15T16:00:00Z');
  const december = new Date('2026-12-03T16:00:00Z');
  let original = state();
  original = applyCommand(original, command('orders.create', sale(original, { paid:true, expectedTotal:8990 })), { now:november });
  for (const restock of [true, false]) {
    const result = applyCommand(original, command('orders.refund', { id:original.orders[0].id, reason:'Devolução', restock }), { now:december });
    const first = report(result, 30, december, '2026-11');
    const second = report(result, 30, december, '2026-12');
    const whole = report(result, 60, december);
    assert.deepEqual([first.received, first.refunds, first.grossCost, first.profit], [8990, 0, 4046, 4944]);
    assert.deepEqual([second.received, second.refunds, second.revenue, second.reversedCost, second.losses], [0, 8990, -8990, 4046, restock ? 0 : 4046]);
    assert.equal(second.profit, restock ? -4944 : -8990);
    assert.equal(whole.profit, restock ? 0 : -4046);
    assert.equal(first.profit + second.profit, whole.profit);
    assert.equal(second.entries.length, restock ? 1 : 2);
    assert.equal(second.entries.filter(entry => entry.type==='loss').reduce((sum,e)=>sum+e.cash,0), 0);
    assert.equal(whole.average, 8990);
    assert.equal(result.products[0].variants[0].stock, restock ? 2 : 1);
  }
});

test('pagamento posterior, estorno no mesmo dia e frete usam a data comercial de Manaus', () => {
  const created = new Date('2026-11-30T20:00:00Z');
  const paid = new Date('2026-12-02T02:00:00Z');
  const refunded = new Date('2026-12-02T03:59:59Z');
  let s = state();
  s = applyCommand(s, command('orders.create', sale(s, { shipping:1000 })), { now:created });
  s = applyCommand(s, command('orders.update', { id:s.orders[0].id, markPaid:true }), { now:paid });
  s = applyCommand(s, command('orders.refund', { id:s.orders[0].id, reason:'Devolução', restock:false }), { now:refunded });
  const day = report(s, 1, refunded);
  assert.equal(report(s, 30, refunded, '2026-11').received, 0);
  assert.deepEqual([day.received, day.refunds, day.shipping, day.cost, day.losses, day.profit], [9990, 9990, 0, 0, 4046, -4046]);
  assert.equal(day.entries.length,3);
  assert.ok(day.entries.every(entry => entry.day==='2026-12-01'));
});

test('histórico antigo usa o evento datado e sinaliza lacunas sem inventar um dia de estorno', () => {
  const order = {number:'GRF-antigo',payment:'refunded',createdAt:'2026-11-01T15:00:00Z',paidAt:'2026-11-02T16:00:00Z',updatedAt:'2026-12-20T16:00:00Z',
    total:8990,shipping:0,cost:4046,events:[{at:'2026-12-03T16:00:00Z',text:'Estorno registrado manualmente: defeito. Estoque não reposto.'}]};
  const s = state();s.orders=[order];
  const month = () => report(s, 30, new Date('2026-12-31T16:00:00Z'), '2026-12');
  assert.equal(month().losses,4046);
  assert.equal(month().entries[0].day,'2026-12-03');
  order.events=[];
  assert.equal(month().refunds,0);
  assert.deepEqual(month().incomplete,[{number:'GRF-antigo',fields:'data do estorno'}]);
  order.refundedAt='2026-12-03T16:00:00Z';
  assert.equal(month().refunds,8990);
  assert.equal(month().losses,0);
  assert.deepEqual(month().incomplete,[{number:'GRF-antigo',fields:'destino das peças'}]);
  delete order.paidAt;
  const november = report(s, 30, new Date('2026-11-30T16:00:00Z'), '2026-11');
  assert.equal(november.received,0);
  assert.deepEqual(november.incomplete,[{number:'GRF-antigo',fields:'data do recebimento'}]);
});
test('exportação CSV neutraliza fórmulas e escapa aspas',()=>{const output=csv([['=HYPERLINK("url")','Cliente; teste']]);assert.ok(output.includes("'=HYPERLINK"));assert.ok(output.includes('"Cliente; teste"'));assert.equal(csv([[-89.9,'-5']]),'\ufeff"-89.9";"\'-5"');});
test('um formulário aberto não pode sobrescrever estoque reservado depois da abertura',()=>{let s=state();const original=structuredClone(s.products[0]);s=applyCommand(s,command('orders.create',sale(s)));assert.throws(()=>applyCommand(s,command('products.save',{...original,expectedUpdatedAt:original.updatedAt,expectedStock:original.variants.map(v=>({id:v.id,stock:v.stock}))})),/estoque mudou/);assert.equal(s.products[0].variants[0].stock,1);});
