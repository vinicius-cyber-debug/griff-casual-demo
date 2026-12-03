import { useSyncExternalStore } from 'react';
import { productHash, readProductRoute } from './productGuide.js';

function subscribe(update) {
  window.addEventListener('hashchange', update);
  return () => window.removeEventListener('hashchange', update);
}
function writeHash(hash, productEntry, replace = false) {
  const state = { ...history.state };
  if (productEntry) state.griffProductEntry = productEntry;
  else delete state.griffProductEntry;
  if (replace) history.replaceState(state, '', hash);
  else history.pushState(state, '', hash);
  window.dispatchEvent(new Event('hashchange'));
}

export default function useProductRoute() {
  const hash = useSyncExternalStore(subscribe, () => window.location.hash);
  const route = readProductRoute(hash);
  const entry = history.state?.griffProductEntry;
  function openProduct(id) {
    if (route?.id === id && !route.guide) return;
    writeHash(productHash(id), { id, depth: route ? (entry?.depth || 0) + 1 : 1 });
  }
  function openGuide() {
    writeHash(productHash(route.id, true), { id: route.id, fromProduct: true, depth: entry?.depth ? entry.depth + 1 : 0 });
  }
  function returnFromGuide() {
    if (entry?.fromProduct && entry.id === route.id && history.length > 1) history.back();
    else writeHash(productHash(route.id), null, true);
  }
  function dismiss() {
    if (!route) return;
    if (entry?.id === route.id && entry.depth > 0 && history.length > entry.depth) history.go(-entry.depth);
    else {
      writeHash('#colecao', null, true);
      document.getElementById('colecao')?.scrollIntoView();
    }
  }
  return { route, openProduct, openGuide, returnFromGuide, dismiss };
}
