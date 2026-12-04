const roles = new Set(['caixa','estoque','gerencia']);
const actions = new Set(['create','role','revoke','invite']);
const setupUrl = 'https://vinicius-cyber-debug.github.io/griff-casual-demo/?admin=1';
const invalid = 'Confira o e-mail, o perfil e a operação da equipe.';

function rpcFailure(error, respond) {
  if (error.code === '42501') return respond({error:'Você não tem permissão para esta operação. A gerência só pode alterar o acesso de outras pessoas.'},403);
  if (error.code === '23505') return respond({error:'Esse e-mail já faz parte da equipe. Atualize a lista para conferir o acesso.'},409);
  if (error.code === '40001') return respond({error:'O acesso mudou em outra sessão. Atualize a lista e confira o perfil atual.'},409);
  if (error.code === '22023') return respond({error:invalid},400);
  throw new Error('Staff management unavailable');
}

function validChange(input) {
  if (!input || !actions.has(input.action) || typeof input.email !== 'string') return false;
  if (input.email.trim().length > 254 || !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(input.email.trim())) return false;
  if (['create','role'].includes(input.action) && !roles.has(input.role)) return false;
  if (['role','revoke'].includes(input.action) && !roles.has(input.expectedRole)) return false;
  return input.expectedRole == null || roles.has(input.expectedRole);
}

async function sendInvitation(db,member,userId) {
  try {
    const {email,role} = member;
    const {error} = await db.auth.admin.inviteUserByEmail(email,{redirectTo:setupUrl});
    if (!error) return {delivery:'sent',notice:'Acesso cadastrado. O convite foi solicitado ao serviço de e-mail.'};
    if (error.code === 'email_exists' || error.code === 'user_already_exists') {
      // GoTrue rejects invitations for confirmed accounts. This can race email confirmation.
      const current = await db.rpc('griff_manage_staff',{p_actor_id:userId,p_action:'invite',
        p_email:email,p_role:null,p_expected_role:role});
      if (!current.error && current.data?.status === 'active') return {delivery:'not_needed',notice:'A pessoa já pode entrar com o e-mail cadastrado e a senha.'};
    }
    if (error.code === 'email_address_not_authorized') return {delivery:'failed',notice:'O acesso foi cadastrado. Para convidar este endereço, configure o serviço de envio de e-mail (SMTP) no Supabase. Depois, use o botão de convite na lista da equipe.'};
    if (error.status === 429) return {delivery:'failed',notice:'O acesso foi cadastrado. O serviço de e-mail limitou o envio. Aguarde e tente pelo botão de convite na lista da equipe.'};
  } catch { /* A network failure can happen after the provider accepted the message. */ }
  return {delivery:'failed',notice:'O envio do convite não foi confirmado. Confira o cadastro na lista da equipe antes de tentar novamente.'};
}

export async function manageStaff(request,db,user,respond) {
  if (user.role !== 'gerencia') return respond({error:'Somente a gerência pode administrar a equipe.'},403);
  const listing = request.method === 'GET';
  if (!listing && request.method !== 'POST') return respond({error:'Método não permitido.'},405);
  let input;
  if (!listing) {
    const maxLength = 4096;
    if (Number(request.headers.get('content-length') || 0) > maxLength) return respond({error:invalid},413);
    const raw = await request.text();
    if (raw.length > maxLength) return respond({error:invalid},413);
    try { input = JSON.parse(raw); } catch { return respond({error:invalid},400); }
    if (!validChange(input)) return respond({error:invalid},400);
  }
  const action = listing ? 'list' : input.action;
  const {data,error} = await db.rpc('griff_manage_staff',{
    p_actor_id:user.id,p_action:action,p_email:listing ? null : input.email.trim().toLowerCase(),
    p_role:['create','role'].includes(action) ? input.role : null,
    p_expected_role:listing ? null : input.expectedRole ?? null,
  });
  if (error) return rpcFailure(error,respond);
  if (listing) return respond({members:data.members.map(({email,role,status})=>({email,role,status}))});
  if (action === 'revoke') return respond({notice:'Acesso ao painel revogado.'});
  if (action === 'role') return respond({notice:'Perfil de acesso atualizado.'});
  if (data.status === 'active') return respond({delivery:'not_needed',notice:'Acesso cadastrado. A pessoa já pode usar sua conta para entrar no painel.'});
  if (!['unregistered','pending'].includes(data.status)) throw new Error('Invalid staff account status');
  return respond(await sendInvitation(db,data,user.id));
}
