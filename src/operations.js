const onPremises = new Set(['pending', 'preparing']);
const keyFor = (productId, variantId) => JSON.stringify([productId, variantId]);

export function matchesOrder(order, filter) {
  if (filter === 'to-pack') return order.payment === 'paid' && order.status === 'pending';
  if (filter === 'awaiting-payment') return order.payment === 'pending' && onPremises.has(order.status);
  if (filter === 'paid' || filter === 'refunded') return order.payment === filter;
  return filter === 'all' || order.status === filter;
}

export function reservedByVariant(orders) {
  const units = {};
  for (const order of orders) {
    if (!onPremises.has(order.status) || order.stockRestored) continue;
    for (const item of order.items) {
      const key = keyFor(item.productId,item.variantId);
      units[key] = (units[key] || 0) + item.qty;
    }
  }
  return units;
}

export function stockBalances(state) {
  const reservedUnits = state.reservedUnits ?? reservedByVariant(state.orders);
  const products = [...state.products, ...(state.archivedInventory || [])];
  const rows = products.flatMap(product => product.variants.map(variant => {
    const reserved = reservedUnits[keyFor(product.id,variant.id)] || 0;
    return { ...variant, product, reserved, physical: variant.stock + reserved,
      available: product.status === 'active' ? variant.stock : 0 };
  }));
  return {
    rows, low: rows.filter(v => v.product.status === 'active' && v.available <= state.settings.lowStock),
    physicalStock: rows.reduce((n,v) => n + v.physical, 0),
    totalStock: rows.reduce((n,v) => n + v.available, 0)
  };
}

export function listedStock(balances, filter, match) {
  const source = filter === 'low' ? balances.low : balances.rows;
  return source.filter(v => (filter === 'physical' || v.product.status === 'active') &&
    match([v.product.name,v.sku,v.size,v.color].join(' ')));
}
