export function storefrontCategories(products, configured = []) {
  const available = new Set(products.filter(p => p.status === 'active').map(p => p.category).filter(Boolean));
  return [...new Set([...configured.filter(category => available.has(category)), ...available])];
}

export function publicCatalog(state) {
  const products = state.products.filter(p => p.status === 'active').map(p => ({
    id: p.id, name: p.name, sku: p.sku, category: p.category, collection: p.collection,
    description: p.description, price: p.price, compareAt: p.compareAt, status: p.status,
    badge: p.badge, images: p.images, alt: p.alt, colors: p.colors, sizes: p.sizes,
    measurements: (p.measurements || []).map(({ size, label, cm }) => ({ size, label, cm })),
    variants: p.variants.map(v => ({ id: v.id, size: v.size, color: v.color, sku: v.sku, stock: Math.min(10, v.stock) }))
  }));
  return {
    products,
    categories: storefrontCategories(products, state.categories),
    settings: {
      name: state.settings.name, instagram: state.settings.instagram,
      ...(Object.hasOwn(state.settings,'checkoutWhatsApp') && {checkoutWhatsApp:state.settings.checkoutWhatsApp})
    },
    promotions: (state.promotions || []).filter(p => p.active).map(p => ({
      id: p.id, name: p.name, productIds: p.productIds, kind: p.kind, value: p.value,
      start: p.start, end: p.end, active: true
    })),
    banners: (state.banners || []).filter(b => b.active).map(b => ({
      id: b.id, title: b.title, subtitle: b.subtitle, eyebrow: b.eyebrow,
      buttonText: b.buttonText, target: b.target, image: b.image, active: true, position: b.position
    }))
  };
}
