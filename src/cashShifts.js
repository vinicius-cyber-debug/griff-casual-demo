import { BusinessError } from './errors.js';

export const paymentMethods = ['cash', 'pix', 'card'];
export const demoOperator = 'griff-demo-operator';
const zeros = () => ({cash:0, pix:0, card:0});
const reject = message => { throw new BusinessError(message); };
function amount(value) {
  if (!Number.isSafeInteger(value) || value < 0 || value > 999999999999) reject('Informe um valor válido em centavos.');
  return value;
}
function reference(value) {
  if (typeof value !== 'string' || !/^[a-zA-Z0-9-]{8,80}$/.test(value)) reject('Atualize o painel e confira a referência do turno.');
  return value;
}

export function activeShift(shifts, operatorId) {
  return shifts?.find(shift => shift.operatorId === operatorId && !shift.closedAt);
}

export function expectedAmounts(shift) {
  return {
    ...shift.sales,
    cash: shift.openingCash + shift.sales.cash + shift.movements.reduce((total, move) => total + move.delta, 0),
  };
}
function sameAmounts(left, right) {
  return paymentMethods.every(method => left?.[method] === right[method]);
}
function requireOpen(shifts, operatorId, id) {
  const shift = activeShift(shifts, operatorId);
  if (!shift || shift.id !== id) reject('Abra seu caixa ou atualize o PDV para confirmar o turno atual.');
  return shift;
}

export function postShiftSale(state, operatorId, shiftId, order) {
  const shift = requireOpen(state.cashShifts, operatorId, shiftId);
  if (!paymentMethods.includes(order.method)) reject('Selecione dinheiro, Pix ou cartão no PDV.');
  shift.sales[order.method] += order.total;
  shift.saleCount++;
  order.shiftId = shift.id;
  order.posOperatorId = operatorId;
}

export function applyShiftCommand(state, type, data, {operatorId, actor, at}) {
  if (!operatorId) reject('Entre para operar o caixa com sua conta.');
  const id = reference(data.shiftId);
  const shifts = state.cashShifts ||= [];
  const existing = shifts.find(shift => shift.id === id);
  if (type === 'shifts.open') {
    const openingCash = amount(data.openingCash);
    if (existing) {
      if (existing.operatorId === operatorId && existing.openingCash === openingCash) return null;
      reject('O turno já foi registrado. Confira o histórico.');
    }
    if (activeShift(shifts, operatorId)) reject('Feche o turno atual antes de abrir outro.');
    shifts.unshift({id, operatorId, operator:actor, openedAt:at, openingCash, sales:zeros(), saleCount:0, movements:[]});
    return 'Abriu o caixa do turno';
  }
  if (!existing || existing.operatorId !== operatorId) reject('Selecione seu próprio turno de caixa.');
  if (type === 'shifts.move') {
    const moveId = reference(data.reference);
    if (!['in','out'].includes(data.direction) || amount(data.amount) === 0) reject('Informe o tipo e um valor maior que zero.');
    const reason = typeof data.reason === 'string' ? data.reason.trim() : '';
    if (!reason || reason.length > 200) reject('Informe o motivo da movimentação em até 200 caracteres.');
    const delta = data.direction === 'in' ? data.amount : -data.amount;
    const previous = existing.movements.find(move => move.id === moveId);
    if (previous) {
      if (previous.reason === reason && previous.delta === delta) return null;
      reject('Uma movimentação com esta referência já foi registrada.');
    }
    requireOpen(shifts, operatorId, id);
    if (expectedAmounts(existing).cash + delta < 0) reject('A retirada excede o saldo esperado em dinheiro.');
    existing.movements.unshift({id:moveId, at, reason, delta});
    return delta > 0 ? 'Registrou suprimento de caixa' : 'Registrou retirada de caixa';
  }
  const counted = Object.fromEntries(paymentMethods.map(method => [method, amount(data.counted?.[method])]));
  if (existing.closedAt) {
    if (sameAmounts(counted,existing.counted)) return null;
    reject('Este caixa já foi fechado.');
  }
  const expected = expectedAmounts(existing);
  if (!sameAmounts(data.expected,expected)) reject('O saldo esperado mudou. Confira os recebimentos novamente antes de fechar.');
  existing.closedAt = at;
  existing.expected = expected;
  existing.counted = counted;
  existing.differences = Object.fromEntries(paymentMethods.map(method => [method, counted[method] - expected[method]]));
  return 'Conferiu e fechou o caixa do turno';
}
