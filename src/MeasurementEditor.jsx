import React from 'react';

export default function MeasurementEditor({ variants, rows, onChange }) {
  const sizes = [...new Set(variants.map(v => v.size.trim()).filter(Boolean))];
  function update(index, field, value) {
    onChange(rows.map((row, i) => i === index ? { ...row, [field]: value } : row));
  }
  return <section className="ad-product-measures" aria-labelledby="product-measures-label">
    <div className="ad-variants-heading">
      <div><h3 id="product-measures-label">Guia de medidas</h3>
        <p>Informe as medidas da peça em centímetros para cada tamanho disponível.</p></div>
      <button type="button" className="ad-button secondary" disabled={!sizes.length || rows.length >= 100}
        onClick={() => onChange([...rows, { size: sizes[0], label: '', cm: '' }])}>Adicionar medida</button>
    </div>
    {rows.map((row, i) => <div className="ad-measure-row" key={i}>
      <label className="ad-field"><span>Tamanho</span><select value={row.size} required onChange={e => update(i, 'size', e.target.value)}>
        {!sizes.includes(row.size) && <option value={row.size}>Selecione um tamanho</option>}
        {sizes.map(size => <option key={size}>{size}</option>)}
      </select></label>
      <label className="ad-field"><span>Medida</span><input value={row.label} required maxLength={60}
        placeholder="Ex. comprimento" onChange={e => update(i, 'label', e.target.value)}/></label>
      <label className="ad-field"><span>Centímetros</span><input type="number" inputMode="decimal" min="0.01" max="500" step="0.01"
        value={row.cm} required onChange={e => update(i, 'cm', e.target.value)}/></label>
      <button type="button" className="ad-text-button" aria-label={'Remover medida ' + (i + 1)}
        onClick={() => onChange(rows.filter((_, index) => index !== i))}>Remover</button>
    </div>)}
  </section>;
}
