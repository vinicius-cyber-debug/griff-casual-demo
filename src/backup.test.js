import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {zipSync,unzipSync} from 'fflate';
import {createBackup,readBackup,safeImageSource} from './backup.js';
import {demoState, applyCommand, orderQuote} from './domain.js';
import {acceptWhatsAppRequest} from './whatsapp-requests.js';

async function fixture() {
  let state = demoState();
  const submit = (type,data) => { state = applyCommand(state,{id:crypto.randomUUID(),type,data},{demo:true,operatorId:'usuario-teste',actor:'Operador de teste'}); };
  const product = state.products[0], variant = product.variants.find(v=>v.stock>=2);
  const items = [{productId:product.id,variantId:variant.id,qty:1,unitPrice:product.price}];
  submit('customers.save',{name:'Cliente de teste'});
  submit('orders.create',{customerId:state.customers[0].id,items});
  submit('shifts.open',{shiftId:'turno-teste',openingCash:1000});
  submit('media.add',{media:[{url:'images/tee-black.jpg',name:'Teste'}]});
  submit('banners.save',{title:'Peça de teste',target:'catalog',image:'images/tee-black.jpg',position:0});
  state = acceptWhatsAppRequest(state,{key:crypto.randomUUID(),items},'teste',orderQuote).state;
  const snapshot = {version:12,state};
  const get = ref=>readFile(new URL('../public/'+ref,import.meta.url));
  return {snapshot,get};
}
test('restaura pedidos, variantes, clientes, turnos, solicitações, biblioteca e fotos interligados', async()=>{
  const {snapshot,get} = await fixture();
  const result = await readBackup(await createBackup(snapshot,get));
  assert.deepEqual(result.snapshot,snapshot);
  const r = result.restored.state;
  for (const key of ['orders','customers','cashShifts','whatsappRequests']) assert.deepEqual(r[key],snapshot.state[key]);
  assert.deepEqual(r.products.map(p=>p.variants),snapshot.state.products.map(p=>p.variants));
  assert.equal(r.banners[0].image,r.media[0].url);
  assert.deepEqual(Buffer.from(result.files[r.media[0].url]),await get(snapshot.state.media[0].url));
  assert.equal(r.products[0].images[0],r.media[0].url);
});
test('recusa restauração incompleta ou alterada e falha na captura quando uma foto falta',async()=>{
  const {snapshot,get} = await fixture();
  const valid = await createBackup(snapshot,get);
  const files = unzipSync(valid);
  const photo = Object.keys(files).find(n=>n.startsWith('images/'));
  files[photo][17] ^= 1;
  await assert.rejects(readBackup(zipSync(files)));
  delete files[photo];
  await assert.rejects(readBackup(zipSync(files)));
  await assert.rejects(createBackup(snapshot,()=>{throw new Error('Foto ausente');}),/ausente/);
  assert.throws(()=>safeImageSource('https://outro.invalid/image.jpg','https://loja.supabase.co'));
  assert.throws(()=>safeImageSource('images/../arquivo.jpg','https://loja.supabase.co'));
});


test('valida os dados necessários para abrir os painéis restaurados',async()=>{
  const {snapshot,get} = await fixture();
  for (const edit of [s=>delete s.activity,s=>delete s.orders[0].createdAt,s=>delete s.cashShifts[0].sales]) {
    const malformed = structuredClone(snapshot);
    edit(malformed.state);
    await assert.rejects(createBackup(malformed,get),/inválida/);
  }
});
