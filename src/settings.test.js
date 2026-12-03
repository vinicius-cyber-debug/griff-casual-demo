import test from 'node:test';
import assert from 'node:assert/strict';
import {applyCommand, emptyState, orderQuote, seedProducts} from './domain.js';
import {publicCatalog} from './catalog.js';
import {canRun, projectSnapshot} from './access.js';
import {getCheckoutPhone, getInstagramSetting, normalizeCheckoutSetting, storefrontInstagram} from './settings.js';
import {acceptWhatsAppRequest, openWhatsAppRequests} from './whatsapp-requests.js';

const fallback = '+55 92 99999-0000';
const save = (state,data) => applyCommand(state,{id:crypto.randomUUID(),type:'settings.save',data});

test('WhatsApp brasileiro recebe +55 com DDD; números estrangeiros requerem +',()=>{
  for (const phone of ['(92) 99999-0000','55 (92) 99999-0000','+55 (92) 99999-0000']) {
    assert.equal(normalizeCheckoutSetting(phone),'+5592999990000');
  }
  assert.equal(normalizeCheckoutSetting('55 3222-4444'),'+555532224444');
  assert.equal(normalizeCheckoutSetting('+1 (202) 555-0142'),'+12025550142');
  for (const malformed of ['99999-0000','92 9999-0000','+55 99 123','+55 01 99999-0000','442079460915']) {
    assert.equal(normalizeCheckoutSetting(malformed),null);
  }
  assert.equal(normalizeCheckoutSetting(''),'');
});

test('atualização parcial conserva configurações de outras seções e os contatos privados',()=>{
  const original = emptyState();
  const withContacts = save(original,{email:'equipe@example.org',phone:'telefone interno',address:'endereço interno',
    checkoutWhatsApp:'+55 (11) 98765-4321',instagram:'@Loja.Nova'});
  const oldClient = {...withContacts.settings,lowStock:0};
  delete oldClient.checkoutWhatsApp;
  const next = save(withContacts,oldClient);
  assert.equal(next.settings.lowStock,0);
  assert.equal(next.settings.name,original.settings.name);
  assert.equal(next.settings.checkoutWhatsApp,'+5511987654321');
  assert.equal(next.settings.instagram,'https://www.instagram.com/loja.nova/');
  const publicSettings = publicCatalog(next).settings;
  assert.deepEqual(publicSettings,{name:original.settings.name,instagram:next.settings.instagram,checkoutWhatsApp:'+5511987654321'});
  for (const role of ['caixa','estoque']) {
    assert.equal(canRun(role,'settings.save'),false);
    const {state} = projectSnapshot({state:next,version:1},{id:'funcionario',role});
    assert.ok(!('phone' in state.settings) && !('email' in state.settings) && !('address' in state.settings));
  }
  assert.throws(()=>save(next,{lowStock:4,checkoutWhatsApp:'sem número'}),/WhatsApp/);
  assert.equal(next.settings.lowStock,0);
});

test('vitrine preserva destino legado, usa o novo número e respeita a pausa explícita',()=>{
  const initial = emptyState();
  initial.products = seedProducts();
  initial.settings.phone = '11999999999';
  assert.equal(getCheckoutPhone(publicCatalog(initial).settings,fallback),fallback);
  const p = initial.products[0], v = p.variants[0];
  const intent = {key:crypto.randomUUID(),items:[{productId:p.id,variantId:v.id,qty:1,unitPrice:p.price}]};
  const active = save(initial,{checkoutWhatsApp:'55 (11) 98765-4321'});
  assert.equal(getCheckoutPhone(publicCatalog(active).settings,fallback),'+5511987654321');
  const {state:requested,reference} = acceptWhatsAppRequest(active,{...intent,recipient:'5511987654321'},'teste',orderQuote);
  const changed = save(requested,{checkoutWhatsApp:'(92) 99999-0000'});
  for (const stale of [intent,{...intent,recipient:'5511987654321'}]) {
    assert.throws(()=>acceptWhatsAppRequest(changed,stale,'teste',orderQuote),{status:409});
  }
  const resumed = acceptWhatsAppRequest(changed,{...intent,recipient:'5592999990000'},'teste',orderQuote);
  assert.equal(resumed.state,changed);
  assert.equal(resumed.reference,reference);
  const paused = save(changed,{checkoutWhatsApp:''});
  assert.equal(getCheckoutPhone(publicCatalog(paused).settings,fallback),'');
  assert.throws(()=>acceptWhatsAppRequest(paused,{...intent,key:crypto.randomUUID()},'teste',orderQuote),/pausou/);
  assert.equal(openWhatsAppRequests(paused)[0].reference,reference);
});

test('Instagram aceita perfil e @usuário, preserva links antigos e permite desativar',()=>{
  const initial = emptyState();
  assert.equal(storefrontInstagram(undefined).label,'@griff.casual');
  initial.settings.instagram = '';
  const active = save(initial,{instagram:'',lowStock:2});
  assert.equal(storefrontInstagram(publicCatalog(active).settings.instagram).label,'@griff.casual');
  assert.equal(getInstagramSetting(active.settings),'https://www.instagram.com/griff.casual/');
  const paused = save(active,{instagram:null});
  assert.equal(publicCatalog(paused).settings.instagram,null);
  assert.equal(storefrontInstagram(publicCatalog(paused).settings.instagram),null);
  assert.equal(getInstagramSetting(paused.settings),'');
  const fromUrl = save(initial,{instagram:'https://instagram.com/Loja.Nova/?igsh=compartilhado'});
  assert.deepEqual(storefrontInstagram(fromUrl.settings.instagram),
    {label:'@loja.nova',href:'https://www.instagram.com/loja.nova/'});
  assert.throws(()=>save(initial,{instagram:'https://example.org/loja/'}),/perfil/);
  assert.equal(storefrontInstagram('https://example.org/loja/'),null);
  initial.settings.instagram = 'https://www.instagram.com/p/Exemplo/';
  const legacy = save(initial,{instagram:initial.settings.instagram,lowStock:5});
  assert.deepEqual(storefrontInstagram(legacy.settings.instagram),{href:initial.settings.instagram,label:'Instagram'});
  assert.equal(storefrontInstagram(save(legacy,{instagram:''}).settings.instagram),null);
});
