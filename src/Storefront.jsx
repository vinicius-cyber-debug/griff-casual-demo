import React, { useEffect, useRef, useState } from 'react';
import { useStore } from './store.jsx';
import { productImage } from './domain.js';
import WhatsAppCheckoutAction from './WhatsAppCheckoutAction.jsx';
import { storefrontCategories } from './catalog.js';
import {getCheckoutPhone, storefrontInstagram} from './settings.js';
import { productHash } from './productGuide.js';
import useProductRoute from './useProductRoute.js';
import ProductDetail from './ProductDetail.jsx';
import { createWhatsAppCheckout, normalizeWhatsAppPhone } from './checkout.js';
import { money, filterProducts as filterCatalog, sanitizeCart as sanitizeCatalogCart, calculateTotals as catalogTotals } from './shop.js';
import {effectiveProduct} from './commerce.js';
import HeroBanners from './HeroBanners.jsx';
import StorePromotions from './StorePromotions.jsx';
import './styles.css';
import './store-marketing.css';
import './product-detail.css';

function Icon({ name, size = 22, ...props }) {
  const paths = { search: <><circle cx="10.5" cy="10.5" r="6.5"/><path d="m16 16 5 5"/></>, bag: <><path d="M5 7h14l1 14H4L5 7Z"/><path d="M8 8V6a4 4 0 0 1 8 0v2"/></>, heart: <path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8Z"/>, arrow: <><path d="M4 12h16M13 5l7 7-7 7"/></>, close: <path d="m6 6 12 12M6 18 18 6"/>, menu: <path d="M3 6h18M3 12h18M3 18h18"/>, plus: <path d="M12 5v14M5 12h14"/>, minus: <path d="M5 12h14"/>, check: <path d="m5 12 4 4 10-10"/>, instagram: <><rect x="3" y="3" width="18" height="18" rx="5"/><circle cx="12" cy="12" r="4"/><circle cx="17.5" cy="6.5" r=".7"/></>, box: <><path d="m12 2 10 5-10 5L2 7l10-5ZM2 7v10l10 5 10-5V7M12 12v10M7 4.5l10 5"/></>, trash: <><path d="M3 6h18M9 6V3h6v3M5 6l1 15h12l1-15M10 10v7M14 10v7"/></> };
  return <svg width={size} height={size} viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.65" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true" {...props}>{paths[name] || paths.arrow}</svg>;
}
function readSaved(key, fallback) { try { const raw = localStorage.getItem(key); return raw ? JSON.parse(raw) : fallback; } catch { return fallback; } }
function Brand({ footer = false }) { return <a href="#inicio" className={`brand ${footer ? 'brand-footer' : ''}`} aria-label="Griff Casual, início"><img className="brand-avatar" src="images/griff-original.jpg" alt="" width="48" height="48"/><span>GRIFF<span className="brand-small">CASUAL</span></span></a>; }

export default function Storefront() {
  const store = useStore();
  const instagram = storefrontInstagram(store.state.settings.instagram);
  const {recovery} = store;
  const whatsAppPhone = recovery ? '' : getCheckoutPhone(store.state.settings,window.__GRIFF_RUNTIME__?.checkoutWhatsApp);
  const whatsAppNumber = normalizeWhatsAppPhone(whatsAppPhone);
  const products = store.state?.products.filter(p => p.status === 'active').map(p => ({...effectiveProduct(p,store.state.promotions||[]), sizes: [...new Set(p.variants.filter(v => v.stock > 0).map(v => v.size))]})) || [];
  const categories = storefrontCategories(products, store.state.categories);
  const offerProducts = products.filter(p=>p.originalPrice>p.price && p.sizes.length);
  function browseOffers(){if(!offerProducts.length){browse();return;}close();setMobile(false);requestAnimationFrame(()=>document.getElementById('ofertas')?.scrollIntoView({behavior:'smooth'}));}
  const filterProducts = options => filterCatalog(options, products);
  const sanitizeCart = value => sanitizeCatalogCart(value, products);
  const calculateTotals = value => catalogTotals(value, products);
  const [selectedCategory, setCategory] = useState('Todos');
  const category = categories.includes(selectedCategory) ? selectedCategory : 'Todos';
  const [query, setQuery] = useState('');
  const [sort, setSort] = useState('featured');
  const [favoritesOnly, setFavoritesOnly] = useState(false);
  const [favorites, setFavorites] = useState(() => { const v = readSaved('griff:favorites', []); return Array.isArray(v) ? v.filter(id => products.some(p => p.id === id)) : []; });
  const [cart, setCart] = useState(() => sanitizeCart(readSaved('griff:cart', [])));
  const [panel, setPanel] = useState(null);
  const productNavigation = useProductRoute();
  const productRoute = productNavigation.route;
  const currentProduct = productRoute && products.find(p => p.id === productRoute.id);
  const panelType = productRoute ? (currentProduct ? 'product' : 'unavailable') : panel?.type;
  const [mobile, setMobile] = useState(false);
  const [toast, setToast] = useState('');
  const [customerName, setCustomerName] = useState('');
  const [delivery, setDelivery] = useState('');
  const [orderNotes, setOrderNotes] = useState('');
  const dialog = useRef(null);
  const searchInput = useRef(null);
  const timer = useRef(null);
  const totals = calculateTotals(cart);
  const whatsAppCheckout = createWhatsAppCheckout({ phone: whatsAppPhone, cart, catalog: products, customerName, delivery, notes: orderNotes, demonstration: true });
  const visible = filterProducts({ category, query, favoritesOnly, favorites, sort });
  const close = () => { setPanel(null); productNavigation.dismiss(); };
  useEffect(() => { if (productRoute) setPanel(null); }, [productRoute?.id]);

  useEffect(() => { try { localStorage.setItem('griff:cart', JSON.stringify(cart)); localStorage.setItem('griff:favorites', JSON.stringify(favorites)); } catch { /* Session still works when browser storage is unavailable. */ } }, [cart, favorites]);
  useEffect(() => {
    const el = dialog.current;
    if (panelType && !el.open) el.showModal();
    if (!panelType && el.open) el.close();
    if (panelType === 'search') searchInput.current?.focus();
    document.body.style.overflow = panelType ? 'hidden' : '';
    return () => { document.body.style.overflow = ''; };
  }, [panelType]);
  useEffect(() => () => clearTimeout(timer.current), []);
  function notify(message) { setToast(message); clearTimeout(timer.current); timer.current = setTimeout(() => setToast(''), 3500); }
  function browse(next = 'Todos') { setCategory(next); setQuery(''); setFavoritesOnly(false); setMobile(false); close(); requestAnimationFrame(() => document.getElementById('colecao').scrollIntoView({ behavior: 'smooth' })); }
  function favorite(id) { setFavorites(old => old.includes(id) ? old.filter(x => x !== id) : [...old, id]); }
  function openProduct(p, event) {
    if (event && (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey || event.button !== 0)) return;
    event?.preventDefault();
    setPanel(null);
    productNavigation.openProduct(p.id);
  }
  function addToCart(p, variant) {
    const row = cart.find(item => item.id === p.id && item.variantId === variant.id);
    if (row?.qty >= variant.stock) return 'Você já adicionou o estoque disponível desta variação.';
    if (row?.qty >= 10) return 'Limite de 10 unidades por variação.';
    setCart(old => sanitizeCart([...old, { id: p.id, size: variant.size, color: variant.color, variantId: variant.id, qty: 1 }]));
    notify('Peça adicionada à sacola.');
    setPanel({ type: 'cart' });
    productNavigation.dismiss();
  }
  function changeQuantity(id, rowSize, step, variantId) { setCart(old => sanitizeCart(old.flatMap(row => { if (row.id !== id || row.size !== rowSize || (variantId && row.variantId !== variantId)) return [row]; const qty = row.qty + step; return qty > 0 ? [{ ...row, qty }] : []; }))); }
  function showFavorites() { setFavoritesOnly(v => !v); setCategory('Todos'); setQuery(''); document.getElementById('colecao').scrollIntoView({ behavior: 'smooth' }); }
  return <>
    <a className="skip" href="#colecao">Pular para a coleção</a>
    <div className="topline"><span>ESTILO LIVRE. IDENTIDADE FORTE.</span><span className="demo-top">{recovery?'VITRINE RESTAURADA':'VITRINE DEMONSTRATIVA'}</span>{instagram && <a href={instagram.href} target="_blank" rel="noreferrer">{instagram.label} <Icon name="arrow" size={13}/></a>}</div>
    <header className="header"><div className="header-inner"><Brand/><nav className="desktop-nav" aria-label="Navegação principal"><button className={category === 'Todos' && !favoritesOnly ? 'active' : ''} onClick={() => browse()}>Novo drop <span className="nav-dot"/></button>{categories.slice(0,3).map(c => <button key={c} onClick={() => browse(c)}>{c}</button>)}{offerProducts.length>0&&<button className="offers-nav" onClick={browseOffers}>Ofertas</button>}<a href="#essencia">A Griff</a></nav><div className="header-actions"><button className="icon-button" aria-label="Buscar produtos" onClick={() => setPanel({ type: 'search' })}><Icon name="search"/></button><button className={`icon-button favorite-nav ${favoritesOnly ? 'selected' : ''}`} aria-label={`Favoritos, ${favorites.length} ${favorites.length === 1 ? 'peça' : 'peças'}`} aria-pressed={favoritesOnly} onClick={showFavorites}><Icon name="heart"/>{favorites.length > 0 && <span className="tiny-count">{favorites.length}</span>}</button><button className="bag-button" aria-label={`Abrir sacola, ${totals.quantity} itens`} onClick={() => setPanel({ type: 'cart' })}><Icon name="bag"/><span className="bag-word">Sacola</span><span className="bag-count">{totals.quantity}</span></button><button className="icon-button mobile-toggle" aria-label="Abrir menu" aria-expanded={mobile} onClick={() => setMobile(!mobile)}><Icon name={mobile ? 'close' : 'menu'}/></button></div></div>{mobile && <nav className="mobile-nav" aria-label="Menu móvel">{['Todos', ...categories].map(c => <button key={c} onClick={() => browse(c)}>{c === 'Todos' ? 'Novo drop' : c}<Icon name="arrow" size={16}/></button>)}{offerProducts.length>0&&<button onClick={browseOffers}>Ofertas<Icon name="arrow" size={16}/></button>}</nav>}</header>
    <main id="inicio">
      <HeroBanners banners={store.state.banners||[]} onBrowse={()=>browse()} onOffers={browseOffers}>
      <section className="hero" aria-labelledby="hero-title"><div className="hero-image"/><div className="hero-grid"/><div className="hero-inner"><div className="eyebrow"><span className="green-dash"/> STREETWEAR / SEM RÓTULOS</div><h1 id="hero-title">VISTA SUA<br/><span>ATITUDE.</span><span className="title-star" aria-hidden="true">✳</span></h1><p>Da rua para o seu dia a dia.<br/>Peças essenciais. Presença de verdade.</p><button className="button green" onClick={() => browse()}>EXPLORAR O DROP <Icon name="arrow" size={20}/></button><div className="hero-bottom"><span>GRIFF CASUAL</span><span>INDEPENDENTE POR NATUREZA.</span></div></div><div className="hero-side"><span>FEITO PARA O SEU CORRE.</span><span>001 — STREET CULTURE</span></div><div className="hero-sticker">WEAR YOUR<br/><strong>OWN WAY.</strong><span>GRIFF CASUAL / ORIGINAL</span></div></section>
      </HeroBanners>
      <div className="ticker" aria-hidden="true"><div>{Array.from({ length: 4 }, (_, i) => <React.Fragment key={i}><span>GRIFF CASUAL</span><b>✳</b><span>VISTA SUA ATITUDE</span><b>✳</b><span>STREET CULTURE</span><b>✳</b></React.Fragment>)}</div></div>
      <StorePromotions products={offerProducts} onChoose={openProduct}/>
      <section id="colecao" className="catalog section"><div className="section-heading"><div><span className="eyebrow muted">ESCOLHA SEU PRÓXIMO ESSENCIAL</span><h2>{favoritesOnly ? 'SEUS FAVORITOS' : 'O DROP TÁ NA RUA'}<span className="green-period">.</span></h2></div><span className="catalog-note">{recovery?'Peças e preços registrados na cópia.':<>Peças e preços ilustrativos.<br/>O seu estilo começa aqui.</>}</span></div><div className="catalog-toolbar"><div className="filters" aria-label="Categorias">{['Todos', ...categories].map(c => <button key={c} className={category === c ? 'active' : ''} aria-pressed={category === c} onClick={() => setCategory(c)}>{c}</button>)}</div><label className="sort-label"><span className="sr-only">Ordenar produtos</span><select value={sort} onChange={e => setSort(e.target.value)}><option value="featured">Em destaque</option><option value="price-asc">Menor preço</option><option value="price-desc">Maior preço</option></select></label></div>{(query || favoritesOnly) && <div className="results-note"><span>{visible.length} {visible.length === 1 ? 'peça encontrada' : 'peças encontradas'}{query && ` para “${query}”`}{favoritesOnly && ' nos favoritos'}</span><button onClick={() => { setQuery(''); setFavoritesOnly(false); }}>Limpar filtro <Icon name="close" size={14}/></button></div>}
        <div className="product-grid">{visible.map(p => <article className="product-card" key={p.id}><div className={`product-photo photo-${p.image}`}><a className="product-image-button" href={productHash(p.id)} onClick={e => openProduct(p,e)} aria-label={`Ver ${p.name}`}><img src={productImage(p)} alt={p.alt} loading="lazy" width="750" height="900"/></a>{!p.sizes.length ? <span className="product-badge sold-out">Esgotado</span> : p.badge && <span className={`product-badge ${p.badge === 'NOVO DROP' ? 'new' : ''}`}>{p.badge}</span>}<button className={`favorite-button ${favorites.includes(p.id) ? 'is-favorite' : ''}`} aria-label={`${favorites.includes(p.id) ? 'Remover' : 'Adicionar'} ${p.name} ${favorites.includes(p.id) ? 'dos' : 'aos'} favoritos`} aria-pressed={favorites.includes(p.id)} onClick={() => favorite(p.id)}><Icon name="heart" size={19}/></button><a className="quick-add" href={productHash(p.id)} onClick={e => openProduct(p,e)}><span>{p.sizes.length ? 'Escolher tamanho' : 'Ver peça'}</span><Icon name="arrow" size={17}/></a></div><div className="product-info"><span className="product-category">{p.category} / {p.collection}</span><a className="product-name" href={productHash(p.id)} onClick={e => openProduct(p,e)}>{p.name}</a><div className="product-bottom"><strong className="catalog-promotion-price">{p.originalPrice>p.price&&<del>{money(p.originalPrice)}</del>}{money(p.price)}</strong><span className="swatches" aria-hidden="true">{p.colors.map(c => <i key={c} style={{ backgroundColor: c }}/>)}</span></div></div></article>)}</div>{visible.length === 0 && <div className="empty"><Icon name={favoritesOnly ? 'heart' : 'search'} size={36}/><h3>{favoritesOnly ? 'Seu estilo, sua seleção.' : 'Nenhuma peça por aqui.'}</h3><p>{favoritesOnly ? 'Toque no coração das peças para guardar seus favoritos.' : 'Tente outro nome ou escolha uma nova categoria.'}</p><button className="button green" onClick={() => browse()}>EXPLORAR TODAS AS PEÇAS <Icon name="arrow" size={18}/></button></div>}<div className="catalog-footer"><span>{visible.length} PEÇAS / INFINITAS POSSIBILIDADES</span><span>ESCOLHA. COMBINE. SEJA VOCÊ. ↗</span></div>
      </section>
      <section className="brand-story" id="essencia"><div className="story-image"><img src="images/griff-original.jpg" alt="Identidade da Griff Casual: personagem de capuz e máscara em fundo verde e preto"/><span>GRIFF CASUAL / NOSSA IDENTIDADE</span></div><div className="story-content"><span className="eyebrow">MAIS QUE ROUPA. IDENTIDADE.</span><h2>A RUA INSPIRA.<br/>VOCÊ <span>DEFINE.</span></h2><p>Estilo não vem com manual. Vem de quem você é, de onde você anda e do que faz sentido para você.</p><p>A Griff Casual é sobre isso: vestir sua atitude, sem pedir licença.</p>{instagram && <a className="text-link" href={instagram.href} target="_blank" rel="noreferrer">CONHEÇA A GRIFF NO INSTAGRAM <Icon name="arrow" size={20}/></a>}</div></section>
      {instagram && <section className="community section"><div><span className="eyebrow muted">O CORRE CONTINUA POR LÁ</span><h2>FAZ PARTE DA <span>GRIFF.</span></h2><p>Acompanhe os próximos drops e monte sua próxima combinação.</p></div><a className="button outline" href={instagram.href} target="_blank" rel="noreferrer"><Icon name="instagram" size={20}/> {instagram.label} <Icon name="arrow" size={18}/></a></section>}
    </main>
    <footer className="footer"><div className="footer-main"><div><Brand footer/><p>Streetwear para o seu corre.<br/>Verde na identidade. Rua na essência.</p></div><div><span className="footer-label">EXPLORE</span><button onClick={() => browse()}>Todos os produtos</button>{categories.slice(0,2).map(c => <button key={c} onClick={() => browse(c)}>{c}</button>)}</div><div><span className="footer-label">CONECTE-SE</span>{instagram && <a href={instagram.href} target="_blank" rel="noreferrer">Instagram ↗</a>}{whatsAppNumber && <a href={`https://wa.me/${whatsAppNumber}`} target="_blank" rel="noopener noreferrer">WhatsApp ↗</a>}<button onClick={() => setPanel({ type: 'sizes' })}>Guia de tamanhos</button><button onClick={() => setPanel({ type: 'about' })}>Sobre esta vitrine</button><a href="#/admin">Painel administrativo ↗</a></div><div className="footer-statement">SEU ESTILO.<br/><span>SUAS REGRAS.</span></div></div><div className="footer-bottom"><span>© {new Date().getFullYear()} GRIFF CASUAL. VISTA SUA ATITUDE.</span><span>{recovery?'CATÁLOGO RESTAURADO · SOMENTE LEITURA':whatsAppNumber ? 'CATÁLOGO ILUSTRATIVO · ATENDIMENTO PELO WHATSAPP' : 'CATÁLOGO ILUSTRATIVO'}</span></div></footer>
    <div className={`toast ${toast ? 'visible' : ''}`} role="status" aria-live="polite">{toast && <><Icon name="check" size={18}/>{toast}</>}</div>
    <dialog ref={dialog} className={`modal ${panelType === 'cart' ? 'cart-modal' : ''} ${panelType === 'product' ? 'product-modal' : ''}`} onCancel={e => { e.preventDefault(); close(); }} onClick={e => { if (e.target === dialog.current) { const r = dialog.current.getBoundingClientRect(); if (e.clientX < r.left || e.clientX > r.right || e.clientY < r.top || e.clientY > r.bottom) close(); } }} aria-labelledby="dialog-title"><button className="modal-close icon-button" aria-label="Fechar janela" onClick={close}><Icon name="close"/></button>
      {panelType === 'search' && <div className="search-panel"><span className="eyebrow muted">ENCONTRE SEU PRÓXIMO ESSENCIAL</span><h2 id="dialog-title">O QUE VOCÊ PROCURA?</h2><form onSubmit={e => { e.preventDefault(); setCategory('Todos'); setFavoritesOnly(false); close(); document.getElementById('colecao').scrollIntoView({ behavior: 'smooth' }); }}><label className="sr-only" htmlFor="search">Buscar por nome ou categoria</label><div className="search-field"><Icon name="search"/><input ref={searchInput} id="search" value={query} onChange={e => setQuery(e.target.value)} placeholder="Camiseta, moletom, calça..."/><button className="icon-button" type="submit" aria-label="Ver resultados"><Icon name="arrow"/></button></div></form><div className="search-results">{filterProducts({ query }).slice(0, 4).map(p => <button key={p.id} onClick={() => openProduct(p)}><img src={productImage(p)} alt=""/><span>{p.name}<small>{money(p.price)}</small></span><Icon name="arrow" size={17}/></button>)}{filterProducts({ query }).length === 0 && <p>Nenhum resultado. Tente “camiseta” ou “moletom”.</p>}</div></div>}
      {panelType === 'product' && <ProductDetail key={currentProduct.id} product={currentProduct} guide={productRoute.guide}
        onGuide={productNavigation.openGuide} onBack={productNavigation.returnFromGuide} onAdd={addToCart}
        favorite={favorites.includes(currentProduct.id)} onFavorite={() => favorite(currentProduct.id)} demo={store.demo}/>}
      {panelType === 'unavailable' && <div className="info-panel"><h2 id="dialog-title">Peça indisponível</h2>
        <p>Esta peça não está no catálogo atual.</p><button className="button green" onClick={() => browse()}>Ver a coleção</button></div>}
      {panelType === 'cart' && <div className="cart-panel"><div className="cart-heading"><span className="eyebrow muted">SUAS ESCOLHAS. SUA ATITUDE.</span><h2 id="dialog-title">SUA SACOLA <span>({totals.quantity})</span></h2></div>{!totals.quantity ? <div className="empty"><Icon name="bag" size={44}/><h3>A próxima peça é sua.</h3><p>Sua sacola está vazia. Que tal conhecer o drop?</p><button className="button green" onClick={() => browse()}>EXPLORAR O DROP <Icon name="arrow" size={19}/></button></div> : <><div className="cart-lines">{totals.lines.map(row => <div className="cart-line" key={`${row.id}-${row.variantId || row.size}`}><img src={productImage(row.product)} alt={row.product.alt}/><div className="cart-line-details"><strong>{row.product.name}</strong><small>Tamanho: {row.size} · {row.color}</small><b>{money(row.product.price)}</b><div className="quantity"><button aria-label={`Diminuir quantidade de ${row.product.name}, tamanho ${row.size}`} onClick={() => changeQuantity(row.id, row.size, -1, row.variantId)}><Icon name="minus" size={14}/></button><span>{row.qty}</span><button aria-label={`Aumentar quantidade de ${row.product.name}, tamanho ${row.size}`} disabled={row.qty >= Math.min(10, row.product.variants?.find(v => v.id === row.variantId)?.stock ?? 10)} onClick={() => changeQuantity(row.id, row.size, 1, row.variantId)}><Icon name="plus" size={14}/></button></div></div><button className="icon-button remove-item" aria-label={`Remover ${row.product.name}, tamanho ${row.size}`} onClick={() => setCart(old => old.filter(x => x.id !== row.id || x.size !== row.size || x.variantId !== row.variantId))}><Icon name="trash" size={18}/></button></div>)}</div><div className="cart-summary"><div><span>Subtotal</span><strong>{money(totals.subtotal)}</strong></div>{recovery ? <p>Conferência da cópia restaurada. O envio de pedidos está desativado.</p> : !whatsAppNumber ? <p>Atendimento pelo WhatsApp indisponível. {instagram && <a href={instagram.href} target="_blank" rel="noopener noreferrer">Fale com a loja no Instagram.</a>}</p> : <><p>Entrega, frete e pagamento combinados pelo WhatsApp.</p><button className="button green" onClick={() => setPanel({ type: 'checkout' })}>CONTINUAR PELO WHATSAPP <Icon name="arrow" size={19}/></button></>}<button className="continue-shopping" onClick={close}>Continuar explorando</button>{whatsAppNumber && <p className="demo-notice">Confira o resumo antes de abrir a conversa com a Griff.</p>}</div></>}</div>}
      {!recovery && panelType === 'checkout' && <div className="info-panel checkout">
        <span className="eyebrow muted">PEDIDO PELO WHATSAPP</span>
        <h2 id="dialog-title">BORA FECHAR O LOOK?</h2>
        <p>Confira as peças. A Griff combina entrega e pagamento com você pelo WhatsApp.</p>
        {totals.quantity > 0 ? <>
          <div className="checkout-lines">{totals.lines.map(row => <div key={`${row.id}-${row.variantId || row.size}`}><span>{row.qty}× {row.product.name}<small>Tamanho {row.size} · {row.color}</small></span><b>{money(row.qty * row.product.price)}</b></div>)}<div className="checkout-total"><strong>Subtotal das peças</strong><strong>{money(totals.subtotal)}</strong></div><div className="checkout-shipping"><span>Frete</span><span>A combinar com a loja</span></div></div>
          <div className="whatsapp-fields">
            <label htmlFor="checkout-name">Seu nome <span>(opcional)</span><input id="checkout-name" autoComplete="given-name" maxLength={80} value={customerName} onChange={e => setCustomerName(e.target.value)} placeholder="Como podemos chamar você?"/></label>
            <label htmlFor="checkout-delivery">Como quer receber?<select id="checkout-delivery" value={delivery} onChange={e => setDelivery(e.target.value)}><option value="">Combinar com a loja</option><option value="delivery">Entrega</option><option value="pickup">Retirada</option></select></label>
            <label htmlFor="checkout-notes">Observações <span>(opcional)</span><textarea id="checkout-notes" rows={2} maxLength={500} value={orderNotes} onChange={e => setOrderNotes(e.target.value)} placeholder="Alguma dúvida ou preferência?"/></label>
          </div>
          <div className="info-box"><Icon name="bag"/><p>Ao continuar, as peças, seu nome e suas observações ficam disponíveis para a equipe. Envie a mensagem com a referência pelo WhatsApp para combinar frete e pagamento.</p></div>
          {whatsAppCheckout ? <WhatsAppCheckoutAction checkout={whatsAppCheckout} customerName={customerName} delivery={delivery} notes={orderNotes}/> : <p className="field-error" role="alert">O WhatsApp da loja ainda não foi configurado. {instagram && <a href={instagram.href} target="_blank" rel="noopener noreferrer">Fale com a loja no Instagram.</a>}</p>}
          {whatsAppNumber && <p className="whatsapp-recipient">Atendimento Griff Casual · {whatsAppPhone}</p>}
          <p className="demo-notice">O catálogo atual tem peças e preços ilustrativos. A sacola fica salva para você revisar; abrir o WhatsApp não reserva estoque nem confirma pagamento.</p>
        </> : <div className="empty"><Icon name="bag" size={36}/><h3>Sua sacola está vazia.</h3><p>Escolha uma peça disponível para continuar.</p><button className="button green" onClick={() => browse()}>EXPLORAR O DROP <Icon name="arrow" size={18}/></button></div>}
        <button className="continue-shopping" onClick={() => setPanel({ type: 'cart' })}>Voltar à sacola</button>
      </div>}
      {panelType === 'sizes' && <div className="info-panel"><h2 id="dialog-title">Guia de medidas</h2>
        <p>Abra a peça desejada e toque em “Guia de medidas” para consultar os tamanhos cadastrados pela loja.</p>
        <button className="button green" onClick={() => browse()}>Ver a coleção</button></div>}
      {recovery && panelType === 'about' && <div className="info-panel"><h2 id="dialog-title">Sobre a vitrine restaurada</h2><p>As peças, os preços e as fotos correspondem aos registros desta cópia local.</p></div>}
      {!recovery && panelType === 'about' && <div className="info-panel"><span className="eyebrow muted">GRIFF CASUAL / PRIMEIRA VERSÃO</span><h2 id="dialog-title">SOBRE A VITRINE.</h2><p>Um protótipo de loja streetwear criado para a Griff Casual, inspirado na ideia do projeto MERN de e-commerce compartilhado.</p><p>Explore categorias, busque peças, guarde favoritos e monte sua sacola neste navegador. Ao continuar pelo WhatsApp, você escolhe enviar o resumo à Griff para atendimento.</p><p>O catálogo atual tem fotos, nomes e preços ilustrativos. A loja confirma os produtos, a disponibilidade, a entrega e o pagamento na conversa. Abrir o WhatsApp não cria uma venda no painel; o operador registra o pedido após combinar com o cliente.</p>{instagram && <a className="text-link" href={instagram.href} target="_blank" rel="noreferrer">INSTAGRAM DA GRIFF <Icon name="arrow" size={18}/></a>}</div>}
    </dialog>
  </>;
}


