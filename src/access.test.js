import test from 'node:test';
import assert from 'node:assert/strict';
import { allowedTabs, canRun } from './access.js';
import { applyCommand, emptyState, seedProducts } from './domain.js';
import { posQuote } from './pos.js';
import { handleRequest } from '../supabase/functions/griff-admin/handler.js';

function fixture() {
  let initial = emptyState();
  initial.products = seedProducts();
  initial.products[1].status = 'draft';
  initial.products[2].status = 'archived';
  initial.customers = [{id:'c1',name:'Cliente local',email:'cliente@example.test',address:'Endereço particular'}];
  initial.expenses = [{id:'e1',description:'Aluguel',amount:12345}];
  initial.purchases = [{id:'compra',total:23892}];
  initial.activity = [{id:'a1',description:'Detalhe interno'}];
  initial.coupons = [{code:'GRIFF',active:true,type:'percent',value:10,minimum:0,expires:'',limit:1}];
  initial = applyCommand(initial,{id:'seed-command-one',type:'shifts.open',data:{shiftId:'seed-shift-one',openingCash:0}},{operatorId:'one',actor:'one@example.test'});
  const db = {
    current: {version:0,state:initial}, commits:0, operator:'one', role:'caixa',
    auth: {getUser: async () => ({data:{user:{id:db.operator,email:db.operator+'@example.test',email_confirmed_at:'2026-01-01'}}})},
    from(table) {
      return {select: () => ({eq: (column, value) => ({
        single: async () => {
          assert.equal(table,'griff_state'); assert.equal(column,'id'); assert.equal(value,1);
          return {data:{version:db.current.version,data:db.current.state}};
        },
        maybeSingle: async () => {
          assert.equal(table,'griff_staff_access'); assert.equal(column,'email'); assert.equal(value,db.operator+'@example.test');
          return {data:db.role ? {role:db.role} : null};
        },
      })})};
    },
    async rpc(name, args) {
      assert.equal(name,'griff_compare_and_swap');
      assert.equal(args.p_expected_version,db.current.version);
      db.commits += 1;
      db.current = {version:db.current.version+1,state:args.p_next_state};
      return {data:db.current};
    },
  };
  return db;
}

async function call(db, path, body, authenticated = true) {
  const headers = new Headers();
  if (authenticated) headers.set('authorization','Bearer fixture');
  const request = new Request('https://fixture.test/functions/v1/griff-admin/'+path, {
    method: body === undefined ? 'GET' : 'POST', headers, body: body === undefined ? undefined : JSON.stringify(body),
  });
  const response = await handleRequest(request,()=>db,'https://fixture.test');
  return {status:response.status,value:await response.json()};
}

function sale(db, reference = 'sale-ref-0001', coupon = '') {
  const product = db.current.state.products[0];
  const items = [{productId:product.id,variantId:product.variants[0].id,qty:1}];
  const total = posQuote(db.current.state,items,coupon).total;
  return {id:crypto.randomUUID(),type:'pos.checkout',expectedVersion:db.current.version,
    data:{shiftId:'seed-shift-one',reference,items,coupon,customerId:'c1',confirmReceived:true,method:'pix',shipping:0,expectedTotal:total}};
}

test('API identifica o operador pelo login e protege a conferência de caixa em leitura, escrita e conflitos', async () => {
  const db = fixture();
  const shiftId = 'seed-shift-one';
  const command = (type,data) => ({id:crypto.randomUUID(),type,data,expectedVersion:db.current.version});
  const oldClient = sale(db);
  delete oldClient.data.shiftId;
  assert.match((await call(db,'commands',oldClient)).value.error,/Abra seu caixa/);
  assert.equal(db.commits,0);
  const closure = command('shifts.close',{shiftId,expected:{cash:0,pix:0,card:0},counted:{cash:0,pix:0,card:0}});
  assert.equal((await call(db,'commands',sale(db))).status,200);
  assert.equal((await call(db,'commands',closure)).status,409);
  closure.expectedVersion=db.current.version;
  assert.equal((await call(db,'commands',closure)).status,400);
  db.operator='two';
  assert.deepEqual((await call(db,'state')).value.state.cashShifts,[]);
  assert.equal((await call(db,'commands',closure)).status,400);
  const second = await call(db,'commands',command('shifts.open',{shiftId:'second-shift',openingCash:1234,operatorId:'one',operator:'spoofed'}));
  assert.equal(second.status,200);
  assert.deepEqual(second.value.state.cashShifts.map(s=>[s.operatorId,s.operator]),[['two','two@example.test']]);
  db.role='estoque';
  assert.equal((await call(db,'state')).value.state.cashShifts,undefined);
  assert.equal((await call(db,'commands',command('shifts.open',{shiftId:'stock-shift',openingCash:0}))).status,403);
  db.role='gerencia';
  assert.equal((await call(db,'state')).value.state.cashShifts.length,2);
  db.role='caixa';db.operator='one';
  const own = (await call(db,'state')).value.state.cashShifts;
  assert.equal(own.length,1);
  assert.equal(own[0].sales.pix,8990);
  closure.data.expected.pix=8990;closure.expectedVersion=db.current.version;
  const result = await call(db,'commands',closure);
  assert.equal(result.status,200);
  assert.deepEqual(result.value.state.cashShifts[0].differences,{cash:0,pix:-8990,card:0});
  assert.equal((await call(db,'commands',sale(db,'another-sale'))).status,400);
  assert.equal(db.current.state.orders.length,1);
});

test('perfis limitam sessões, abas e comandos atuais, com bloqueio de papéis e operações desconhecidos', async () => {
  const db = fixture();
  assert.deepEqual(allowedTabs('caixa'), ['pdv']); assert.deepEqual(allowedTabs('estoque'), ['inventory']);
  assert.ok(allowedTabs('gerencia').includes('finance')); assert.deepEqual(allowedTabs('outro'), []);
  assert.equal(canRun('gerencia','future.operation'),false);
  assert.equal((await call(db,'state',undefined,false)).status,401);
  assert.equal((await call(db,'session')).value.user.role,'caixa');
  db.role = null; assert.equal((await call(db,'state')).status,403);
  db.role = 'sem-perfil'; assert.equal((await call(db,'state')).status,403);
});

test('caixa seleciona o cliente, calcula o cupom e recebe só o comprovante autorizado no POST, na leitura e na repetição', async () => {
  const db = fixture();
  const snapshot = (await call(db,'state')).value;
  assert.equal(snapshot.role,'caixa');
  const state = snapshot.state;
  assert.ok(state.products.every(p => p.status === 'active' && !('cost' in p)));
  assert.deepEqual(state.customers,[{id:'c1',name:'Cliente local'}]);
  for (const key of ['expenses','orders','movements','activity','purchases']) assert.deepEqual(state[key],[]);
  const command = sale(db,'sale-ref-0001','GRIFF');
  assert.equal(posQuote(state,command.data.items,'GRIFF').total,command.data.expectedTotal);
  const result = await call(db,'commands',command);
  assert.equal(result.status,200);
  const receipt = result.value.state.orders[0];
  assert.equal(result.value.role,'caixa');
  assert.equal(receipt.posReference,command.data.reference);
  assert.deepEqual(receipt.customer,{name:'Cliente local'});
  assert.ok(!('unitCost' in receipt.items[0]));assert.ok(!('cost' in receipt));assert.ok(!('events' in receipt));
  assert.ok(db.current.state.orders[0].items[0].unitCost > 0);
  assert.equal(db.current.state.orders[0].posOperatorId,'one');
  assert.equal(result.value.state.coupons.length,0);
  for (const retry of [command,{...command,id:crypto.randomUUID()}]) {
    const result = await call(db,'commands',retry);
    assert.equal(result.status,200);assert.equal(result.value.state.orders[0].id,receipt.id);
  }
  assert.equal(db.commits,1);
  db.operator = 'two';
  assert.deepEqual((await call(db,'state?posReference='+command.data.reference)).value.state.orders,[]);
  assert.equal((await call(db,'commands',command)).status,409); assert.equal(db.commits,1);
  db.operator = 'one';
  const second = await call(db,'commands',sale(db,'sale-ref-0002'));
  assert.equal(second.value.state.orders.length,1);
  assert.equal(second.value.state.orders[0].posReference,'sale-ref-0002');
  assert.equal((await call(db,'state?posReference=sale-ref-0001')).value.state.orders[0].id,receipt.id);
});

test('estoque consulta saldos e ajusta variantes com projeção idêntica em leitura, gravação e replay', async () => {
  const db = fixture();
  db.role = 'estoque';
  const {state,role} = (await call(db,'state')).value;
  assert.equal(role,'estoque');
  assert.ok(state.products.every(p => p.status !== 'archived' && !('cost' in p) && !('price' in p)));
  for (const key of ['customers','orders','expenses','purchases','coupons']) assert.deepEqual(state[key],[]);
  const product = state.products[0], variant = product.variants[0];
  const adjust = {id:crypto.randomUUID(),type:'inventory.adjust',expectedVersion:0,
    data:{productId:product.id,variantId:variant.id,delta:1,reason:'Contagem local'}};
  for (let i=0; i<2; i++) {
    const result = await call(db,'commands',adjust);
    assert.equal(result.status,200);assert.equal(result.value.role,'estoque');
    assert.equal(result.value.state.movements[0].after,variant.stock+1);
    assert.equal(result.value.state.movements[0].reason,'Contagem local');
    assert.ok(!('actor' in result.value.state.movements[0]));
    assert.deepEqual(result.value.state.customers,[]);
  }
  assert.equal(db.commits,1);
  db.role='caixa';
  assert.equal((await call(db,'commands',adjust)).status,403);
});

test('confirmações simultâneas com a mesma referência recuperam o comprovante do próprio caixa', async () => {
  const db = fixture();
  const write = db.rpc.bind(db);
  db.rpc = async (name, args) => {
    await write(name, args);
    return {error:{code:'40001'}};
  };
  const command = sale(db);
  const result = await call(db,'commands',command);
  assert.equal(result.status,200);
  assert.equal(result.value.role,'caixa');
  assert.equal(result.value.state.orders[0].posReference,command.data.reference);
  assert.deepEqual(result.value.state.expenses,[]);
  assert.equal(db.commits,1);
});

test('ações de gestão e envio de mídia conferem o papel antes de retornarem qualquer dado privado', async () => {
  const db = fixture();
  for (const role of ['caixa','estoque']) {
    db.role = role;
    for (const type of ['orders.refund','products.save','settings.save','media.add','expenses.save']) {
      const response = await call(db,'commands',{type,id:crypto.randomUUID(),data:{},expectedVersion:0});
      assert.equal(response.status,403); assert.equal(response.value.state,undefined);
    }
    assert.equal((await call(db,'media',{})).status,403);
  }
  db.role='caixa';
  const command=sale(db);command.data.saveCustomer=true;
  assert.equal((await call(db,'commands',command)).status,403);assert.equal(db.commits,0);
  db.role='gerencia';
  const manager = (await call(db,'state')).value;
  assert.equal(manager.role,'gerencia'); assert.deepEqual(manager.state,db.current.state);
  assert.equal(canRun('gerencia','orders.refund'),true);
  const result = await call(db,'commands',{type:'expenses.save',id:crypto.randomUUID(),expectedVersion:0,
    data:{description:'Transporte',category:'Entrega',amount:2500,date:'2026-12-02'}});
  assert.equal(result.status,200); assert.equal(result.value.role,'gerencia');
  assert.equal(result.value.state.expenses[0].amount,2500);
});
