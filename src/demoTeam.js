export const demoManagerEmail = 'gerencia@example.com';
const initialTeam = [
  {email:demoManagerEmail,role:'gerencia',status:'active'},
  {email:'caixa@example.com',role:'caixa',status:'active'},
  {email:'estoque@example.com',role:'estoque',status:'active'}
];
const roles = new Set(['caixa','estoque','gerencia']);

function fail(message,status=400) { throw Object.assign(new Error(message),{status}); }

function changeDemoTeam(members, input) {
  const email = String(input.email || '').trim().toLowerCase();
  if (email.length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('Informe um e-mail válido.');
  const member = members.find(m=>m.email===email);
  if (input.action === 'create') {
    if (!roles.has(input.role)) fail('Escolha o perfil da pessoa.');
    if (member) fail('Este e-mail já está na equipe. Atualize a lista para conferir o perfil.',409);
    members.push({email,role:input.role,status:'pending'});
    return {notice:'Pessoa cadastrada na demonstração. O envio de convite foi simulado.'};
  }
  if (!member || (input.expectedRole && input.expectedRole!==member.role)) fail('O acesso mudou. Confira a lista atualizada.',409);
  if (input.action === 'invite') {
    return {notice:member.status==='active' ? 'A conta de demonstração já está ativa.' : 'Reenvio de convite simulado.'};
  }
  if (email === demoManagerEmail) fail('Use outra conta de gerência para alterar seu próprio acesso.',403);
  if (input.expectedRole!==member.role) fail('Confira o perfil atual antes de alterar o acesso.',409);
  if (input.action === 'role' && roles.has(input.role)) {
    member.role=input.role;
    return {notice:'Perfil atualizado na demonstração.'};
  }
  if (input.action === 'revoke') {
    members.splice(members.indexOf(member),1);
    return {notice:'Acesso revogado na demonstração.'};
  }
  fail('Operação de equipe inválida.');
}

export function demoTeamAccess(openDatabase) {
  async function transact(input) {
    const db = await openDatabase();
    try {
      return await new Promise((resolve,reject)=>{
        const tx = db.transaction('data',input?'readwrite':'readonly');
        const data = tx.objectStore('data');
        const request = data.get('team');
        let result;
        tx.oncomplete = ()=>resolve(result);
        tx.onabort = ()=>reject(tx.error || new Error('Não foi possível concluir a operação neste navegador.'));
        tx.onerror = ()=>reject(tx.error);
        request.onsuccess = ()=>{
          const members = request.result ?? structuredClone(initialTeam);
          if (!input) { result={members:members.sort((a,b)=>a.email.localeCompare(b.email))}; return; }
          try { result=changeDemoTeam(members,input); data.put(members,'team'); }
          catch(error) { reject(error); tx.abort(); }
        };
      });
    } finally { db.close(); }
  }
  return {teamActorEmail:demoManagerEmail,listTeam:()=>transact(),manageTeam:input=>transact(input)};
}
