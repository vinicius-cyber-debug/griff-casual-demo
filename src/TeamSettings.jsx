import React, {useCallback, useEffect, useRef, useState} from 'react';
import './team-settings.css';

const profiles = {
  caixa: ['Caixa','Abre e fecha o próprio turno, registra vendas no PDV e consulta os próprios comprovantes.'],
  estoque: ['Estoque','Consulta e ajusta os saldos das peças por tamanho e cor.'],
  gerencia: ['Gerência','Acessa todo o painel, incluindo financeiro, estornos, exportações e permissões da equipe.']
};
const statusNames = {
  active: 'Conta confirmada', pending: 'Aguardando confirmação', unregistered: 'Convite pendente'
};

function ProfileField({id, value, onChange}) {
  return <div className="gcfg-field">
    <label htmlFor={id}>Perfil de acesso</label>
    <select id={id} value={value} required onChange={e=>onChange(e.target.value)}
      aria-describedby={value ? id+'-hint' : undefined}>
      <option value="" disabled>Selecione um perfil</option>
      {Object.entries(profiles).map(([key,[label]])=><option key={key} value={key}>{label}</option>)}
    </select>
    {value && <small id={id+'-hint'}>{profiles[value][1]}</small>}
  </div>;
}

function MemberEditor({member, mode, busy, onCancel, onConfirm}) {
  const [role,setRole] = useState(member.role);
  const changing = mode === 'role';
  const description = changing
    ? 'Perfil atual de '+member.email+' · '+profiles[member.role][0]+'.'
    : member.email+' perderá o acesso de '+profiles[member.role][0]+' ao painel da Griff.';
  return <form className="gcfg-team-editor" aria-label={changing?'Alterar perfil':'Revogar acesso'}
    onSubmit={event=>{event.preventDefault(); if (!changing || role!==member.role) onConfirm(role);}}>
    <fieldset disabled={busy}>
      <legend>{changing ? 'Alterar perfil' : 'Revogar acesso?'}</legend>
      <p>{description}</p>
      {changing && <ProfileField id="gcfg-team-new-role" value={role} onChange={setRole}/>}
      <div className="gcfg-team-actions">
        <button type="button" className="ad-button secondary" onClick={onCancel}>Cancelar</button>
        <button type="submit" className={changing?'ad-button primary':'ad-button danger'}
          disabled={changing && role===member.role}>
          {changing?'Confirmar alteração':'Confirmar revogação'}
        </button>
      </div>
    </fieldset>
  </form>;
}

export default function TeamSettings({store}) {
  const actor = ((store.demo ? store.teamActorEmail : store.user?.email) || '').toLowerCase();
  const [members,setMembers] = useState(null);
  const [loading,setLoading] = useState(true);
  const [working,setWorking] = useState(false);
  const [email,setEmail] = useState('');
  const [role,setRole] = useState('');
  const [edit,setEdit] = useState(null);
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const gen = useRef(0);
  const lock = useRef(false);
  const listTeam = useRef(store.listTeam);
  listTeam.current = store.listTeam;
  const trigger = useRef(null);
  const listHeading = useRef(null);
  const refresh = useCallback(async () => {
    const token=++gen.current;
    setLoading(true);
    try {
      const result = await listTeam.current();
      if (token===gen.current) setMembers(result.members);
    } catch (e) {
      if (token===gen.current) { setMembers(null); setEdit(null); setError(e.message || 'Não foi possível consultar a equipe.'); }
    } finally { if (token===gen.current) setLoading(false); }
  },[]);
  useEffect(()=>{
    refresh();
    return ()=>{gen.current++;};
  },[actor,refresh]);

  const busy = loading || working;
  function focusTrigger() {
    requestAnimationFrame(()=>{const button=trigger.current; (button?.isConnected ? button : listHeading.current)?.focus();});
  }
  function startEdit(member,action,event) {
    trigger.current=event.currentTarget;
    setNotice('');setError('');setEdit({email:member.email,action});
    requestAnimationFrame(()=>document.querySelector('.gcfg-team-editor '+(action==='role'?'select':'button[type=button]'))?.focus());
  }
  async function change(payload) {
    if (busy || lock.current) return;
    lock.current=true; setWorking(true); setNotice(''); setError('');
    try {
      const result=await store.manageTeam(payload);
      setNotice(result.notice || 'Acesso atualizado.');
      if (payload.action==='create') { setEmail(''); setRole(''); }
      setEdit(null);
      await refresh();
      if (payload.action==='role' || payload.action==='revoke') focusTrigger();
    } catch(e) {
      setError(e.message || 'Não foi possível concluir a operação.');
      if ([401,403,404,409].includes(e.status)) { setEdit(null); await refresh(); }
    } finally { lock.current=false;setWorking(false); }
  }

  return <div className="gcfg-team">
    <section className="gcfg-panel" aria-labelledby="gcfg-team-create">
      <h2 id="gcfg-team-create">Cadastrar pessoa</h2>
      <p className="gcfg-desc">{store.demo?'Simule o cadastro e as permissões neste navegador. Os convites são fictícios.':
        'Use o e-mail individual da pessoa. Se ela já tiver uma conta confirmada, poderá entrar com sua senha. Novas contas recebem um convite por e-mail.'}</p>
      <form onSubmit={e=>{e.preventDefault();change({action:'create',email:email.trim().toLowerCase(),role});}}>
        <fieldset disabled={busy || members===null}>
          <legend className="gcfg-sr">Novo acesso à equipe</legend>
          <div className="gcfg-fields">
            <div className="gcfg-field"><label htmlFor="gcfg-team-email">E-mail da pessoa</label>
              <input id="gcfg-team-email" type="email" value={email} onChange={e=>setEmail(e.target.value)}
                autoComplete="off" autoCapitalize="none" spellCheck={false} maxLength={254} required/>
            </div>
            <ProfileField id="gcfg-team-profile" value={role} onChange={setRole}/>
          </div>
          <div className="gcfg-team-actions"><button type="submit" className="ad-button primary">Cadastrar na equipe</button></div>
        </fieldset>
      </form>
    </section>
    {notice && <p className="gcfg-notice" role="status">{notice}</p>}
    {error && <p className="ad-error" role="alert">{error}</p>}
    <section className="gcfg-panel" aria-labelledby="gcfg-team-list">
      <div className="gcfg-team-heading">
        <h2 ref={listHeading} tabIndex={-1} id="gcfg-team-list">Pessoas com acesso</h2>
        <button type="button" className="gcfg-link" disabled={busy} onClick={()=>{setError('');setEdit(null);refresh();}}>Atualizar lista</button>
      </div>
      {loading && <p className="gcfg-desc" role="status">Consultando a equipe…</p>}
      {!loading && members?.length===0 && <p className="gcfg-desc">Nenhuma pessoa cadastrada.</p>}
      {members && <ul className="gcfg-team-list">
        {members.map(member=>{
          const self=member.email.toLowerCase()===actor;
          const editing=edit?.email===member.email;
          return <li key={member.email}>
            <div className="gcfg-team-member">
              <div className="gcfg-team-identity"><strong>{member.email}</strong>
                <span>{profiles[member.role]?.[0]} · {statusNames[member.status]}{self?' · Sua conta':''}</span>
              </div>
              {!self && !editing && <div className="gcfg-team-actions" aria-label={'Ações de '+member.email}>
                {member.status!=='active' && <button className="gcfg-link" type="button" disabled={busy}
                  aria-label={(member.status==='pending'?'Reenviar convite para ':'Enviar convite para ')+member.email} onClick={()=>change({action:'invite',email:member.email,expectedRole:member.role})}>
                  {member.status==='pending'?'Reenviar convite':'Enviar convite'}</button>}
                <button type="button" className="gcfg-link" disabled={busy} aria-label={'Alterar perfil de '+member.email}
                  onClick={e=>startEdit(member,'role',e)}>Alterar perfil</button>
                <button type="button" className="gcfg-link gcfg-team-remove" disabled={busy} aria-label={'Revogar acesso de '+member.email}
                  onClick={e=>startEdit(member,'revoke',e)}>Revogar acesso</button>
              </div>}
            </div>
            {editing && <MemberEditor key={member.email+'-'+edit.action} mode={edit.action} member={member} busy={busy}
              onCancel={()=>{setEdit(null);focusTrigger();}}
              onConfirm={next=>change({action:edit.action,email:member.email,expectedRole:member.role,...(edit.action==='role' ? {role:next} : {})})}/>}
          </li>;
        })}
      </ul>}
    </section>
  </div>;
}
