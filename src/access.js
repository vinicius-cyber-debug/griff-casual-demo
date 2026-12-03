import { reservedByVariant } from './operations.js';
const managerTabs = ['overview', 'pdv', 'products', 'inventory', 'orders', 'customers',
  'promotions', 'stalled', 'purchases', 'marketing', 'banners', 'coupons', 'finance',
  'reports', 'media', 'settings'];

const managementCommands = new Set([
  'catalog.seed', 'products.save', 'products.archive', 'categories.save', 'categories.delete',
  'inventory.adjust', 'customers.save', 'orders.create', 'orders.update', 'orders.refund',
  'shifts.open', 'shifts.move', 'shifts.close', 'pos.checkout', 'coupons.save', 'expenses.save', 'expenses.delete', 'settings.save', 'media.add',
  'promotions.save', 'promotions.archive', 'suppliers.save', 'purchases.save', 'purchases.receive',
  'purchases.cancel', 'purchases.pay', 'campaigns.save', 'banners.save', 'banners.archive',
]);

export function allowedTabs(role) {
  if (role === 'gerencia') return [...managerTabs];
  if (role === 'caixa') return ['pdv'];
  if (role === 'estoque') return ['inventory'];
  return [];
}

export function canRun(role, commandType) {
  if (role === 'gerencia') return managementCommands.has(commandType);
  if (role === 'caixa') return ['pos.checkout','shifts.open','shifts.move','shifts.close'].includes(commandType);
  if (role === 'estoque') return commandType === 'inventory.adjust';
  return false;
}

function fields(record, keys) {
  return Object.fromEntries(keys.filter(key => Object.hasOwn(record, key)).map(key => [key, record[key]]));
}

function productForStaff(product, cashier) {
  const common = ['id', 'name', 'sku', 'category', 'status', 'images', 'image'];
  const detail = cashier ? [...common, 'price', 'compareAt'] : common;
  return {
    ...fields(product, detail),
    variants: product.variants.map(v => fields(v, ['id', 'sku', 'size', 'color', 'stock'])),
  };
}

function receiptForCashier(order) {
  return {
    ...fields(order, ['id', 'number', 'createdAt', 'posReference', 'method', 'payment', 'status',
      'subtotal', 'discount', 'total', 'coupon', 'receivedAmount', 'change', 'notes']),
    customer: { name: order.customer.name },
    items: order.items.map(i => fields(i, ['name', 'color', 'size', 'unitPrice', 'qty'])),
  };
}

function usableCoupons(state) {
  const uses = new Map();
  for (const order of state.orders) {
    if (order.coupon && !['canceled', 'returned'].includes(order.status)) {
      uses.set(order.coupon, (uses.get(order.coupon) || 0) + 1);
    }
  }
  // Sale limits are checked against all orders on the server. Project only
  // currently usable coupons so calculating a quote needs no other sales.
  return state.coupons.filter(c => c.active && (!c.limit || (uses.get(c.code) || 0) < c.limit))
    .map(c => fields(c, ['code', 'active', 'type', 'value', 'minimum', 'expires']));
}

export function projectSnapshot(snapshot, user, receiptReference) {
  if (user.role === 'gerencia') return { ...snapshot, role: user.role };
  if (!user.id || !['caixa', 'estoque'].includes(user.role)) throw new Error('Perfil de acesso inválido.');
  const state = snapshot.state;
  const cashier = user.role === 'caixa';
  const visible = state.products.filter(p => cashier ? p.status === 'active' : p.status !== 'archived');
  const result = {
    products: visible.map(p => productForStaff(p, cashier)), categories: state.categories,
    settings: fields(state.settings, cashier ? ['name'] : ['name', 'lowStock']),
    orders: [], customers: [], coupons: [], promotions: [], movements: [],
    expenses: [], purchases: [], suppliers: [], banners: [], campaigns: [], media: [], activity: [],
  };
  if (cashier) {
    result.cashShifts = (state.cashShifts || []).filter(shift => shift.operatorId === user.id);
    const receipt = state.orders.find(order => order.posReference && order.posOperatorId === user.id &&
      (!receiptReference || order.posReference === receiptReference));
    if (receipt) result.orders.push(receiptForCashier(receipt));
    result.customers = state.customers.map(c => fields(c, ['id', 'name']));
    result.coupons = usableCoupons(state);
    result.promotions = (state.promotions || []).filter(p => p.active)
      .map(p => fields(p, ['id', 'name', 'active', 'kind', 'value', 'productIds', 'start', 'end']));
  } else {
    result.archivedInventory = state.products.filter(p => p.status === 'archived').map(p => productForStaff(p, false));
    result.reservedUnits = reservedByVariant(state.orders);
    result.movements = state.movements.slice(0, 15)
      .map(m => fields(m, ['id', 'productName', 'variant', 'at', 'delta', 'reason', 'after']));
  }
  return { version: snapshot.version, role: user.role, state: result };
}
