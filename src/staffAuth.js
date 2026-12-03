export const invalidPasswordLink = 'Este link expirou ou já foi utilizado. Solicite outro e-mail para definir sua senha.';

function sessionIdentity(token) {
  try {
    const payload = token.split('.')[1].replace(/-/g,'+').replace(/_/g,'/');
    const {sub,session_id} = JSON.parse(atob(payload));
    return typeof sub === 'string' && typeof session_id === 'string' && sub && session_id
      ? {userId:sub,sessionId:session_id} : null;
  } catch { return null; }
}

// A marker is only used to resume the form in this tab. Supabase and the
// staff endpoint still verify the identity before the form and before saving.
export function staffPasswordReturn(href, storage, replaceUrl, project, now = Date.now) {
  const url = new URL(href);
  const key = 'griff:staff-password:' + project + url.pathname;
  let saved;
  try { saved = JSON.parse(storage?.getItem(key) || 'null'); } catch { /* Storage is optional. */ }
  let current = saved ? (saved.until > now() && saved.identity ? saved : {error:invalidPasswordLink}) : null;
  function persist(value) {
    try { if (value) storage?.setItem(key,JSON.stringify(value)); else storage?.removeItem(key); } catch { /* Keep the form in memory. */ }
  }
  const params = new URLSearchParams([...new URLSearchParams(url.hash.slice(1)), ...url.searchParams]);
  const type = params.get('type'), token = params.get('access_token');
  const setup = type === 'recovery' || type === 'invite';
  if (setup || token || params.has('error') || params.has('error_code')) {
    url.searchParams.set('admin','1');
    if (params.has('error') || params.has('error_code') || (setup && (!token || !params.get('refresh_token')))) {
      current = {error:invalidPasswordLink};
      persist(current);
      // Errors may contain an address or provider details. Never show or retain them.
      url.search = '?admin=1';
      url.hash = '/admin';
    } else if (setup) {
      current = {token};
      // Do not persist a token or trust claims from an unverified URL on reload.
      persist({error:invalidPasswordLink});
    } else {
      current = null;
      persist(null);
    }
    if (token && url.searchParams.has('access_token')) {
      const fragment = new URLSearchParams(url.hash.slice(1));
      for (const field of ['type','access_token','refresh_token','expires_at','expires_in','token_type','provider_token','provider_refresh_token']) {
        if (url.searchParams.has(field)) {
          fragment.set(field,url.searchParams.get(field));
          url.searchParams.delete(field);
        }
      }
      url.hash = fragment.toString();
    }
    replaceUrl(url.pathname + url.search + url.hash);
  }
  return {
    get() { return current; },
    authorized(session) {
      const identity = sessionIdentity(session.access_token);
      if (!identity || identity.userId !== session.user.id) return;
      current = {identity,until:current?.until || now() + 3600000};
      persist(current);
    },
    matches(session) {
      if (!session || !current || current.error) return false;
      if (current.token) return current.token === session.access_token;
      const id = sessionIdentity(session.access_token);
      return Boolean(id && current.until > now() && id.userId === session.user.id &&
        id.userId === current.identity.userId && id.sessionId === current.identity.sessionId);
    },
    clear() { current = null; persist(null); }
  };
}

export function staffAuthError(error, action) {
  const code = error?.code;
  if (error?.status === 429 || code === 'over_request_rate_limit' || code === 'over_email_send_rate_limit')
    return 'Muitas tentativas em sequência. Aguarde alguns minutos e tente novamente.';
  if (code === 'weak_password') return 'Escolha uma senha mais forte, com pelo menos oito caracteres.';
  if (code === 'same_password') return 'Escolha uma senha diferente da atual.';
  if (error?.status >= 500 || !error?.status) return 'Não foi possível conectar ao serviço de acesso. Tente novamente.';
  if (action === 'signIn') return 'Não foi possível entrar com esse e-mail e senha. Confira os dados ou redefina sua senha.';
  if (action === 'requestPassword') return 'Não foi possível solicitar o e-mail agora. Tente novamente.';
  return 'Não foi possível salvar sua senha. Solicite outro link e tente novamente.';
}
