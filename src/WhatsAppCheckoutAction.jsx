import React, { useEffect, useRef, useState } from 'react';
import { useStore } from './store.jsx';
import { checkoutAttempt } from './checkout.js';

const memoryKey = 'griff:whatsapp-attempt';
async function fingerprint(value) {
  const data = await crypto.subtle.digest('SHA-256',new TextEncoder().encode(value));
  return Array.from(new Uint8Array(data),b=>b.toString(16).padStart(2,'0')).join('');
}
function previousAttempt(key) {
  try { return JSON.parse(sessionStorage.getItem(key)); } catch { return null; }
}
function messageUrl(checkout, reference) {
  const url = new URL(checkout.url);
  url.searchParams.set('text','Solicitação '+reference+'\n'+checkout.message);
  return url.href;
}
export default function WhatsAppCheckoutAction({checkout,customerName,delivery,notes}) {
  const store = useStore();
  const [busy,setBusy] = useState(false), [error,setError] = useState(null), [ready,setReady] = useState(null);
  const lock = useRef(false), attempt = useRef(null);
  const payload = {customerName, delivery, notes, items:checkout.lines.map(row=>({
    productId:row.id, variantId:row.variantId, qty:row.qty, unitPrice:row.product.price
  }))};
  const signature = JSON.stringify(payload);
  const storage = memoryKey + (store.demo ? ':demo' : ':store');
  function remember(value) {
    attempt.current = value;
    try { sessionStorage.setItem(storage,JSON.stringify(value)); } catch { /* Retry in memory. */ }
  }
  useEffect(() => {
    let current = true;
    const saved = previousAttempt(storage);
    if (saved?.reference && saved.at > Date.now()-7*86400000) {
      fingerprint(signature).then(hash => {
        if (current && saved.hash === hash && !lock.current && (!attempt.current || attempt.current.key === saved.key)) { attempt.current = saved; setReady({signature,reference:saved.reference}); }
      }).catch(()=>{});
    }
    return () => { current = false; };
  },[signature,storage]);
  function startAnother() {
    remember(checkoutAttempt(attempt.current,attempt.current.hash,Date.now(),true));
    setReady(null); setError(null);
  }
  async function prepare(action) {
    if (lock.current) return;
    lock.current=true;setBusy(true);setError(null);
    let popup;
    try { popup = window.open('about:blank','_blank'); if (popup) popup.opener = null; } catch { /* Use this tab if a popup is unavailable. */ }
    try {
      let destination;
      if (action === 'direct') {
        const current = await store.currentWhatsAppRecipient();
        if (!current || current !== checkout.recipient) {
          throw Object.assign(new Error('O atendimento da loja mudou. Confira o contato atualizado antes de continuar.'),{status:409});
        }
        destination = 'https://wa.me/'+current;
      } else {
        const hash = await fingerprint(signature);
        const previous = attempt.current || previousAttempt(storage);
        const active = checkoutAttempt(previous,hash);
        remember(active);
        // The requested items identify the ticket even if the store changes its public number.
        const {reference} = await store.submitWhatsApp({...payload,key:active.key,recipient:checkout.recipient});
        if (!reference) throw new Error('O registro não foi confirmado. Tente novamente.');
        remember({...active,reference});
        setReady({signature,reference});
        destination = messageUrl(checkout,reference);
      }
      if (popup && !popup.closed) popup.location.replace(destination);
      else window.location.assign(destination);
    } catch(e) {
      if (popup && !popup.closed) popup.close();
      const message = action === 'direct' && e.status !== 409 ? 'Não foi possível conferir o WhatsApp da loja. Tente novamente.' : e.message;
      setError({message:message || 'Não foi possível registrar a solicitação. Tente novamente.',direct:e.status !== 409});
      if (e.status === 409) await store.refresh();
    }
    finally { lock.current=false;setBusy(false); }
  }
  return <>{ready?.signature === signature
    ? <><p role="status">Solicitação <strong>{ready.reference}</strong> registrada.</p><button type="button" className="button green whatsapp-checkout-button" disabled={busy} onClick={prepare}>Abrir conversa no WhatsApp ↗</button><button type="button" className="continue-shopping" disabled={busy} onClick={startAnother}>Iniciar outra solicitação com estas peças</button></>
    : <button type="button" className="button green whatsapp-checkout-button" disabled={busy} onClick={prepare}>{busy?'Registrando solicitação…':'Registrar e abrir WhatsApp ↗'}</button>}
    {error && <div role="alert" className="field-error">{error.message} {error.direct && <button type="button" className="continue-shopping" disabled={busy} onClick={()=>prepare('direct')}>Falar com a Griff</button>}</div>}</>;
}
