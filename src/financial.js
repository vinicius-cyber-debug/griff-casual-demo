import { businessDay } from './commerce.js';

const DAY_MS = 86400000;

function financialPeriod(days, now, month) {
  const lastDay = businessDay(now);
  let end = new Date(lastDay + 'T12:00:00Z');
  let start = new Date(end);
  if (month) {
    start = new Date(month + '-01T12:00:00Z');
    end = new Date(Date.UTC(start.getUTCFullYear(), start.getUTCMonth() + 1, 0, 12));
  } else {
    start.setUTCDate(start.getUTCDate() - days + 1);
  }
  return { from: start.toISOString().slice(0, 10), until: end.toISOString().slice(0, 10), days: 1 + (end - start) / DAY_MS };
}

// Orders keep the historical amounts and dates. Notes, later edits and the current
// product cost never change a posting. Older records may only have a dated event.
function legacyEvent(order, prefix) {
  return order.events?.find(event => event.text?.startsWith(prefix));
}

export function financialReport(state, days, now, month) {
  const period = financialPeriod(days, now, month);
  const within = day => day >= period.from && day <= period.until;
  const entries = [];
  const paid = [];
  const incomplete = [];
  let received = 0, refunds = 0, grossCost = 0, reversedCost = 0, losses = 0, shipping = 0;

  for (const order of state.orders) {
    if (order.payment !== 'paid' && order.payment !== 'refunded') continue;
    const notes = [];
    const receiptDate = order.paidAt || legacyEvent(order, 'Pagamento registrado manualmente')?.at ||
      legacyEvent(order, 'Venda presencial concluída.')?.at || (order.posReference ? order.createdAt : null);
    const receiptDay = receiptDate && businessDay(receiptDate);
    const cost = order.cost ?? (order.items || []).reduce((sum, item) => sum + (item.unitCost || 0) * item.qty, 0);
    const freight = order.shipping || 0;
    if (!receiptDay) notes.push('data do recebimento');
    if (receiptDay && within(receiptDay)) {
      paid.push(order);
      received += order.total;
      grossCost += cost;
      shipping += freight;
      entries.push({ day: receiptDay, at: receiptDate, number: order.number, type: 'receipt', cash: order.total, cost, loss: 0, shipping: freight });
    }
    if (order.payment === 'refunded') {
      const event = (!order.refundedAt || typeof order.stockRestored !== 'boolean') && legacyEvent(order, 'Estorno registrado manualmente:');
      const date = order.refundedAt || event?.at;
      const day = date && businessDay(date);
      if (!day) notes.push('data do estorno');
      if (day && within(day)) {
        let restocked = order.stockRestored;
        if (typeof restocked !== 'boolean' && event?.text) {
          if (event.text.endsWith('Estoque reposto.')) restocked = true;
          if (event.text.endsWith('Estoque não reposto.')) restocked = false;
        }
        refunds += order.total;
        shipping -= freight;
        // If the historical stock decision is missing, preserve the original cost
        // pending review. A missing flag does not establish a returned or lost item.
        const reversal = typeof restocked === 'boolean' ? cost : 0;
        if (typeof restocked !== 'boolean') notes.push('destino das peças');
        reversedCost += reversal;
        entries.push({ day, at: date, number: order.number, type: 'refund', cash: -order.total, cost: -reversal, loss: 0, shipping: -freight });
        if (restocked === false && cost) {
          losses += cost;
          entries.push({ day, at: date, number: order.number, type: 'loss', cash: 0, cost: 0, loss: cost, shipping: 0 });
        }
      }
    }
    if (notes.length) incomplete.push({ number: order.number, fields: notes.join(', ') });
  }
  const expenses = state.expenses.filter(expense => within(expense.date)).reduce((sum, expense) => sum + expense.amount, 0);
  const revenue = received - refunds;
  const cost = grossCost - reversedCost;
  const profit = revenue - shipping - cost - losses - expenses;
  entries.sort((a, b) => b.at.localeCompare(a.at));
  return { period, entries, incomplete, paid, received, refunds, revenue, grossCost, reversedCost, cost, losses, shipping, expenses, profit,
    average: paid.length ? Math.round(received / paid.length) : 0 };
}
