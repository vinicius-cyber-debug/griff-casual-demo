import React, { useState } from 'react';
import { dateLabel } from './domain.js';
import { money } from './shop.js';
import { openWhatsAppRequests } from './whatsapp-requests.js';

export const deliveryLabels = {pickup:'Retirada',delivery:'Entrega','':'A combinar'};

export default function WhatsAppInbox({state,onReview}) {
  const [search,setSearch] = useState('');
  const [limit,setLimit] = useState(5);
  const pending = openWhatsAppRequests(state);
  const query = search.trim().toLocaleLowerCase('pt-BR');
  const matches = pending.filter(ticket => (ticket.reference + ' ' + ticket.customerName).toLocaleLowerCase('pt-BR').includes(query));
  return <section className="ad-card" aria-labelledby="wa-inbox-title">
    <div className="ad-card-heading"><div><h2 id="wa-inbox-title">Solicitações do WhatsApp ({pending.length})</h2>
      <p>Confira a referência enviada pelo cliente e combine o frete antes de criar o pedido.</p></div></div>
    {pending.length > 0 && <div className="ad-filters"><label className="ad-search"><input type="search" aria-label="Buscar solicitação por referência ou nome" placeholder="Buscar referência ou nome" value={search} onChange={e=>{setSearch(e.target.value);setLimit(5);}}/></label></div>}
    {matches.slice(0,limit).map(ticket => <div className="ad-card-heading" key={ticket.reference}>
      <div><h3>{ticket.customerName || 'Cliente sem nome'}</h3><p><strong>{ticket.reference}</strong> · {dateLabel(ticket.createdAt)} · {deliveryLabels[ticket.delivery]}</p>
        <p>{ticket.items.map(item => item.qty+' × '+item.name+' ('+item.color+'/'+item.size+')').join(', ')} · <strong>{money(ticket.subtotal)}</strong></p></div>
      <button type="button" className="ad-button secondary" onClick={()=>onReview(ticket)} aria-label={'Revisar solicitação '+ticket.reference}>Revisar pedido</button>
    </div>)}
    {!matches.length && <div className="ad-card-heading"><p>{pending.length ? 'Nenhuma solicitação corresponde à busca.' : 'Nenhuma solicitação aguardando atendimento.'}</p></div>}
    {matches.length > limit && <button type="button" className="ad-text-button" onClick={()=>setLimit(limit+5)}>Mostrar mais solicitações</button>}
  </section>;
}
