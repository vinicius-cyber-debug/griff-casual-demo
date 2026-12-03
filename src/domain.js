import { reviewWhatsAppRequest, replayWhatsAppConversion } from './whatsapp-requests.js';
import { stockBalances } from './operations.js';
import { products as referenceProducts } from './shop.js';
import { BusinessError } from './errors.js';
import {defaultInstagram, normalizeCheckoutSetting, normalizeInstagramProfile} from './settings.js';
import { normalizeMeasurements } from './productGuide.js';
import { financialReport } from './financial.js';
import { applyShiftCommand, postShiftSale, demoOperator } from './cashShifts.js';
export { BusinessError } from './errors.js';
import { applyCommerceCommand, businessDay, ensureCommerceState, effectiveProduct } from './commerce.js';

const fail = message => { throw new BusinessError(message); };
const clean = (value, limit = 200) => String(value ?? '').trim().slice(0, limit);
const requireText = (value, label, max = 200) => clean(value, max) || fail(`Informe ${label}.`);
const integer = (value, label, min = 0, max = 100000000) => Number.isSafeInteger(value) && value >= min && value <= max ? value : fail(`${label}: valor inválido.`);
const today = () => new Date().toISOString().slice(0, 10);
export function toCents(value) { const text = String(value ?? '').trim().replace(',', '.'); if (!/^\d{1,8}(\.\d{1,2})?$/.test(text)) fail('Informe um valor monetário válido.'); return Math.round(Number(text) * 100); }
export const dateLabel = value => new Intl.DateTimeFormat('pt-BR', { day: '2-digit', month: 'short', timeZone: 'America/Manaus' }).format(new Date(value.length === 10 ? `${value}T12:00:00Z` : value));
export const statusLabels = { pending: 'Pendente', preparing: 'Em preparação', shipped: 'Enviado', delivered: 'Entregue', canceled: 'Cancelado', returned: 'Devolvido', paid: 'Pago', refunded: 'Estornado', active: 'Ativo', draft: 'Rascunho', archived: 'Arquivado' };
export const paymentLabels = { pix: 'Pix', cash: 'Dinheiro', card: 'Cartão', transfer: 'Transferência', other: 'Outro' };
export function emptyState() { return { schema: 1, promotions: [], suppliers: [], purchases: [], campaigns: [], banners: [], products: [], categories: ['Camisetas', 'Moletons', 'Calças', 'Jaquetas', 'Acessórios'], customers: [], orders: [], coupons: [], expenses: [], media: [], movements: [], activity: [], appliedCommands: [], sequence: 1000, settings: { name: 'Griff Casual', email: '', phone: '', instagram: defaultInstagram, address: '', currency: 'BRL', lowStock: 3 } }; }
export function seedProducts() { return referenceProducts.map((p, index) => ({ ...p, sku: `GRF-${String(index + 1).padStart(3, '0')}`, cost: Math.round(p.price * .45), compareAt: 0, status: 'active', category: p.category, images: [`images/${p.image}.jpg`], createdAt: new Date().toISOString(), updatedAt: new Date().toISOString(), variants: p.sizes.map((size, i) => ({ id: `${p.id}-${i}`, size, color: p.id.includes('white') || p.id === 'cap' ? 'Branco' : p.id === 'hoodie' ? 'Cinza' : p.id === 'cargo' ? 'Cáqui' : p.id === 'jacket' ? 'Oliva' : 'Preto', sku: `GRF-${index + 1}-${i + 1}`, stock: index === 0 && i === 0 ? 2 : 8 + i * 2 })) })); }
const validDate = value => /^\d{4}-\d{2}-\d{2}$/.test(value ?? '') && !Number.isNaN(Date.parse(`${value}T12:00:00Z`)) ? value : fail('Informe uma data válida.');
function imagePath(value, demo) { const image = clean(value, 1800000); if (/^(images\/[a-zA-Z0-9_.-]+\.(jpg|png|webp)|https:\/\/[a-z0-9-]+\.supabase\.co\/storage\/v1\/object\/public\/griff-products\/[a-zA-Z0-9-]+\.(jpg|png|webp))$/.test(image) || (demo && /^data:image\/(jpeg|png|webp);base64,[a-zA-Z0-9+/=]+$/.test(image))) return image; fail('Imagem inválida. Use o envio de imagens do painel.'); }
function customerPayload(input) { const email = clean(input.email, 180); if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('E-mail inválido.'); return { name: requireText(input.name, 'o nome do cliente', 100), email, phone: clean(input.phone, 30), address: clean(input.address, 500), notes: clean(input.notes, 1000) }; }
function availableProduct(state, id) { return state.products.find(p => p.id === id) || fail('Produto não encontrado.'); }
function logMovement(state, product, variant, delta, reason, at, actor) { state.movements.unshift({ id: crypto.randomUUID(), productId: product.id, productName: product.name, variantId: variant.id, variant: `${variant.color} / ${variant.size}`, delta, after: variant.stock, reason, at, actor }); state.movements = state.movements.slice(0, 2000); }
function restoreStock(state, order, reason, at, actor) { if (order.stockRestored) return; for (const line of order.items) { const product = state.products.find(p => p.id === line.productId); const variant = product?.variants.find(v => v.id === line.variantId); if (!variant) fail('Uma variação do pedido não existe mais. Restaure o cadastro antes de cancelar.'); variant.stock += line.qty; logMovement(state, product, variant, line.qty, `${reason} · ${order.number}`, at, actor); } order.stockRestored = true; }
export function orderQuote(state, input, now = new Date()) {
  if (!Array.isArray(input.items) || !input.items.length || input.items.length > 100) fail('Adicione pelo menos um item ao pedido.');
  const items = [];
  for (const row of input.items) { const product = effectiveProduct(availableProduct(state, row.productId), state.promotions || [], now); if (product.status !== 'active') fail(`${product.name} não está disponível para venda.`); const variant = product.variants.find(v => v.id === row.variantId) || fail('Escolha uma variação válida.'); const qty = integer(row.qty, 'Quantidade', 1, 999); const duplicate = items.find(i => i.productId === product.id && i.variantId === variant.id); if (duplicate) duplicate.qty += qty; else items.push({ productId: product.id, variantId: variant.id, name: product.name, size: variant.size, color: variant.color, sku: variant.sku, qty, unitPrice: product.price, unitCost: product.cost }); }
  for (const item of items) { const p = availableProduct(state, item.productId); const v = p.variants.find(v => v.id === item.variantId); if (item.qty > v.stock) fail(`Estoque insuficiente: ${p.name}, ${v.color}/${v.size}. Disponível: ${v.stock}.`); }
  const subtotal = items.reduce((n, i) => n + i.qty * i.unitPrice, 0);
  let discount = 0; let coupon = null;
  const code = clean(input.coupon, 40).toUpperCase();
  if (code) { coupon = state.coupons.find(c => c.code === code && c.active) || fail('Cupom inválido ou inativo.'); if (coupon.expires && coupon.expires < businessDay(now)) fail('Este cupom expirou.'); if (subtotal < coupon.minimum) fail('O pedido não atingiu o valor mínimo do cupom.'); if (coupon.limit && state.orders.filter(o => o.coupon === code && !['canceled', 'returned'].includes(o.status)).length >= coupon.limit) fail('O limite de uso deste cupom foi atingido.'); discount = coupon.type === 'percent' ? Math.round(subtotal * coupon.value / 100) : Math.min(subtotal, coupon.value); }
  const shipping = integer(input.shipping ?? 0, 'Frete', 0, 10000000);
  return { items, subtotal, discount, shipping, total: subtotal - discount + shipping, coupon: code || null, cost: items.reduce((n, i) => n + i.qty * i.unitCost, 0) };
}
export function applyCommand(previous, command, options = {}) {
  if (!command || typeof command.type !== 'string') fail('Operação inválida.');
  if (!command.id || !/^[a-zA-Z0-9-]{8,80}$/.test(command.id)) fail('Identificador da operação inválido.');
  if (replayWhatsAppConversion(previous,command) || previous.appliedCommands.includes(command.id)) return previous;
  const state = ensureCommerceState(structuredClone(previous)); const data = command.data ?? {}; const actor = clean(options.actor || 'Administrador', 180); const at = (options.now || new Date()).toISOString(); let description = '';
  const operatorId = options.operatorId || (options.demo ? demoOperator : null);
  switch (command.type) {
    case 'shifts.open': case 'shifts.move': case 'shifts.close': {
      description = applyShiftCommand(state, command.type, data, {operatorId, actor, at});
      if (!description) return previous;
      break;
    }
    case 'products.save': {
      const old = data.id ? state.products.find(p => p.id === data.id) : null; if (data.id && !old) fail('Produto não encontrado.');
      if (old && data.expectedUpdatedAt && old.updatedAt !== data.expectedUpdatedAt) fail('Este cadastro foi alterado em outra sessão. Feche e abra a edição novamente para revisar os dados atuais.');
      if (old && Array.isArray(data.expectedStock) && data.expectedStock.some(v => old.variants.find(current => current.id === v.id)?.stock !== v.stock)) fail('O estoque mudou enquanto esta edição estava aberta. Feche e abra a roupa novamente antes de salvar.');
      const sku = requireText(data.sku, 'o código SKU', 60).toUpperCase(); if (state.products.some(p => p.id !== data.id && p.sku === sku)) fail('Já existe um produto com este SKU.');
      if (!state.categories.includes(data.category)) fail('Escolha uma categoria cadastrada.');
      if (!['active', 'draft', 'archived'].includes(data.status)) fail('Status inválido.');
      if (!Array.isArray(data.variants) || !data.variants.length || data.variants.length > 100) fail('Cadastre de 1 a 100 variações.');
      const ids = new Set(); const combinations = new Set();
      const variants = data.variants.map((v, i) => { const variantId = old?.variants.some(x => x.id === v.id) ? v.id : crypto.randomUUID(); if (ids.has(variantId)) fail('Variação repetida.'); ids.add(variantId); const size = requireText(v.size, 'o tamanho', 20); const color = requireText(v.color, 'a cor', 40); const combination = `${size.toLowerCase()}|${color.toLowerCase()}`; if (combinations.has(combination)) fail('Não repita a mesma combinação de tamanho e cor.'); combinations.add(combination); const variantSku = requireText(v.sku || `${sku}-${i + 1}`, 'o SKU da variação', 80).toUpperCase(); if (state.products.some(p => p.id !== data.id && p.variants.some(x => x.sku === variantSku))) fail('SKU de variação já cadastrado.'); return { id: variantId, size, color, sku: variantSku, stock: integer(v.stock, 'Estoque', 0, 100000) }; });
      if (new Set(variants.map(v => v.sku)).size !== variants.length) fail('Os SKUs das variações devem ser diferentes.');
      if (old) for (const v of old.variants) if (!variants.some(x => x.id === v.id) && (v.stock || state.orders.some(o => o.items.some(i => i.variantId === v.id)))) fail('Uma variação com estoque ou histórico de venda não pode ser removida. Mantenha-a com estoque zero.');
      if (old) for (const v of variants) { const prior = old.variants.find(x => x.id === v.id); if (prior && (prior.size !== v.size || prior.color !== v.color) && state.orders.some(o => o.items.some(i => i.variantId === v.id))) fail('Uma variação com histórico de venda não pode mudar de tamanho ou cor. Cadastre uma nova variação.'); }
      if (old) for (const v of old.variants) { const next=variants.find(x=>x.id===v.id); if ((!next || next.size!==v.size || next.color!==v.color) && state.purchases.some(p=>p.status==='ordered'&&p.items.some(i=>i.productId===old.id&&i.variantId===v.id))) fail('Esta variação faz parte de uma compra em aberto. Receba ou cancele a compra antes de alterar a variação.'); }
      const images = Array.isArray(data.images) ? data.images.slice(0, 5).map(v => imagePath(v, options.demo)) : [];
      const price = integer(data.price, 'Preço', 1); const compareAt = integer(data.compareAt ?? 0, 'Preço anterior'); if (compareAt && compareAt <= price) fail('O preço anterior deve ser maior que o preço de venda.');
      const sizes = [...new Set(variants.map(v => v.size))];
      const records = data.measurements === undefined ? (old?.measurements || []).filter(row => sizes.includes(row.size)) : data.measurements;
      const measurements = normalizeMeasurements(records, sizes);
      const product = { id: old?.id || crypto.randomUUID(), name: requireText(data.name, 'o nome da roupa', 140), sku, category: data.category, collection: clean(data.collection, 60) || 'Griff Casual', description: clean(data.description, 3000), price, cost: integer(data.cost ?? 0, 'Custo'), compareAt, status: data.status, badge: clean(data.badge, 25), images, variants, sizes, measurements, colors: old?.colors || ['#242824'], alt: clean(data.alt, 200) || clean(data.name, 140), createdAt: old?.createdAt || at, updatedAt: at };
      if (product.status === 'active' && !images.length) fail('Adicione pelo menos uma imagem para publicar a roupa.');
      for (const v of variants) { const before = old?.variants.find(x => x.id === v.id)?.stock || 0; if (v.stock !== before) logMovement(state, product, v, v.stock - before, old ? 'Ajuste no cadastro' : 'Estoque inicial', at, actor); }
      if (old) state.products[state.products.findIndex(p => p.id === old.id)] = product; else state.products.unshift(product);
      description = `${old ? 'Atualizou' : 'Cadastrou'} a roupa ${product.name}`; break;
    }
    case 'products.archive': { const p = availableProduct(state, data.id); p.status = 'archived'; p.updatedAt = at; description = `Arquivou ${p.name}`; break; }
    case 'inventory.adjust': { const p = availableProduct(state, data.productId); const v = p.variants.find(v => v.id === data.variantId) || fail('Variação não encontrada.'); const delta = integer(data.delta, 'Ajuste', -100000, 100000); if (!delta || v.stock + delta < 0) fail('O ajuste não pode zerar a movimentação nem deixar o estoque negativo.'); const reason = requireText(data.reason, 'o motivo do ajuste', 200); v.stock += delta; logMovement(state, p, v, delta, reason, at, actor); description = `Ajustou o estoque de ${p.name} (${v.color}/${v.size})`; break; }
    case 'categories.save': { const name = requireText(data.name, 'o nome da categoria', 60); if (state.categories.some(c => c.toLowerCase() === name.toLowerCase() && c !== data.old)) fail('Categoria já cadastrada.'); if (data.old) { if (!state.categories.includes(data.old)) fail('Categoria não encontrada.'); state.categories = state.categories.map(c => c === data.old ? name : c); state.products.forEach(p => { if (p.category === data.old) p.category = name; }); } else state.categories.push(name); description = `Salvou a categoria ${name}`; break; }
    case 'categories.delete': { if (state.products.some(p => p.category === data.name)) fail('Esta categoria tem produtos. Altere a categoria deles antes de removê-la.'); state.categories = state.categories.filter(c => c !== data.name); description = `Removeu a categoria ${data.name}`; break; }
    case 'customers.save': { const payload = customerPayload(data); const old = state.customers.find(c => c.id === data.id); const customer = { ...old, ...payload, id: old?.id || crypto.randomUUID(), createdAt: old?.createdAt || at }; if (old) state.customers[state.customers.findIndex(c => c.id === old.id)] = customer; else state.customers.unshift(customer); description = `Salvou o cliente ${customer.name}`; break; }
    case 'orders.create':
    case 'pos.checkout': {
      const pos = command.type === 'pos.checkout';
      if (pos) {
        if (typeof data.reference !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(data.reference)) fail('Identificador da venda inválido.');
        if (state.orders.some(o => o.posReference === data.reference)) return previous;
        if (data.confirmReceived !== true) fail('Confirme o recebimento do pagamento para concluir a venda presencial.');
        if (data.shipping !== 0) fail('A venda presencial não inclui frete.');
      }
      const ticket = !pos ? reviewWhatsAppRequest(state,data,at) : null;
      const quote = orderQuote(state, data, new Date(at)); const customer = data.customerId ? state.customers.find(c => c.id === data.customerId) || fail('Cliente não encontrado.') : { ...customerPayload(data.customer || {}), id: null };
      if (pos || data.paid || ticket) {
        if (!Number.isSafeInteger(data.expectedTotal)) fail('Confira o total a receber antes de registrar o pagamento. Se necessário, atualize o painel.');
        if (data.expectedTotal !== quote.total) fail('O total mudou. Confira os itens, o desconto e o frete antes de confirmar o recebimento.');
      }
      const receivedAmount = pos && data.method === 'cash' ? integer(data.receivedAmount, 'Valor recebido') : quote.total;
      if (pos && receivedAmount < quote.total) fail('O valor recebido em dinheiro é menor que o total da venda.');
      if (!customer.id && data.saveCustomer === true) { customer.id = crypto.randomUUID(); customer.createdAt = at; state.customers.unshift(structuredClone(customer)); }
      if (!Object.keys(paymentLabels).includes(data.method || 'pix')) fail('Forma de pagamento inválida.');
      const order = { ...quote, id: crypto.randomUUID(), number: `GRF-${++state.sequence}`, customer: structuredClone(customer), status: 'pending', payment: data.paid ? 'paid' : 'pending', method: data.method || 'pix', createdAt: at, updatedAt: at, paidAt: data.paid ? at : null, channel: clean(data.channel, 30) || 'manual', notes: clean(data.notes, 2000), tracking: '', stockRestored: false, events: [{ at, actor, text: 'Pedido cadastrado; estoque reservado.' }] };
      if (ticket) {
        order.channel = 'WhatsApp'; order.whatsappReference = ticket.reference; order.whatsappSubmissionId = ticket.key;
        order.whatsappReview = {customerId:data.customerId || null,saveCustomer:!data.customerId && data.saveCustomer === true,paid:Boolean(data.paid),notes:order.notes};
        ticket.orderId = order.id;
        order.events[0].text = 'Solicitação ' + ticket.reference + ' convertida em pedido. Estoque reservado.';
      }
      if (pos) {
        Object.assign(order, {status:'delivered',payment:'paid',paidAt:at,channel:'presencial',posReference:data.reference,receivedAmount,change:receivedAmount-quote.total});
        postShiftSale(state, operatorId, data.shiftId, order);
        order.events = [{at,actor,text:'Venda presencial concluída. Recebimento confirmado manualmente pelo operador; peças entregues.'}];
      }
      for (const item of order.items) { const p = availableProduct(state, item.productId); const v = p.variants.find(v => v.id === item.variantId); v.stock -= item.qty; logMovement(state, p, v, -item.qty, `${pos ? 'Venda presencial' : 'Reserva'} · ${order.number}`, at, actor); }
      state.orders.unshift(order); description = pos ? `Concluiu a venda presencial ${order.number}` : `Cadastrou o pedido ${order.number}`; break;
    }
    case 'orders.update': {
      const order = state.orders.find(o => o.id === data.id) || fail('Pedido não encontrado.'); const changes = [];
      if (data.markPaid) { if (order.payment !== 'pending' || ['canceled', 'returned'].includes(order.status)) fail('Este pedido não pode receber pagamento.'); order.payment = 'paid'; order.paidAt = at; changes.push('Pagamento registrado manualmente.'); }
      if (data.status && data.status !== order.status) { const next = { pending: ['preparing', 'canceled'], preparing: ['shipped', 'delivered', 'canceled'], shipped: ['delivered'], delivered: [], canceled: [], returned: [] }; if (!next[order.status].includes(data.status)) fail('Esta mudança de status não é permitida.'); if (['shipped', 'delivered'].includes(data.status) && order.payment !== 'paid') fail('Registre o pagamento antes de enviar ou entregar.'); if (data.status === 'canceled') { if (order.payment === 'paid') fail('Para cancelar um pedido pago, registre primeiro a devolução/estorno.'); restoreStock(state, order, 'Cancelamento', at, actor); } if (data.status === 'shipped') {
        order.shippedAt = at;
        order.shippedBy = actor;
      }
      order.status = data.status; changes.push(`Status: ${statusLabels[data.status]}.`); }
      if (typeof data.tracking === 'string') order.tracking = clean(data.tracking, 150);
      if (typeof data.notes === 'string') order.notes = clean(data.notes, 2000);
      order.updatedAt = at; order.events.unshift({ at, actor, text: changes.join(' ') || 'Observações/rastreio atualizados.' }); description = `Atualizou o pedido ${order.number}`; break;
    }
    case 'orders.refund': { const order = state.orders.find(o => o.id === data.id) || fail('Pedido não encontrado.'); if (order.payment !== 'paid') fail('Somente pedidos pagos podem receber registro de estorno.'); const reason = requireText(data.reason, 'o motivo do estorno', 500); if (data.restock !== undefined && typeof data.restock !== 'boolean') fail('Informe se as peças retornam ao estoque.'); if (data.restock) restoreStock(state, order, 'Devolução', at, actor); order.stockRestored = data.restock === true; order.payment = 'refunded'; order.status = ['shipped', 'delivered'].includes(order.status) ? 'returned' : 'canceled'; order.updatedAt = at; order.refundedAt = at; order.events.unshift({ at, actor, text: `Estorno registrado manualmente: ${reason}. Estoque ${data.restock ? 'reposto' : 'não reposto'}.` }); description = `Registrou estorno do pedido ${order.number}`; break; }
    case 'coupons.save': { const code = requireText(data.code, 'o código do cupom', 40).toUpperCase(); if (!/^[A-Z0-9_-]{3,40}$/.test(code)) fail('Use de 3 a 40 letras, números, hífen ou sublinhado no cupom.'); if (state.coupons.some(c => c.id !== data.id && c.code === code)) fail('Este código de cupom já existe.'); if (!['percent', 'fixed'].includes(data.type)) fail('Tipo de cupom inválido.'); const old = state.coupons.find(c => c.id === data.id); const coupon = { id: old?.id || crypto.randomUUID(), code, type: data.type, value: integer(data.value, 'Desconto', 1, data.type === 'percent' ? 100 : 100000000), minimum: integer(data.minimum || 0, 'Compra mínima'), expires: data.expires ? validDate(data.expires) : '', limit: integer(data.limit || 0, 'Limite de uso', 0, 100000), active: !!data.active }; if (old) state.coupons[state.coupons.findIndex(c => c.id === old.id)] = coupon; else state.coupons.unshift(coupon); description = `Salvou o cupom ${code}`; break; }
    case 'expenses.save': { const expense = { id: data.id && state.expenses.some(e => e.id === data.id) ? data.id : crypto.randomUUID(), description: requireText(data.description, 'a descrição da despesa', 160), category: requireText(data.category, 'a categoria da despesa', 60), amount: integer(data.amount, 'Despesa', 1), date: validDate(data.date) }; const index = state.expenses.findIndex(e => e.id === expense.id); if (index < 0) state.expenses.unshift(expense); else state.expenses[index] = expense; description = `Salvou a despesa ${expense.description}`; break; }
    case 'expenses.delete': { state.expenses = state.expenses.filter(e => e.id !== data.id); description = 'Removeu uma despesa'; break; }
    case 'settings.save': {
      const settings = state.settings;
      if (Object.hasOwn(data,'name')) settings.name = requireText(data.name, 'o nome da loja', 100);
      if (Object.hasOwn(data,'email')) {
        const email = clean(data.email,180);
        if (email && !/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(email)) fail('E-mail inválido.');
        settings.email = email;
      }
      if (Object.hasOwn(data,'phone')) settings.phone = clean(data.phone,30);
      if (Object.hasOwn(data,'address')) settings.address = clean(data.address,500);
      if (Object.hasOwn(data,'instagram') && data.instagram !== settings.instagram) {
        const instagram = data.instagram === null ? '' : normalizeInstagramProfile(data.instagram);
        if (instagram === null) fail('Informe o @usuário ou o link do perfil no Instagram.');
        // An old empty string selected the original profile. Null records an explicit pause.
        settings.instagram = instagram || null;
      }
      if (Object.hasOwn(data,'checkoutWhatsApp')) {
        const number = normalizeCheckoutSetting(data.checkoutWhatsApp);
        if (number === null) fail('Informe o WhatsApp com DDD ou use + e o código do país.');
        settings.checkoutWhatsApp = number;
      }
      if (Object.hasOwn(data,'lowStock')) settings.lowStock = integer(data.lowStock, 'Alerta de estoque', 0, 1000);
      description = 'Atualizou as configurações da loja';
      break;
    }
    case 'media.add': { if (!Array.isArray(data.media) || data.media.length > 5) fail('Envie até 5 imagens por vez.'); for (const item of data.media) { const url = imagePath(item.url, options.demo); if (!state.media.some(m => m.url === url)) state.media.unshift({ id: crypto.randomUUID(), url, name: clean(item.name, 100) || 'Imagem', createdAt: at }); } description = 'Adicionou imagens à biblioteca'; break; }
    case 'catalog.seed': { if (state.products.length) fail('O catálogo de exemplo só pode ser importado quando não há produtos.'); state.products = seedProducts(); description = 'Importou o catálogo ilustrativo'; break; }
    default: {description = applyCommerceCommand(state,command.type,data,{at,actor,demo:options.demo,imagePath,logMovement});if(description === undefined)fail('Operação não reconhecida.');}
  }
  state.appliedCommands = [...state.appliedCommands.slice(-199), command.id];
  state.activity.unshift({ id: crypto.randomUUID(), at, actor, description }); state.activity = state.activity.slice(0, 500);
  if (state.orders.length > 5000 || state.products.length > 1000) fail('Limite desta versão atingido. Exporte os dados e solicite a ampliação do banco.');
  return state;
}
export function demoState() {
  let state = emptyState(); state.products = seedProducts();
  for (let i = 0; i < 12; i++) { const date = new Date(); date.setDate(date.getDate() - (i % 9)); date.setHours(10 + (i % 8), 20); const product = state.products[i % state.products.length]; state = applyCommand(state, { id: crypto.randomUUID(), type: 'orders.create', data: { items: [{ productId: product.id, variantId: product.variants[(i + 1) % product.variants.length].id, qty: i % 3 === 0 ? 2 : 1 }], customer: { name: `Cliente demonstração ${String(i + 1).padStart(2, '0')}`, phone: '', email: '', address: 'Endereço fictício' }, paid: i < 9, expectedTotal: product.price * (i % 3 === 0 ? 2 : 1), method: i % 3 ? 'pix' : 'card', channel: 'Demonstração' } }, { demo: true, now: date, actor: 'Dados de exemplo' }); const order = state.orders[0]; if (i < 3) order.status = 'delivered'; else if (i < 6) order.status = 'preparing'; }
  state.coupons = [{ id: crypto.randomUUID(), code: 'GRIFF10', type: 'percent', value: 10, minimum: 10000, limit: 50, active: true, expires: '' }];
  state.expenses = [{ id: crypto.randomUUID(), description: 'Embalagens — exemplo', category: 'Embalagens', amount: 8500, date: today() }];
  return state;
}
export function report(state, days = 30, now = new Date(), month = '') {
  const totals = financialReport(state, days, now, month);
  const stock = stockBalances(state);
  const pending = state.orders.filter(order => !['delivered', 'canceled', 'returned'].includes(order.status));
  return { ...totals, ...stock, pending };
}
export function csv(rows) { return '\ufeff' + rows.map(row => row.map(value => { let cell = String(value ?? ''); if (typeof value !== 'number' && /^[=+@\-\t\r]/.test(cell)) cell = `'${cell}`; return `"${cell.replaceAll('"', '""')}"`; }).join(';')).join('\r\n'); }
export const productImage = product => product?.images?.[0] || (product?.image ? `images/${product.image}.jpg` : 'images/griff-original.jpg');
