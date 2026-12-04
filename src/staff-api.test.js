import test from 'node:test';
import assert from 'node:assert/strict';
import { handleRequest } from '../supabase/functions/griff-admin/handler.js';

function fixture() {
  const db = {
    role:'gerencia',members:new Map(),identities:new Map(),calls:[],invitations:[],sendError:null,
    auth:{
      getUser:async()=>({data:{user:{id:'current-user',email:'gerente@example.test',email_confirmed_at:'test-confirmation'}}}),
      admin:{inviteUserByEmail:async(email,options)=>{
        db.invitations.push({email,options});
        if (db.sendError) return {error:db.sendError};
        db.identities.set(email,'pending');
        return {data:{user:{id:'internal',privateValue:'hidden'}}};
      }},
    },
    from(table) {
      assert.equal(table,'griff_staff_access');
      return {select:()=>({eq:()=>({maybeSingle:async()=>({data:db.role ? {role:db.role} : null})})})};
    },
    async rpc(name,args) {
      assert.equal(name,'griff_manage_staff');
      assert.equal(args.p_actor_id,'current-user');
      db.calls.push(args.p_action);
      if (db.rpcError) return {error:{code:db.rpcError,message:'internal-only'}};
      const {p_email:email,p_action:action,p_role:role,p_expected_role:expected} = args;
      const record = (email,role)=>({email,role,status:db.identities.get(email)||'unregistered',privateValue:'hidden'});
      if (action==='list') return {data:{members:[...db.members].map(([e,r])=>record(e,r))}};
      if (action==='create') {
        if (db.members.has(email)) return {error:{code:'23505'}};
        db.members.set(email,role);
      } else {
        if (!db.members.has(email) || (expected && db.members.get(email)!==expected)) return {error:{code:'40001'}};
        if (action==='role') db.members.set(email,role);
        if (action==='revoke') db.members.delete(email);
      }
      return {data:record(email,db.members.get(email))};
    },
  };
  return db;
}

const email='caixa@example.test';
const create={action:'create',email:' Caixa@Example.Test ',role:'caixa'};
async function call(db,body,authenticated=true) {
  const request=new Request('https://fixture.test/functions/v1/griff-admin/staff',{
    method:body===undefined?'GET':'POST',headers:authenticated ? {authorization:'Bearer fixture'} : {},
    body:body===undefined?undefined:JSON.stringify(body),
  });
  const res=await handleRequest(request,()=>db,'https://fixture.test');
  return {status:res.status,...await res.json()};
}

test('gestão da equipe exige gerência autenticada em leitura e escrita',async()=>{
  const db=fixture();
  assert.equal((await call(db,undefined,false)).status,401);
  for (const role of ['estoque','caixa',null]) {
    db.role=role;
    assert.equal((await call(db)).status,403);
    assert.equal((await call(db,create)).status,403);
  }
  assert.deepEqual(db.calls,[]);
  assert.deepEqual(db.invitations,[]);
});

test('cadastro normaliza e-mail e um cadastro simultâneo só solicita um convite',async()=>{
  const db=fixture();
  const results=await Promise.all([call(db,create),call(db,create)]);
  assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
  assert.equal(results.find(r=>r.status===200).delivery,'sent');
  assert.deepEqual(db.invitations,[{email,options:{redirectTo:'https://vinicius-cyber-debug.github.io/griff-casual-demo/?admin=1'}}]);
  assert.deepEqual((await call(db)).members,[{email,role:'caixa',status:'pending'}]);
});

test('convite incompleto conserva acesso e aceita reenvio; confirmado não recebe convite',async()=>{
  const db=fixture();
  db.sendError={status:429,code:'over_email_send_rate_limit'};
  assert.equal((await call(db,create)).delivery,'failed');
  assert.equal(db.members.get(email),'caixa');
  assert.equal((await call(db,create)).status,409);
  assert.equal(db.invitations.length,1);
  db.sendError=null;
  assert.equal((await call(db,{action:'invite',email,expectedRole:'caixa'})).delivery,'sent');
  assert.equal((await call(db,{action:'invite',email,expectedRole:'caixa'})).delivery,'sent');
  db.identities.set(email,'active');
  assert.equal((await call(db,{action:'invite',email})).delivery,'not_needed');
  db.identities.set('existente@example.test','active');
  assert.equal((await call(db,{...create,email:'existente@example.test'})).delivery,'not_needed');
  assert.equal(db.invitations.length,3);
});

test('role e revogação validam perfil esperado, atualizam acesso e não apagam a identidade',async()=>{
  const db=fixture();
  db.members.set(email,'caixa');db.identities.set(email,'active');
  const role={action:'role',email,role:'estoque',expectedRole:'caixa'};
  assert.equal((await call(db,role)).status,200);
  assert.equal((await call(db,role)).status,409);
  assert.deepEqual((await call(db)).members,[{email,role:'estoque',status:'active'}]);
  assert.equal((await call(db,{action:'revoke',email,expectedRole:'estoque'})).status,200);
  assert.equal(db.members.size,0);
  assert.equal(db.identities.get(email),'active');
  assert.equal(db.invitations.length,0);
});

test('o painel distingue bloqueio SMTP de confirmação concorrente do e-mail',async()=>{
  const db=fixture();
  db.sendError={code:'email_address_not_authorized',status:403};
  const blocked=await call(db,create);
  assert.equal(blocked.delivery,'failed');assert.match(blocked.notice,/SMTP/);
  db.sendError={code:'user_already_exists',status:422};
  assert.equal((await call(db,{action:'invite',email})).delivery,'failed');
  db.auth.admin.inviteUserByEmail=async()=>{
    db.identities.set(email,'active');
    return {error:{code:'email_exists',status:422}};
  };
  assert.equal((await call(db,{action:'invite',email})).delivery,'not_needed');
});

test('dados incorretos ou autorização perdida no banco não disparam convite',async()=>{
  const db=fixture();
  for(const body of [{...create,email:'incompleto'}, {...create,role:'admin'}, {action:'revoke',email}]) {
    assert.equal((await call(db,body)).status,400);
  }
  assert.deepEqual(db.calls,[]);
  db.rpcError='42501';
  const res=await call(db,create);
  assert.equal(res.status,403);
  assert.ok(!JSON.stringify(res).includes('internal-only'));
  assert.deepEqual(db.invitations,[]);
});
