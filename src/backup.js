import { zipSync, unzipSync, strFromU8, strToU8 } from 'fflate';

const MB = 1024 * 1024;
const maxArchive = 200 * MB;
const maxState = 32 * MB;
const maxImage = 8 * MB;
const maxImages = 2500;
const staticPath = /^images\/[\w-][\w.-]*\.(?:jpg|jpeg|png|webp)$/i;
const storagePath = /^\/storage\/v1\/object\/public\/griff-products\/[\w-][\w.-]*\.(?:jpg|jpeg|png|webp)$/i;
const embedded = /^data:image\/(?:jpeg|png|webp);base64,[A-Za-z0-9+/=]+$/;
const invalid = () => { throw new Error('Cópia inválida, incompleta ou acima do limite de segurança.'); };
const requireValue = condition => { if (!condition) invalid(); };

export function safeImageSource(ref, projectUrl) {
  if (staticPath.test(ref)) return 'static';
  if (ref.length <= 2 * MB && embedded.test(ref)) return 'embedded';
  if (projectUrl && /^https:\/\//.test(ref)) {
    const url = new URL(ref);
    if (url.origin === new URL(projectUrl).origin && !url.username && !url.password && !url.search && !url.hash && storagePath.test(url.pathname)) return 'storage';
  }
  throw new Error('A cópia contém uma imagem com endereço fora da biblioteca da loja.');
}

function imageType(bytes) {
  if (bytes[0] === 255 && bytes[1] === 216 && bytes[2] === 255) return 'jpg';
  if (bytes.length >= 8 && [137,80,78,71,13,10,26,10].every((b,i)=>bytes[i] === b)) return 'png';
  if (bytes.length >= 12 && strFromU8(bytes.slice(0,4)) === 'RIFF' && strFromU8(bytes.slice(8,12)) === 'WEBP') return 'webp';
  throw new Error('Uma das fotos da loja não é um arquivo JPG, PNG ou WebP válido.');
}
function pictureList(product) {
  return product.images?.length ? product.images : [product.image ? 'images/' + product.image + '.jpg' : 'images/griff-original.jpg'];
}
function references(state) {
  return [...new Set([...state.products.flatMap(pictureList), ...state.media.map(m=>m.url),
    ...(state.banners || []).map(b=>b.image).filter(Boolean), 'images/griff-original.jpg', 'images/hero.jpg'])];
}
function assertSnapshot(snapshot) {
  const state = snapshot?.state;
  const text = v => typeof v === 'string' && v.length > 0;
  const date = v => text(v) && Number.isFinite(Date.parse(v));
  const amount = v => Number.isSafeInteger(v) && v >= 0;
  const amounts = v => v && ['cash','pix','card'].every(k=>amount(v[k]));
  requireValue(amount(snapshot?.version) && state?.schema === 1 && text(state.settings?.name) &&
    amount(state.sequence) && amount(state.settings.lowStock) &&
    ['products','orders','customers','media','movements','categories','coupons','expenses','activity','appliedCommands'].every(k=>Array.isArray(state[k])) &&
    ['promotions','suppliers','purchases','banners','campaigns','cashShifts','whatsappRequests'].every(k=>state[k] === undefined || Array.isArray(state[k])));
  requireValue(state.products.every(p=>text(p.id) && text(p.name) && amount(p.price) && Array.isArray(p.variants) &&
    p.variants.every(v=>text(v.id) && amount(v.stock))) && state.customers.every(c=>text(c.id) && text(c.name) && date(c.createdAt)));
  requireValue(state.orders.every(o=>text(o.id) && text(o.number) && date(o.createdAt) && text(o.status) && text(o.payment) &&
    text(o.customer?.name) && amount(o.total) && Array.isArray(o.events) && Array.isArray(o.items) &&
    o.items.every(i=>text(i.productId) && text(i.variantId) && amount(i.unitPrice) && Number.isInteger(i.qty) && i.qty>0)));
  requireValue(state.activity.every(a=>date(a.at)) && state.movements.every(m=>date(m.at)) &&
    state.media.every(m=>text(m.url) && date(m.createdAt)) && state.expenses.every(e=>date(e.date) && amount(e.amount)));
  requireValue((state.cashShifts || []).every(s=>text(s.id) && text(s.operatorId) && date(s.openedAt) &&
    amount(s.openingCash) && amounts(s.sales) && Array.isArray(s.movements) && s.movements.every(m=>date(m.at) && Number.isSafeInteger(m.delta)) &&
    (!s.closedAt || (date(s.closedAt) && amounts(s.expected) && amounts(s.counted) &&
      ['cash','pix','card'].every(k=>Number.isSafeInteger(s.differences?.[k]))))));
  requireValue((state.whatsappRequests || []).every(t=>text(t.reference) && date(t.createdAt) && date(t.expiresAt) && amount(t.subtotal) && Array.isArray(t.items)));
}
async function sha(bytes) {
  const hash = await crypto.subtle.digest('SHA-256', bytes);
  return Array.from(new Uint8Array(hash), b=>b.toString(16).padStart(2,'0')).join('');
}
export async function createBackup(snapshot, loadImage, onProgress = ()=>{}) {
  assertSnapshot(snapshot);
  const refs = references(snapshot.state);
  const data = strToU8(JSON.stringify(snapshot));
  requireValue(data.length <= maxState && refs.length <= maxImages);
  const manifest = {format:'griff-operacional',schema:1,createdAt:new Date().toISOString(),stateHash:await sha(data),images:[]};
  const files = {'state.json':data};
  let size = data.length;
  for (const [i,ref] of refs.entries()) {
    onProgress(i+1,refs.length);
    const bytes = await loadImage(ref);
    requireValue(bytes instanceof Uint8Array && bytes.length > 0 && bytes.length <= maxImage);
    size += bytes.length;
    requireValue(size <= maxArchive);
    const path = 'images/foto-' + (i+1) + '.' + imageType(bytes);
    files[path] = [bytes,{level:0}];
    // The snapshot contains the original references. Indices avoid duplicating embedded image data.
    manifest.images.push({path,hash:await sha(bytes)});
  }
  files['manifest.json'] = strToU8(JSON.stringify(manifest));
  const bytes = zipSync(files,{level:3});
  requireValue(bytes.length <= maxArchive);
  return bytes;
}
export async function readBackup(bytes) {
  requireValue(bytes.length > 0 && bytes.length <= maxArchive);
  let size = 0;
  const names = new Set();
  const files = unzipSync(bytes,{filter(entry) {
    const image = /^images\/foto-[1-9][0-9]*\.(jpg|png|webp)$/.test(entry.name);
    const limit = image ? maxImage : entry.name === 'manifest.json' ? MB : entry.name === 'state.json' ? maxState : 0;
    size += entry.originalSize;
    requireValue(limit && entry.originalSize > 0 && entry.originalSize <= limit && size <= maxArchive + MB &&
      names.size < maxImages + 2 && !names.has(entry.name));
    names.add(entry.name);
    return true;
  }});
  requireValue(files['state.json'] && files['manifest.json']);
  const manifest = JSON.parse(strFromU8(files['manifest.json']));
  requireValue(manifest.format === 'griff-operacional' && manifest.schema === 1 && Array.isArray(manifest.images) && await sha(files['state.json']) === manifest.stateHash);
  const snapshot = JSON.parse(strFromU8(files['state.json']));
  assertSnapshot(snapshot);
  const refs = references(snapshot.state);
  requireValue(manifest.images.length === refs.length && names.size === refs.length+2);
  const mapped = new Map();
  for (const [i,record] of manifest.images.entries()) {
    const body = files[record.path];
    requireValue(body && record.path === 'images/foto-'+(i+1)+'.'+imageType(body) && await sha(body) === record.hash);
    mapped.set(refs[i],record.path);
  }
  const restored = structuredClone(snapshot);
  for (const product of restored.state.products) product.images = pictureList(product).map(ref=>mapped.get(ref));
  for (const media of restored.state.media) media.url = mapped.get(media.url);
  for (const banner of restored.state.banners || []) if (banner.image) banner.image = mapped.get(banner.image);
  return {snapshot,restored,manifest,files,mapped};
}
export async function downloadImage(ref, projectUrl, baseUrl) {
  const kind = safeImageSource(ref,projectUrl);
  const url = kind === 'static' ? new URL(ref,baseUrl).href : ref;
  const response = await fetch(url,{credentials:'omit',redirect:'error',signal:AbortSignal.timeout(30000)});
  if (!response.ok) throw new Error('Não foi possível copiar uma foto da loja (HTTP '+response.status+'). Verifique a biblioteca e tente novamente.');
  const bytes = new Uint8Array(await response.arrayBuffer());
  requireValue(bytes.length <= maxImage);
  return bytes;
}
