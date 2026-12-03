import React, { useEffect, useRef, useState } from 'react';
import { productImage } from './domain.js';
import { money } from './shop.js';
import { productShareUrl } from './productGuide.js';

const formatCm = new Intl.NumberFormat('pt-BR', { maximumFractionDigits: 2 });

function Gallery({ product, index, onIndex }) {
  const images = product.images?.length ? product.images : [productImage(product)];
  const position = Math.min(index, images.length - 1);
  return <section className="product-gallery" aria-label={'Fotos de ' + product.name}>
    <div className="gallery-stage">
      <img src={images[position]} alt={position === 0 ? product.alt || product.name : product.name + ', foto ' + (position + 1)}/>
      {images.length > 1 && <div className="gallery-controls">
        <button type="button" aria-label="Foto anterior" onClick={() => onIndex((position + images.length - 1) % images.length)}>‹</button>
        <span aria-live="polite">{position + 1} / {images.length}</span>
        <button type="button" aria-label="Próxima foto" onClick={() => onIndex((position + 1) % images.length)}>›</button>
      </div>}
    </div>
    {images.length > 1 && <div className="gallery-thumbs">
      {images.map((src, i) => <button key={i} type="button" aria-label={'Mostrar foto ' + (i + 1)}
        aria-pressed={position === i} onClick={() => onIndex(i)}><img src={src} alt=""/></button>)}
    </div>}
  </section>;
}

function SizeGuide({ product, onBack, titleRef }) {
  const rows = product.measurements || [];
  const sizes = [...new Set(product.variants.map(v => v.size))];
  return <section className="info-panel product-guide">
    <p className="guide-name">{product.name}</p>
    <h2 id="dialog-title" tabIndex="-1" ref={titleRef}>Guia de medidas</h2>
    {rows.length ? <>
      <p>Compare as medidas com uma peça que você já usa.</p>
      <table><caption>Medidas da peça em centímetros</caption>
        <thead><tr><th scope="col">Tamanho</th><th scope="col">Medida</th><th scope="col">cm</th></tr></thead>
        <tbody>{sizes.flatMap(size => rows.filter(row => row.size === size).map(row =>
          <tr key={JSON.stringify([size,row.label])}><th scope="row">{size}</th><td>{row.label}</td><td>{formatCm.format(row.cm)}</td></tr>
        ))}</tbody>
      </table>
    </> : <p>As medidas desta peça ainda não foram cadastradas.</p>}
    <button type="button" className="button green" onClick={onBack}>Voltar à peça</button>
  </section>;
}

export default function ProductDetail({ product, guide, onGuide, onBack, onAdd, favorite, onFavorite, demo }) {
  const inStock = product.variants.filter(v => v.stock > 0);
  const colors = [...new Set(inStock.map(v => v.color))];
  const [chosenColor, setColor] = useState(colors[0] || '');
  const color = colors.includes(chosenColor) ? chosenColor : colors[0];
  const sizes = [...new Set(product.variants.filter(v => v.color === color).map(v => v.size))];
  const availableSizes = inStock.filter(v => v.color === color).map(v => v.size);
  const [chosenSize, setSize] = useState('');
  const size = availableSizes.includes(chosenSize) ? chosenSize : (availableSizes.length === 1 ? availableSizes[0] : '');
  const [photo, setPhoto] = useState(0);
  const [error, setError] = useState('');
  const [copyStatus, setCopyStatus] = useState('');
  const [manualLink, setManualLink] = useState('');
  const titleRef = useRef(null);
  const guideButton = useRef(null);
  const wasGuide = useRef(guide);
  useEffect(() => {
    if (guide) titleRef.current?.focus();
    else if (wasGuide.current) guideButton.current?.focus();
    wasGuide.current = guide;
  }, [guide]);

  async function copyLink() {
    const url = productShareUrl(window.location, product.id);
    try {
      await navigator.clipboard.writeText(url);
      setCopyStatus('Link copiado.');
      setManualLink('');
    } catch {
      setCopyStatus('Selecione o endereço para copiá-lo.');
      setManualLink(url);
    }
  }

  if (guide) return <SizeGuide product={product} onBack={onBack} titleRef={titleRef}/>;
  return <div className="product-detail">
    <Gallery product={product} index={photo} onIndex={setPhoto}/>
    <div className="detail-info">
      <span className="eyebrow muted">{product.category}</span>
      <h2 id="dialog-title">{product.name}</h2>
      <strong className="detail-price">{product.originalPrice > product.price && <del>{money(product.originalPrice)} </del>}{money(product.price)}</strong>
      {product.description && <p>{product.description}</p>}
      {inStock.length > 0 && <fieldset className="size-picker color-picker"><legend>Cor</legend><div>
        {colors.map(c => <button key={c} aria-pressed={color === c} className={color === c ? 'active' : ''}
          onClick={() => { setColor(c); setSize(''); setError(''); }}>{c}</button>)}
      </div></fieldset>}
      <div className="product-size-head">{inStock.length > 0 && <span id="size-label">Tamanho</span>}
        <button type="button" ref={guideButton} onClick={onGuide}>Guia de medidas</button>
      </div>
      {inStock.length > 0 && <fieldset className="size-picker detail-sizes" aria-labelledby="size-label"><div>
        {sizes.map(s => <button key={s} aria-pressed={size === s} disabled={!availableSizes.includes(s)}
          className={size === s ? 'active' : ''} onClick={() => { setSize(s); setError(''); }}>{s}</button>)}
      </div></fieldset>}
      {error && <p className="field-error" role="alert">{error}</p>}
      <button className="button green add-button" disabled={!inStock.length} onClick={() => {
        const variant = inStock.find(v => v.size === size && v.color === color);
        if (!variant) { setError('Escolha um tamanho para continuar.'); return; }
        setError(onAdd(product, variant) || '');
      }}>{inStock.length ? 'Adicionar à sacola' : 'Esgotado'}</button>
      <div className="product-secondary-actions">
        <button type="button" aria-pressed={favorite} onClick={onFavorite}>{favorite ? 'Remover dos favoritos' : 'Guardar nos favoritos'}</button>
        <button type="button" onClick={copyLink}>Copiar link</button>
      </div>
      <span className="product-copy-status" role="status">{copyStatus}</span>
      {manualLink && <input className="product-copy-input" aria-label="Link da peça" value={manualLink} readOnly onFocus={e=>e.target.select()}/>}
      {demo && <p className="demo-notice">Peça, foto e preço ilustrativos.</p>}
    </div>
  </div>;
}
