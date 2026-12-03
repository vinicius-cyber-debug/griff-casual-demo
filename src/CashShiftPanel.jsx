import React, { useState } from 'react';
import { useStore } from './store.jsx';
import { money } from './shop.js';
import { paymentLabels, toCents } from './domain.js';
import { demoOperator, expectedAmounts, paymentMethods } from './cashShifts.js';
import './cash-shifts.css';

const localTime = new Intl.DateTimeFormat('pt-BR',{timeZone:'America/Manaus',dateStyle:'short',timeStyle:'short'});
const time = iso => localTime.format(new Date(iso));

function Amounts({shift}) {
  const expected = shift.expected || expectedAmounts(shift);
  return <table className="shift-table"><caption>Conferência por meio de pagamento</caption>
    <thead><tr><th>Meio</th><th>Vendas</th><th>Esperado</th>{shift.closedAt && <><th>Contado</th><th>Diferença</th></>}</tr></thead>
    <tbody>{paymentMethods.map(method => <tr key={method}><th scope="row">{paymentLabels[method]}</th>
      <td>{money(shift.sales[method])}</td><td>{money(expected[method])}</td>
      {shift.closedAt && <><td>{money(shift.counted[method])}</td><td>{money(shift.differences[method])}</td></>}
    </tr>)}</tbody></table>;
}

function ShiftDetails({shift}) {
  return <div className="shift-details">
    <p>Saldo inicial em dinheiro: <b>{money(shift.openingCash)}</b> · Vendas registradas: <b>{shift.saleCount}</b></p>
    {shift.closedAt && <p>Fechado em {time(shift.closedAt)} (Manaus)</p>}
    <div className="shift-table-wrap"><Amounts shift={shift}/></div>
    {shift.movements.length > 0 && <details><summary>Retiradas e suprimentos ({shift.movements.length})</summary>
      <ul>{shift.movements.map(move=><li key={move.id}><b>{money(move.delta)}</b> · {move.reason} · {time(move.at)}</li>)}</ul>
    </details>}
  </div>;
}

function ShiftHistory({shifts}) {
  const [limit,setLimit] = useState(10);
  if (!shifts.length) return null;
  return <details className="shift-history"><summary>Consultar turnos ({shifts.length})</summary>
    {shifts.slice(0,limit).map(shift=><details key={shift.id}><summary>{shift.operator} · {time(shift.openedAt)} · {shift.closedAt?'Fechado':'Aberto'}</summary>
      <ShiftDetails shift={shift}/></details>)}
    {limit < shifts.length && <button type="button" className="ad-text-button" onClick={()=>setLimit(limit+10)}>Mostrar mais turnos</button>}
  </details>;
}

function Opening({run,busy}) {
  const [opening,setOpening] = useState('');
  const [shiftId] = useState(()=>crypto.randomUUID());
  const [error,setError] = useState('');
  return <form className="shift-fields" onSubmit={async e=>{
    e.preventDefault(); setError('');
    try { await run('shifts.open',{shiftId,openingCash:toCents(opening)}); }
    catch(err){setError(err.message);}
  }}>
    <label className="ad-field"><span>Saldo inicial em dinheiro (R$)</span><input inputMode="decimal" placeholder="0,00" required value={opening} onChange={e=>setOpening(e.target.value)}/></label>
    <button className="ad-button primary" disabled={busy}>Abrir caixa</button>
    {error && <p className="ad-error" role="alert">{error}</p>}
  </form>;
}

function ShiftOperations({shift,run,busy}) {
  const [action,setAction] = useState('');
  const [direction,setDirection] = useState('out');
  const [amount,setAmount] = useState('');
  const [reason,setReason] = useState('');
  const [moveRef,setMoveRef] = useState(()=>crypto.randomUUID());
  const [counted,setCounted] = useState({cash:'',pix:'',card:''});
  const [reviewed,setReviewed] = useState(null);
  const [error,setError] = useState('');
  const expected = expectedAmounts(shift);
  function choose(next) {
    setError(''); setAction(action === next ? '' : next);
    if (next === 'close') setReviewed(expected);
  }
  async function save(event) {
    event.preventDefault(); setError('');
    try {
      if(action==='move'){
        await run('shifts.move',{shiftId:shift.id,reference:moveRef,direction,amount:toCents(amount),reason});
        setAmount('');setReason('');setMoveRef(crypto.randomUUID());
      } else {
        if (!paymentMethods.every(m=>reviewed?.[m]===expected[m])) {
          setReviewed(expected);throw new Error('Os saldos mudaram. Confira os novos valores e confirme novamente.');
        }
        const values = Object.fromEntries(paymentMethods.map(m=>[m,toCents(counted[m])]));
        await run('shifts.close',{shiftId:shift.id,counted:values,expected:reviewed});
      }
      setAction('');
    } catch(err){setError(err.message);}
  }
  return <>
    <details><summary>Saldo e recebimentos do turno</summary><ShiftDetails shift={shift}/></details>
    <div className="shift-actions"><button type="button" className="ad-button secondary" disabled={busy} aria-expanded={action==='move'} onClick={()=>choose('move')}>Movimentar dinheiro</button>
      <button type="button" className="ad-button secondary" disabled={busy} aria-expanded={action==='close'} onClick={()=>choose('close')}>Fechar caixa</button></div>
    {action && <form onSubmit={save} className="shift-operation"><fieldset disabled={busy}>
      <legend>{action==='move'?'Movimentação de dinheiro':'Conferência para fechamento'}</legend>
      {action==='move' ? <div className="shift-fields">
        <label className="ad-field"><span>Tipo</span><select value={direction} onChange={e=>setDirection(e.target.value)}><option value="out">Retirada</option><option value="in">Suprimento</option></select></label>
        <label className="ad-field"><span>Valor (R$)</span><input required inputMode="decimal" value={amount} onChange={e=>setAmount(e.target.value)}/></label>
        <label className="ad-field"><span>Motivo</span><input required maxLength={200} value={reason} onChange={e=>setReason(e.target.value)}/></label></div> :
        <div className="shift-fields">{paymentMethods.map(method=><label className="ad-field" key={method}><span>{paymentLabels[method]} conferido (R$)</span>
          <input required inputMode="decimal" value={counted[method]} onChange={e=>setCounted({...counted,[method]:e.target.value})}/>
          <small>Esperado: {money(expected[method])}</small></label>)}</div>}
      <button className="ad-button primary">{action==='move'?'Registrar movimentação':'Confirmar fechamento'}</button>
    </fieldset>{error && <p role="alert" className="ad-error">{error}</p>}</form>}
  </>;
}

export default function CashShiftPanel({shift, pending}) {
  const {state,user,demo,recovery,run,busy} = useStore();
  const shifts = state.cashShifts || [];
  if (recovery) return <section className="ad-card shift-panel" aria-label="Turnos de caixa restaurados">
    {shifts.length ? <ShiftHistory shifts={shifts}/> : <p>Nenhum turno de caixa consta desta cópia.</p>}
  </section>;
  const operatorId = demo ? demoOperator : user?.id;
  const closing = !shift && shifts.find(item=>item.operatorId===operatorId && item.closedAt);
  const history = shifts.filter(item=>item.id!==shift?.id);
  return <section className="ad-card shift-panel" aria-label="Turno de caixa">
    {closing && <section className="shift-closed"><h3 aria-live="polite">Caixa fechado</h3><ShiftDetails shift={closing}/></section>}
    <h2>{shift?'Caixa aberto':'Abertura de caixa'}</h2>
    <p>{shift ? shift.operator+' · '+time(shift.openedAt)+' (Manaus)' : 'Informe o dinheiro disponível para começar seu turno.'}</p>
    {shift ? <ShiftOperations key={shift.id} shift={shift} run={run} busy={busy || pending}/> : <Opening run={run} busy={busy || pending}/>}
    {(demo || user?.role==='gerencia' || history.length>0) && <ShiftHistory shifts={history}/>}
  </section>;
}
