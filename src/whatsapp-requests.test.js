import test from 'node:test';
import assert from 'node:assert/strict';
import { applyCommand, emptyState, orderQuote, seedProducts } from './domain.js';
import { acceptWhatsAppRequest, openWhatsAppRequests } from './whatsapp-requests.js';
import { publicCatalog } from './catalog.js';
import { checkoutAttempt } from './checkout.js';
import { projectSnapshot } from './access.js';
import { handleRequest } from '../supabase/functions/griff-admin/handler.js';

const date = new Date('2026-12-01T15:00:00Z');
function example() {
  const state = emptyState();
  state.products = seedProducts();
  const p = state.products[0], v = p.variants[0];
  const input = {key:crypto.randomUUID(),items:[{productId:p.id,variantId:v.id,qty:1,unitPrice:p.price}],customerName:'Cliente de teste',delivery:'delivery',notes:'Confirmar horário'};
  return {state,input,p,v};
}
function enqueue(state,input,origin='sender',now=date) {
  return acceptWhatsAppRequest(state,input,origin,orderQuote,now);
}
function convert(state, input, reference, shipping=800, expectedTotal=input.items[0].unitPrice+shipping, now=date) {
  return applyCommand(state,{id:crypto.randomUUID(),type:'orders.create',data:{
    items:input.items,customer:{name:input.customerName},shipping,expectedTotal,whatsappReference:reference,notes:input.notes
  }},{now});
}
test('solicitar preserva estoque e financeiro, autentica preços e retém apenas os campos do atendimento',()=>{
  const {state,input,v} = example();
  const result = enqueue(state,input), ticket = result.state.whatsappRequests[0];
  assert.match(result.reference,/^WA-[A-F0-9]{12}$/);
  assert.equal(ticket.subtotal,input.items[0].unitPrice); assert.equal(ticket.items[0].color,v.color);
  assert.equal(ticket.items[0].size,v.size); assert.equal(ticket.items[0].unitCost,undefined);
  assert.equal(result.state.products[0].variants[0].stock,v.stock); assert.equal(result.state.orders.length,0);
  assert.equal(enqueue(result.state,input).state,result.state);
  assert.throws(()=>enqueue(result.state,{...input,notes:'Outro atendimento'}),{status:409});
  assert.throws(()=>enqueue(state,{...input,items:[{...input.items[0],unitPrice:1}]}),{status:409});
  assert.throws(()=>enqueue(state,{...input,items:[input.items[0],input.items[0]]}));
  assert.throws(()=>enqueue(state,{...input,items:[{...input.items[0],qty:3}]}),/Estoque insuficiente/);
  const privateState = structuredClone(state); privateState.products[0].status='draft'; privateState.products[0].name='Interno';
  assert.throws(()=>enqueue(privateState,input), e=>e.status===409 && !e.message.includes('Interno'));
  const snap = {state:result.state,version:1};
  for (const role of ['estoque','caixa']) assert.ok(!JSON.stringify(projectSnapshot(snap,{id:'staff',role})).includes(result.reference));
  assert.ok(!JSON.stringify(publicCatalog(result.state)).includes(result.reference));
  assert.equal(projectSnapshot(snap,{id:'staff',role:'gerencia'}).state.whatsappRequests.length,1);
});
test('checagem repetida conserva o protocolo e nova intenção explícita com a mesma sacola recebe outra referência',()=>{
  const {state,input}=example(), now=date.getTime();
  const first=checkoutAttempt(null,'same-cart',now), pending=enqueue(state,{...input,key:first.key});
  const confirmed={...first,reference:pending.reference};
  assert.equal(checkoutAttempt(confirmed,'same-cart',now+100),confirmed);
  const second=checkoutAttempt(confirmed,'same-cart',now+100,true);
  assert.notEqual(second.key,first.key); assert.equal(second.reference,undefined);
  const extra=enqueue(pending.state,{...input,key:second.key});
  assert.notEqual(pending.reference,extra.reference); assert.equal(extra.state.whatsappRequests.length,2);
  assert.notEqual(checkoutAttempt(confirmed,'other-cart',now+100).key,first.key);
  assert.notEqual(checkoutAttempt(confirmed,'same-cart',now+7*86400000).key,first.key);
});
test('conversão única revisa estoque e total com frete no momento da reserva',()=>{
  const {state,input,v} = example(); const result = enqueue(state,input);
  assert.throws(()=>convert(result.state,input,result.reference,800,input.items[0].unitPrice),/total mudou/);
  const unavailable = structuredClone(result.state); unavailable.products[0].variants[0].stock=0;
  assert.throws(()=>convert(unavailable,input,result.reference),/Estoque insuficiente/);
  assert.equal(unavailable.whatsappRequests[0].orderId,undefined);
  const next = convert(result.state,input,result.reference);
  const order = next.orders[0];
  assert.equal(order.total,input.items[0].unitPrice+800); assert.equal(order.channel,'WhatsApp');
  assert.equal(order.payment,'pending'); assert.equal(order.customer.name,input.customerName);
  assert.equal(order.whatsappReference,result.reference); assert.equal(order.notes,input.notes);
  assert.equal(next.whatsappRequests[0].orderId,order.id); assert.equal(next.products[0].variants[0].stock,v.stock-1);
  assert.equal(openWhatsAppRequests(next,date.getTime()).length,0);
  assert.equal(convert(next,input,result.reference),next);
  const later = new Date(date.getTime()+3600100);
  const cleaned = enqueue(next,{...input,key:crypto.randomUUID()},'sender',later).state;
  assert.equal(cleaned.whatsappRequests.length,1);
  assert.equal(enqueue(cleaned,input,'sender',later).reference,result.reference);
});
test('fila limita origem, volume global, capacidade, validade e remove registros vencidos',()=>{
  const {state,input} = example();
  let s=state;
  for(let i=0;i<8;i++) s=enqueue(s,{...input,key:crypto.randomUUID()}).state;
  assert.throws(()=>enqueue(s,{...input,key:crypto.randomUUID()}),{status:429});
  for(let i=8;i<120;i++) s=enqueue(s,{...input,key:crypto.randomUUID()},'origin'+i).state;
  assert.throws(()=>enqueue(s,{...input,key:crypto.randomUUID()},'other'),{status:429});
  const later = new Date(date.getTime()+3600100);
  for(let i=0;i<80;i++) s=enqueue(s,{...input,key:crypto.randomUUID()},'addr'+i,later).state;
  assert.throws(()=>enqueue(s,{...input,key:crypto.randomUUID()},'other',later),{status:429});
  const expired = new Date(later.getTime()+7*86400000);
  assert.equal(openWhatsAppRequests(s,expired.getTime()).length,0);
  assert.throws(()=>convert(s,input,s.whatsappRequests[0].reference,0,input.items[0].unitPrice,expired),/expirou/);
  assert.equal(enqueue(s,{...input,key:crypto.randomUUID()},'origin',expired).state.whatsappRequests.length,1);
});
function fixture(initial,{beforeWrite,afterWrite}={}) {
  let current = {version:0,state:initial};
  const db = {
    auth:{getUser:async()=>({data:{user:{id:'manager',email:'manager@example.test',email_confirmed_at:'2026-01-01'}}})},
    from() { return {select(){return this;},eq(){return this;},maybeSingle(){return Promise.resolve({data:{role:'gerencia'}});},single(){return Promise.resolve({data:{version:current.version,data:structuredClone(current.state)}});}}; },
    async rpc(_fn,{p_expected_version,p_next_state}) {
      if (beforeWrite) await beforeWrite(p_next_state);
      if (p_expected_version!==current.version) return {error:{code:'40001'}};
      current = {version:current.version+1,state:p_next_state}; afterWrite?.(current); return {data:current};
    }
  };
  const post = (raw,headers={}) => handleRequest(new Request('https://example.test/whatsapp-requests',{
    method:'POST',headers:{origin:'http://localhost:5173','content-type':'application/json','x-forwarded-for':'192.0.2.5',...headers},body:raw
  }),()=>db,'https://example.test','synthetic-limit-key');
  const command = value => handleRequest(new Request('https://example.test/commands',{method:'POST',headers:{authorization:'Bearer synthetic',
    'content-type':'application/json',origin:'http://localhost:5173'},body:JSON.stringify(value)}),()=>db,'https://example.test','synthetic-limit-key');
  return {post,command,current:()=>current};
}
test('API pública responde apenas a referência, limita a entrada, controla origem e tolera envios simultâneos',async()=>{
  const {state,input} = example(); const {post,current} = fixture(state); const json=JSON.stringify(input);
  const results=await Promise.all([post(json),post(json)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,201]);
  const replies=await Promise.all(results.map(r=>r.json())); assert.deepEqual(replies[0],replies[1]);
  assert.deepEqual(Object.keys(replies[0]),['reference']); assert.equal(current().version,1);
  assert.equal(current().state.orders.length,0); assert.equal(current().state.whatsappRequests.length,1);
  assert.ok(!JSON.stringify(current().state).includes('192.0.2.5'));
  assert.equal((await post(json,{origin:'https://example.org'})).status,403);
  assert.equal((await post(json,{origin:''})).status,403);
  assert.equal((await post('n'.repeat(12001))).status,413);
  assert.equal((await post('broken')).status,400);
  assert.equal((await post(json,{'content-type':'text/plain'})).status,415);
  assert.equal(current().version,1);
});
test('API compara o destinatário exibido antes de registrar ou reabrir uma solicitação',async()=>{
  const {state,input}=example();
  const {post,command,current}=fixture(state);
  const first = await post(JSON.stringify(input));
  assert.equal(first.status,201);
  const {reference} = await first.json();
  const changed = await command({id:crypto.randomUUID(),type:'settings.save',expectedVersion:current().version,
    data:{phone:'telefone privado',checkoutWhatsApp:'(92) 99999-0000'}});
  assert.equal(changed.status,200);
  const stale = await post(JSON.stringify({...input,recipient:'5511987654321'}));
  assert.equal(stale.status,409);
  assert.ok(!(await stale.text()).includes('telefone privado'));
  assert.equal((await post(JSON.stringify(input))).status,409);
  const reopened = await post(JSON.stringify({...input,recipient:'5592999990000'}));
  assert.equal(reopened.status,200);
  assert.deepEqual(await reopened.json(),{reference});
  assert.equal(current().state.whatsappRequests.length,1);
});
test('conversões concorrentes com frete e recebimento diferentes geram um pedido e um conflito identificável',async()=>{
  const {state,input,v}=example(); const accepted=enqueue(state,input,'sender',new Date());
  let releaseWinner, releaseLoser;
  const loserReachedWrite=new Promise(resolve=>{releaseWinner=resolve;});
  const winnerCommitted=new Promise(resolve=>{releaseLoser=resolve;});
  const {command,current}=fixture(accepted.state,{
    async beforeWrite(next) {
      if (next.orders[0].shipping===1400) { releaseWinner(); await winnerCommitted; }
      else await loserReachedWrite;
    },afterWrite(){releaseLoser();}
  });
  const data={items:input.items,whatsappReference:accepted.reference,customer:{name:input.customerName},
    shipping:800,expectedTotal:input.items[0].unitPrice+800,paid:false,method:'pix',notes:'Entregar amanhã',saveCustomer:true};
  const a={id:crypto.randomUUID(),type:'orders.create',expectedVersion:0,data};
  const b={...a,id:crypto.randomUUID(),data:{...data,shipping:1400,expectedTotal:input.items[0].unitPrice+1400,paid:true}};
  const [winner,loser]=await Promise.all([command(a),command(b)]);
  assert.equal(winner.status,200); assert.equal(loser.status,409);
  const committed=current().state, order=committed.orders[0];
  assert.ok((await loser.json()).error.includes(order.number));
  assert.equal(committed.orders.length,1); assert.equal(committed.customers.length,1); assert.equal(order.payment,'pending');
  assert.equal(order.shipping,800); assert.equal(committed.products[0].variants[0].stock,v.stock-1);
  // A retry after a lost response can have a fresh command ID and harmless formatting differences.
  const same={...a,id:crypto.randomUUID(),data:{...data,notes:' Entregar amanhã ',coupon:'  ',customer:{name:' '+input.customerName+' '}}};
  assert.equal((await command(same)).status,200); assert.equal((await command(b)).status,409); assert.equal(current().version,1);
  for (const patch of [{paid:true},{customer:{name:'Outra pessoa'}},{notes:'Outra nota'},{method:'card'},{saveCustomer:false},{items:[]},{expectedTotal:1}]) {
    assert.throws(()=>applyCommand(committed,{...a,id:crypto.randomUUID(),data:{...data,...patch}}),e=>e.status===409 && e.message.includes(order.number));
  }
  const changed=applyCommand(committed,{id:crypto.randomUUID(),type:'orders.update',data:{id:order.id,markPaid:true,notes:'Endereço corrigido'}});
  assert.equal(applyCommand(changed,same),changed);
});
