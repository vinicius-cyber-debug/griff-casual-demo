import { BusinessError } from './errors.js';

export function normalizeMeasurements(rows, sizes) {
  if (!Array.isArray(rows) || rows.length > 100) throw new BusinessError('Cadastre até 100 medidas por peça.');
  const registered = new Set();
  return rows.map(row => {
    const size = String(row?.size ?? '').trim();
    const label = String(row?.label ?? '').trim();
    const value = String(row?.cm ?? '').trim().replace(',', '.');
    if (!sizes.includes(size)) throw new BusinessError('Escolha um tamanho cadastrado para cada medida.');
    if (!label || label.length > 60) throw new BusinessError('Informe o nome de cada medida em até 60 caracteres.');
    if (!/^\d{1,3}(\.\d{1,2})?$/.test(value) || Number(value) <= 0 || Number(value) > 500) {
      throw new BusinessError('Informe uma medida maior que zero e de até 500 cm, com até duas casas decimais.');
    }
    const key = JSON.stringify([size, label.toLocaleLowerCase('pt-BR')]);
    if (registered.has(key)) throw new BusinessError('Esta medida já foi cadastrada para o mesmo tamanho.');
    registered.add(key);
    return { size, label, cm: Number(value) };
  });
}

export function productHash(id, guide = false) {
  return '#/produto/' + encodeURIComponent(id) + (guide ? '/medidas' : '');
}

export function readProductRoute(hash) {
  if (!hash.startsWith('#/produto/')) return null;
  const match = /^#\/produto\/([^/]+)(\/medidas)?$/.exec(hash);
  if (match) {
    try { return { id: decodeURIComponent(match[1]), guide: Boolean(match[2]) }; }
    catch { /* A malformed shared link opens the unavailable state. */ }
  }
  return { id: '', guide: false };
}

export function productShareUrl(location, id) {
  const url = new URL(location.href);
  const demo = url.searchParams.get('demo') === '1';
  url.search = demo ? '?demo=1' : '';
  url.hash = productHash(id);
  return url.href;
}
