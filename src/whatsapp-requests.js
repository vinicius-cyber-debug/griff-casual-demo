import { BusinessError } from './errors.js';

import {normalizeWhatsAppPhone} from './checkout.js';

const hour = 3600000;
const lifetime = 7 * 24 * hour;
const uuid = /^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/i;
function reject(message, status = 400) {
  const error = new BusinessError(message); error.status = status; throw error;
}
function textField(value, limit) {
  if (value === undefined) return '';
  if (typeof value !== 'string' || value.length > limit) reject('Revise os dados da solicitação.');
  return value.replace(/[\u0000-\u001f\u007f]+/g, ' ').trim();
}

export function requestIdentity(input) {
  if (!input || typeof input.key !== 'string' || !uuid.test(input.key)) reject('Atualize a página para identificar a solicitação.');
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 30) reject('Inclua entre 1 e 30 variações na solicitação.');
  const seen = new Set();
  const items = input.items.map(item => {
    const productId = textField(item?.productId, 100), variantId = textField(item?.variantId, 100);
    const pair = JSON.stringify([productId,variantId]);
    if (!productId || !variantId || seen.has(pair) || !Number.isInteger(item.qty) || item.qty < 1 || item.qty > 10 ||
      !Number.isSafeInteger(item.unitPrice) || item.unitPrice < 1) reject('Confira as peças e quantidades na sacola.');
    seen.add(pair);
    return {productId,variantId,qty:item.qty,unitPrice:item.unitPrice};
  });
  const delivery = input.delivery || '';
  if (!['','pickup','delivery'].includes(delivery)) reject('Escolha uma opção de recebimento válida.');
  const recipient = input.recipient === undefined ? undefined : normalizeWhatsAppPhone(textField(input.recipient,30));
  if (recipient === '') reject('Atualize a vitrine para conferir o WhatsApp da loja.',409);
  return {key:input.key.toLowerCase(), items, delivery, customerName:textField(input.customerName,80), notes:textField(input.notes,500), recipient};
}

function sameIntent(saved, input) {
  if (saved.customerName !== input.customerName || saved.notes !== input.notes || saved.delivery !== input.delivery || saved.items.length !== input.items.length) return false;
  return input.items.every((line,index) => ['productId','variantId','qty','unitPrice'].every(k => saved.items[index][k] === line[k]));
}
export function openWhatsAppRequests(state, now = Date.now()) {
  return (state.whatsappRequests || []).filter(x => !x.orderId && Date.parse(x.expiresAt) > now);
}
export function acceptWhatsAppRequest(state, input, originKey, quoteOrder, now = new Date()) {
  if (state.settings?.checkoutWhatsApp === '') reject('A loja pausou os pedidos pelo WhatsApp. Atualize a vitrine.',409);
  const intent = requestIdentity(input);
  if (state.settings?.checkoutWhatsApp && intent.recipient !== normalizeWhatsAppPhone(state.settings.checkoutWhatsApp)) {
    reject('O WhatsApp da loja mudou. Confira o número atualizado e tente novamente.',409);
  }
  const at = now.getTime();
  const retained = (state.whatsappRequests || []).filter(x => Date.parse(x.expiresAt) > at);
  const existing = retained.find(x => x.key === intent.key);
  if (existing) {
    if (!sameIntent(existing,intent)) reject('A solicitação mudou. Revise sua sacola e tente novamente.',409);
    return {state,reference:existing.reference};
  }
  const previous = state.orders.find(x => x.whatsappSubmissionId === intent.key);
  if (previous) return {state,reference:previous.whatsappReference};
  const recent = retained.filter(x => Date.parse(x.createdAt) > at-hour);
  if (recent.length >= 120 || recent.filter(x => x.originKey === originKey).length >= 8 || retained.filter(x=>!x.orderId).length >= 200) {
    reject('Muitas solicitações recentes. Tente mais tarde ou fale diretamente com a Griff.',429);
  }
  if (intent.items.some(line => !state.products.some(p => p.id === line.productId && p.status === 'active' && p.variants.some(v => v.id === line.variantId)))) {
    reject('Uma peça ou variação está indisponível. Atualize a vitrine e confira a sacola.',409);
  }
  const quote = quoteOrder(state,{items:intent.items},now);
  if (quote.items.some((item,i) => item.unitPrice !== intent.items[i].unitPrice)) reject('O preço mudou. Atualize a vitrine e confira o subtotal.',409);
  const reference = 'WA-' + crypto.randomUUID().replaceAll('-','').slice(0,12).toUpperCase();
  if (retained.some(x=>x.reference===reference) || state.orders.some(x=>x.whatsappReference===reference)) reject('Tente registrar a solicitação novamente.',409);
  const items = quote.items.map(({productId,variantId,qty,name,color,size,unitPrice}) => ({productId,variantId,qty,name,color,size,unitPrice}));
  const ticket = {key:intent.key,customerName:intent.customerName,notes:intent.notes,delivery:intent.delivery,
    items,reference,originKey,subtotal:quote.subtotal,createdAt:now.toISOString(),expiresAt:new Date(at+lifetime).toISOString()};
  // Keep recently converted tickets for retry recovery and limiting submissions.
  const keep = retained.filter(x => !x.orderId || Date.parse(x.createdAt)>at-hour);
  return {reference, state:{...state, whatsappRequests:[ticket,...keep]}};
}

const cleanReviewField = (value,limit) => String(value ?? '').trim().slice(0,limit);

// Recreate only the decisions reviewed by the operator. Prices and stock have already been
// committed and are allowed to change after a successful conversion.
function conversionIntent(data) {
  if (!Array.isArray(data.items) || !data.items.length || data.items.length > 100) return null;
  const quantities = new Map();
  for (const row of data.items) {
    if (typeof row?.productId !== 'string' || typeof row?.variantId !== 'string' || !Number.isInteger(row.qty) || row.qty < 1 || row.qty > 999) return null;
    const key = JSON.stringify([row.productId,row.variantId]);
    quantities.set(key,(quantities.get(key) || 0)+row.qty);
  }
  const customerId = data.customerId || null;
  const customer = customerId ? null : [cleanReviewField(data.customer?.name,100),cleanReviewField(data.customer?.email,180),
    cleanReviewField(data.customer?.phone,30),cleanReviewField(data.customer?.address,500),cleanReviewField(data.customer?.notes,1000)];
  return JSON.stringify([Array.from(quantities.keys()).sort().map(key=>[key,quantities.get(key)]),customerId,customer,
    !customerId && data.saveCustomer === true, data.shipping ?? 0, cleanReviewField(data.coupon,40).toUpperCase(),
    data.method || 'pix', Boolean(data.paid), data.expectedTotal, cleanReviewField(data.notes,2000)]);
}

export function replayWhatsAppConversion(state,command) {
  const data = command.data;
  if (command.type !== 'orders.create' || !data?.whatsappReference) return false;
  const order = state.orders.find(o => o.whatsappReference === data.whatsappReference);
  if (!order) return false;
  const review = order.whatsappReview;
  if (review) {
    const incoming = conversionIntent(data);
    const saved = conversionIntent({...order,...review,expectedTotal:order.total});
    if (incoming && incoming === saved) return true;
  }
  reject('A solicitação já foi convertida no pedido '+order.number+'. Confira esse pedido antes de registrar alterações ou recebimentos.',409);
}

export function reviewWhatsAppRequest(state, data, at) {
  if (!data.whatsappReference) return null;
  const ticket = openWhatsAppRequests(state,Date.parse(at)).find(x => x.reference === data.whatsappReference);
  if (!ticket) reject('A solicitação expirou ou já foi atendida. Atualize os pedidos.');
  return ticket;
}
