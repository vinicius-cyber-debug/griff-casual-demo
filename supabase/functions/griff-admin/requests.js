import { requestIdentity, acceptWhatsAppRequest } from '../../../src/whatsapp-requests.js';
import { orderQuote, BusinessError } from '../../../src/domain.js';

async function readBody(request, max) {
  if (!request.headers.get('content-type')?.startsWith('application/json')) return {status:415};
  if (Number(request.headers.get('content-length') || 0) > max || !request.body) return {status:413};
  const reader = request.body.getReader(), decoder = new TextDecoder();
  let size = 0, text = '';
  try {
    while (true) {
      const {done,value} = await reader.read(); if (done) break;
      size += value.byteLength;
      if (size > max) { await reader.cancel(); return {status:413}; }
      text += decoder.decode(value,{stream:true});
    }
    return {value:JSON.parse(text+decoder.decode())};
  } catch { return {status:400}; }
  finally { reader.releaseLock(); }
}

async function originDigest(request, secret) {
  // Use the rightmost hop supplied by the gateway and a global limit as a backstop.
  const forwarded = request.headers.get('x-forwarded-for')?.split(',').at(-1)?.trim();
  const address = forwarded || 'shared';
  const encoder = new TextEncoder();
  const key = await crypto.subtle.importKey('raw',encoder.encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest = await crypto.subtle.sign('HMAC',key,encoder.encode('griff/whatsapp/limit/' + address));
  return Array.from(new Uint8Array(digest).slice(0,16),v=>v.toString(16).padStart(2,'0')).join('');
}

// Bound invalid and replayed traffic as well as successful submissions on each warm worker.
const minuteTraffic = new Map();
let minute = -1, total = 0;
function allowAttempt(origin) {
  const current = Math.floor(Date.now()/60000);
  if (current !== minute) { minute = current; total = 0; minuteTraffic.clear(); }
  if (total >= 360 || (minuteTraffic.get(origin) || 0) >= 30) return false;
  total++; minuteTraffic.set(origin, (minuteTraffic.get(origin) || 0)+1);
  return true;
}

export async function receiveWhatsAppRequest(request, db, snapshot, secret, respond) {
  if (!request.headers.get('origin')) return respond({error:'Abra a solicitação pela vitrine da Griff.'},403);
  if (!secret) throw new Error('Request limiter is unavailable');
  const origin = await originDigest(request,secret);
  if (!allowAttempt(origin)) return respond({error:'Aguarde um minuto antes de tentar novamente.'},429);
  const body = await readBody(request,12000);
  if (body.status) return respond({error:'Confira os dados da sacola.'},body.status);
  try {
    const input = requestIdentity(body.value);
    for (let attempt=0; attempt<3; attempt++) {
      const current = await snapshot(db);
      const result = acceptWhatsAppRequest(current.state,input,origin,orderQuote);
      if (result.state === current.state) return respond({reference:result.reference});
      if (new TextEncoder().encode(JSON.stringify(result.state)).byteLength > 6000000) {
        return respond({error:'A fila está sem espaço. Fale diretamente com a Griff.'},503);
      }
      const saved = await db.rpc('griff_compare_and_swap',{p_expected_version:current.version,p_next_state:result.state});
      if (saved.error?.code === '40001') continue;
      if (saved.error) throw new Error('Could not record request');
      return respond({reference:result.reference},201);
    }
    return respond({error:'A loja está atualizando os dados. Tente novamente.'},409);
  } catch (error) {
    if (error instanceof BusinessError) return respond({error:error.message},error.status || 400);
    throw error;
  }
}
