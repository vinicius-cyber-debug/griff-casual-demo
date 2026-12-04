import { applyCommand, BusinessError } from '../../../src/domain.js';
import { publicCatalog } from '../../../src/catalog.js';
import { allowedTabs, canRun, projectSnapshot } from '../../../src/access.js';

import { receiveWhatsAppRequest } from './requests.js';
import { manageStaff } from './staff.js';
import { replayWhatsAppConversion } from '../../../src/whatsapp-requests.js';

const origins = new Set(['https://vinicius-cyber-debug.github.io', 'http://127.0.0.1:5173', 'http://localhost:5173']);
const conflictMessage = 'Os dados mudaram em outra sessão. Atualize o painel e tente novamente.';
const forbidden = 'Seu perfil não permite esta operação.';

function headersFor(request) {
  const origin = request.headers.get('origin');
  return {
    'Content-Type': 'application/json; charset=utf-8', 'Cache-Control': 'no-store',
    'X-Content-Type-Options': 'nosniff', 'Vary': 'Origin',
    ...(origins.has(origin) ? {
      'Access-Control-Allow-Origin': origin,
      'Access-Control-Allow-Headers': 'authorization, apikey, content-type, x-client-info, x-griff-admin',
      'Access-Control-Allow-Methods': 'GET, POST, OPTIONS', 'Access-Control-Max-Age': '600',
    } : {}),
  };
}

async function snapshot(db) {
  const {data, error} = await db.from('griff_state').select('version,data').eq('id',1).single();
  if (error) throw new Error('Database unavailable');
  return {version: Number(data.version), state: data.data};
}

async function authorized(request, db) {
  const bearer = request.headers.get('authorization') || '';
  if (!bearer.startsWith('Bearer ')) return {error: 'Entre com sua conta para acessar o painel.', status: 401};
  const {data, error} = await db.auth.getUser(bearer.slice(7));
  const user = data?.user;
  if (error || !user?.id || !user?.email || !user.email_confirmed_at) {
    return {error: 'Sua sessão expirou. Entre novamente.', status: 401};
  }
  const {data: staff, error: dbError} = await db.from('griff_staff_access')
    .select('role').eq('email',user.email.toLowerCase()).maybeSingle();
  if (dbError) throw new Error('Staff access unavailable');
  if (!staff || !allowedTabs(staff.role).length) {
    return {error: 'Esta conta não está autorizada a administrar a Griff Casual.', status: 403};
  }
  return {user: {id: user.id, email: user.email, name: user.user_metadata?.name || user.email, role: staff.role}};
}

function validateMediaUrls(command, projectUrl) {
  const {type, data} = command;
  let images;
  if (type === 'media.add') images = (data?.media || []).map(m => m.url);
  else if (type === 'banners.save') images = data?.image ? [data.image] : [];
  else if (type === 'products.save') images = data?.images || [];
  else return;
  const prefix = projectUrl + '/storage/v1/object/public/griff-products/';
  if (images.some(url => typeof url !== 'string' || (!url.startsWith('images/') && !url.startsWith(prefix)))) {
    throw new BusinessError('Envie as imagens para o armazenamento desta loja.');
  }
}

function replayResponse(current, command, user, reference, respond) {
  if (replayWhatsAppConversion(current.state,command)) return respond(projectSnapshot(current,user));
  const receipt = reference && current.state.orders.find(order => order.posReference === reference);
  if (receipt && user.role === 'caixa' && receipt.posOperatorId !== user.id) {
    return respond({error: 'Esta referência de venda não está disponível para este caixa.'}, 409);
  }
  if (receipt || current.state.appliedCommands.includes(command.id)) {
    return respond(projectSnapshot(current, user, reference));
  }
  return null;
}

async function executeCommand(request, db, user, projectUrl, respond) {
  const raw = await request.text();
  if (raw.length > 500000) return respond({error: 'A operação excedeu o limite de tamanho.'}, 413);
  let command;
  try { command = JSON.parse(raw); } catch { return respond({error: 'Dados inválidos.'}, 400); }
  if (!canRun(user.role, command?.type)) return respond({error: forbidden}, 403);
  const current = await snapshot(db);
  const data = command.data || {};
  const reference = command.type === 'pos.checkout' ? data.reference : null;
  const replay = replayResponse(current, command, user, reference, respond);
  if (replay) return replay;
  if (!Number.isSafeInteger(command.expectedVersion) || command.expectedVersion !== current.version) {
    return respond({error: conflictMessage}, 409);
  }
  if (user.role === 'caixa' && command.type === 'pos.checkout') {
    if (data.saveCustomer || !['pix', 'cash', 'card'].includes(data.method)) return respond({error: forbidden}, 403);
    if (Array.isArray(data.items) && data.items.some(row => !current.state.products.some(p => p.id === row?.productId && p.status === 'active'))) {
      return respond({error: 'Uma das peças não está disponível para venda.'}, 400);
    }
    command.data = {...data, customer: {name: data.customer?.name}, saveCustomer: false};
  }
  if (user.role === 'estoque' && !current.state.products.some(p => p.id === data.productId && p.status !== 'archived')) {
    return respond({error: 'O produto não está disponível para movimentação.'}, 400);
  }
  validateMediaUrls(command, projectUrl);
  const next = applyCommand(current.state, command, {actor: user.email, operatorId: user.id, demo:false});
  if (next === current.state) return respond(projectSnapshot(current, user, reference));
  const saved = await db.rpc('griff_compare_and_swap', {p_expected_version: current.version, p_next_state: next});
  if (saved.error?.code === '40001') {
    const latest = await snapshot(db);
    return replayResponse(latest, command, user, reference, respond) || respond({error: conflictMessage}, 409);
  }
  if (saved.error) throw new Error('Unable to persist');
  return respond(projectSnapshot(saved.data, user, reference));
}

async function uploadMedia(request, db, respond) {
  if (Number(request.headers.get('content-length') || 0) > 1700000) return respond({error:'Imagem muito grande.'},413);
  const form = await request.formData();
  const file = form.get('image');
  if (!(file instanceof File) || file.size > 1500000 || file.size < 12) {
    return respond({error:'Envie uma imagem válida de até 1,5 MB após a otimização.'},400);
  }
  const bytes = new Uint8Array(await file.arrayBuffer());
  let ext, mime;
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) { ext='jpg'; mime='image/jpeg'; }
  else if (bytes[0] === 137 && bytes[1] === 80 && bytes[2] === 78 && bytes[3] === 71) { ext='png'; mime='image/png'; }
  else if (String.fromCharCode(...bytes.slice(0,4)) === 'RIFF' && String.fromCharCode(...bytes.slice(8,12)) === 'WEBP') {
    ext='webp'; mime='image/webp';
  } else return respond({error:'Use imagens JPG, PNG ou WebP.'},400);
  const key = crypto.randomUUID() + '.' + ext;
  const bucket = db.storage.from('griff-products');
  const {error} = await bucket.upload(key, bytes, {contentType:mime, cacheControl:'31536000', upsert:false});
  if (error) throw new Error('Upload failed');
  return respond({url:bucket.getPublicUrl(key).data.publicUrl});
}

export async function handleRequest(request, createAdminClient, projectUrl, limiterSecret) {
  const headers = headersFor(request);
  const respond = (value, status = 200) => new Response(JSON.stringify(value), {status, headers});
  const origin = request.headers.get('origin');
  if (origin && !origins.has(origin)) return respond({error:'Origem não autorizada.'},403);
  if (request.method === 'OPTIONS') return new Response(null, {status:204, headers});
  try {
    const db = createAdminClient();
    const url = new URL(request.url);
    const route = url.pathname.split('/').filter(Boolean).pop();
    if (route === 'health' && request.method === 'GET') {
      return respond({ok:true, version:'2.5.0', features:['pos.checkout','commerce','public-marketing','whatsapp-requests','staff-roles','cash-shifts','store-settings','staff-management']});
    }
    if (route === 'catalog' && request.method === 'GET') return respond(publicCatalog((await snapshot(db)).state));
    if (route === 'whatsapp-requests' && request.method === 'POST') return await receiveWhatsAppRequest(request,db,snapshot,limiterSecret,respond);
    const auth = await authorized(request,db);
    if (auth.error) return respond({error:auth.error},auth.status);
    const {user} = auth;
    if (route === 'staff') return await manageStaff(request,db,user,respond);
    if (route === 'session' && request.method === 'GET') return respond({user});
    if (route === 'state' && request.method === 'GET') {
      return respond(projectSnapshot(await snapshot(db), user, url.searchParams.get('posReference')));
    }
    if (route === 'commands' && request.method === 'POST') return await executeCommand(request,db,user,projectUrl,respond);
    if (route === 'media' && request.method === 'POST') {
      if (!canRun(user.role, 'media.add')) return respond({error:forbidden},403);
      return await uploadMedia(request,db,respond);
    }
    return respond({error:'Rota não encontrada.'},404);
  } catch(error) {
    if (error instanceof BusinessError) return respond({error:error.message},error.status || 400);
    console.error('Griff backend operation failed', error?.message);
    return respond({error:'Não foi possível concluir a operação. Tente novamente ou contate o responsável pela loja.'},500);
  }
}
