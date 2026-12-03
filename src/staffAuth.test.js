import test from 'node:test';
import assert from 'node:assert/strict';
import {staffPasswordReturn, invalidPasswordLink, staffAuthError} from './staffAuth.js';

const site = 'https://griff.example/griff/';
const project = 'https://griff.example';
const jwt = (user,session,signature) => 'header.'+Buffer.from(JSON.stringify({sub:user,session_id:session})).toString('base64url')+'.'+signature;
function tab() {
  const saved = new Map();
  const storage = {setItem:(k,v)=>saved.set(k,v),getItem:k=>saved.get(k),removeItem:k=>saved.delete(k)};
  let href = site,clock = 100;
  return {saved,redirect:()=>href,advance:()=>{clock+=3600001;},open:url=>staffPasswordReturn(url,storage,
    path=>{href=new URL(path,site).href;},project,()=>clock)};
}

test('recuperação e convite na raiz mantêm o subdiretório e vinculam a conta ao retorno local até definir a senha',()=>{
  for (const type of ['invite','recovery']) {
    const t = tab(), token = jwt('alice','session1','a');
    const session={access_token:token,user:{id:'alice'}};
    const intent=t.open(site+'#access_token='+token+'&refresh_token=fixture&type='+type);
    assert.ok(t.redirect().includes('/griff/?admin=1#access_token='));
    assert.ok(intent.matches(session));
    assert.equal(intent.matches({access_token:jwt('alice','other','b'),user:{id:'alice'}}),false);
    assert.equal(intent.matches({access_token:jwt('bob','session1','b'),user:{id:'bob'}}),false);
    assert.ok(t.open(site+'?admin=1').get().error);
    intent.authorized(session);
    assert.ok(!JSON.stringify([...t.saved.values()]).includes(token));
    const resume=t.open(site+'?admin=1');
    assert.ok(resume.matches({access_token:jwt('alice','session1','renewed'),user:{id:'alice'}}));
    t.advance();
    assert.ok(!resume.matches(session));
    resume.clear();
    assert.equal(t.open(site+'#/admin').get(),null);
  }
});

test('link expirado ou incompleto não usa uma sessão anterior e novo link normal conserva o login da equipe',()=>{
  const t=tab(), old = {access_token:jwt('alice','old','sig'),user:{id:'alice'}};
  for (const suffix of ['#error=access_denied&error_code=otp_expired','#type=recovery&access_token=incompleto']) {
    const broken=t.open(site+suffix);
    assert.equal(broken.get().error,invalidPasswordLink);
    assert.equal(broken.matches(old),false);
    assert.equal(t.redirect(),site+'?admin=1#/admin');
  }
  const normal=t.open(site+'#access_token=ficticio&refresh_token=ok&type=magiclink');
  assert.equal(normal.get(),null);
  assert.equal(t.open(site+'#/admin').get(),null);
});

test('falhas de login são genéricas, limitação de envios e política de senha têm orientação',()=>{
  assert.equal(staffAuthError({status:400,code:'invalid_credentials'},'signIn'),staffAuthError({status:400,code:'user_not_found'},'signIn'));
  assert.match(staffAuthError({status:429},'requestPassword'),/Aguarde/);
  assert.match(staffAuthError({status:422,code:'weak_password'},'setPassword'),/forte/);
});

test('retorno recebido na query transfere credenciais para o fragmento que o SDK limpa',()=>{
  const t=tab(), token=jwt('alice','new','sig');
  const intent=t.open(site+'?access_token='+token+'&refresh_token=fixture&type=recovery&expires_in=3600&token_type=bearer');
  const location=new URL(t.redirect());
  assert.equal(location.search,'?admin=1');
  assert.equal(new URLSearchParams(location.hash.slice(1)).get('type'),'recovery');
  assert.ok(intent.matches({access_token:token,user:{id:'alice'}}));
});
