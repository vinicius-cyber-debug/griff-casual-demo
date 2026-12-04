import React, {useEffect, useRef, useState, useSyncExternalStore} from 'react';
import {useStore} from './store.jsx';
import BackupPanel from './BackupPanel.jsx';
import TeamSettings from './TeamSettings.jsx';
import {getCheckoutPhone, getInstagramSetting, normalizeCheckoutSetting, normalizeInstagramProfile} from './settings.js';
import './settings-page.css';

const sections = {
  loja: {label:'Loja',title:'Dados da loja',description:'Identificação e contatos internos da operação.',fields:['name','email','phone','address']},
  canais: {label:'Canais de venda',title:'Canais da vitrine',description:'Escolha como os clientes entram em contato com a loja.',fields:['checkoutWhatsApp','instagram']},
  estoque: {label:'Estoque',title:'Alerta de estoque',description:'Defina quando uma variação deve entrar na lista de reposição.',fields:['lowStock']},
  conta: {label:'Minha conta',title:'Minha conta'},
  equipe: {label:'Equipe',title:'Equipe'},
  backup: {label:'Backup e exportação',title:'Backup e exportação'}
};

function sectionFromUrl() {
  const id = location.hash.split('?')[0].split('/')[3];
  return Object.hasOwn(sections,id) ? id : 'loja';
}
function listen(fn) {
  window.addEventListener('hashchange',fn);
  return () => window.removeEventListener('hashchange',fn);
}

function Field({label,name,hint,multiline,wide,...input}) {
  const id = 'gcfg-'+name;
  const attrs = {...input,name,id,'aria-describedby':hint ? id+'-hint' : undefined};
  return <div className={'gcfg-field'+(wide?' gcfg-wide':'')}>
    <label htmlFor={id}>{label}</label>
    {multiline ? <textarea rows="2" {...attrs}/> : <input {...attrs}/>}
    {hint && <small id={id+'-hint'}>{hint}</small>}
  </div>;
}

function AccountSettings({store}) {
  const {demo,recovery,user} = store;
  const [pending,setPending] = useState('');
  const [notice,setNotice] = useState('');
  const [error,setError] = useState('');
  const lock = useRef(false);
  async function act(type) {
    if (lock.current) return;
    lock.current = true; setPending(type); setNotice(''); setError('');
    try {
      if (type === 'password') {
        await store.requestPassword(user.email);
        setNotice('Solicitação enviada. Confira sua caixa de entrada e a pasta de spam para redefinir a senha.');
      } else await store.signOut();
    } catch (e) { setError(e.message || 'A operação não foi concluída. Tente novamente.'); }
    finally { lock.current=false; setPending(''); }
  }
  return <section className="gcfg-panel">
    <h2>Minha conta</h2>
    {recovery || demo ? <><p className="gcfg-desc">{recovery
      ? 'Esta cópia restaurada está aberta somente para consulta neste computador.'
      : 'Você está na demonstração. Os dados ficam neste navegador. Entre com sua conta no painel da loja para gerenciar sua senha.'}</p>
      {demo && window.__GRIFF_RUNTIME__?.mode === 'supabase' && <a className="ad-button secondary" href="?admin=1#/admin">Abrir login da equipe</a>}</> :
      <><dl className="gcfg-data-list">
        <div><dt>E-mail de acesso</dt><dd>{user?.email}</dd></div>
        <div><dt>Perfil da equipe</dt><dd>{{gerencia:'Gerência',estoque:'Estoque',caixa:'Caixa'}[user?.role] || 'Equipe'}</dd></div>
      </dl>
      {store.requestPassword && user?.email && <div className="gcfg-account-action"><h3>Senha de acesso</h3>
        <p>Receba no seu e-mail um link para escolher uma nova senha.</p>
        <button type="button" className="ad-button secondary" disabled={!!pending} onClick={()=>act('password')}>
          {pending==='password'?'Solicitando…':'Enviar link para redefinir senha'}</button>
      </div>}
      {store.signOut && <button type="button" className="gcfg-link" disabled={!!pending} onClick={()=>act('logout')}>Sair da conta</button>}
      {notice && <p role="status" className="gcfg-notice">{notice}</p>}{error && <p role="alert" className="ad-error">{error}</p>}
      </>}
  </section>;
}

export function useSettingsDraft() {
  const [edits,setEdits] = useState({});
  const dirty=Object.keys(edits).length>0;
  useEffect(()=>{
    if (!dirty) return;
    const warn=e=>{e.preventDefault();e.returnValue='';};
    window.addEventListener('beforeunload',warn);
    return ()=>window.removeEventListener('beforeunload',warn);
  },[dirty]);
  return {edits,setEdits};
}

export default function SettingsPage({inventoryRows,onExport,draft}) {
  const store = useStore();
  const {state,recovery} = store;
  const canManageTeam = !recovery && (store.user?.role === 'gerencia' || store.demo);
  const section = useSyncExternalStore(listen,sectionFromUrl);
  const meta = sections[section];
  const {edits,setEdits} = draft;
  const [feedback,setFeedback] = useState({});
  const [saving,setSaving] = useState(false);
  const lock = useRef(false);
  const saved = {...state.settings,instagram:getInstagramSetting(state.settings),
    checkoutWhatsApp:getCheckoutPhone(state.settings,window.__GRIFF_RUNTIME__?.checkoutWhatsApp || '')};
  const original = key=>String(saved[key] ?? '');
  const value = key=>edits[key]?.value ?? original(key);
  const changedKeys = id => (sections[id].fields || []).filter(key=>edits[key] && value(key)!==original(key));
  const changes = changedKeys(section);

  function change(key,next) {
    setEdits(prev=>{
      const result={...prev};
      if (next===original(key)) delete result[key];
      else result[key]={base:prev[key]?.base ?? original(key),value:next};
      return result;
    });
    setFeedback(prev=>({...prev,[section]:null}));
  }
  function clearFields(keys) {
    setEdits(prev=>{const result={...prev};keys.forEach(key=>delete result[key]);return result;});
  }
  async function submit(event) {
    event.preventDefault();
    if (recovery || lock.current || !changes.length) return;
    const report = (message,error=false)=>setFeedback(prev=>({...prev,[section]:{message,error}}));
    if (changes.some(key=>edits[key].base !== original(key))) {
      report('O valor salvo foi alterado em outra sessão. Descarte as alterações desta seção para revisar os dados atuais.',true); return;
    }
    const patch=Object.fromEntries(changes.map(key=>[key,value(key).trim()]));
    if (Object.hasOwn(patch,'lowStock')) patch.lowStock=Number(patch.lowStock);
    if (patch.checkoutWhatsApp && !normalizeCheckoutSetting(patch.checkoutWhatsApp)) {
      report('Confira o WhatsApp de pedidos. Use DDD e número no Brasil, ou + e o código do país para números internacionais.',true); return;
    }
    if (patch.instagram && !normalizeInstagramProfile(patch.instagram)) {
      report('Informe um perfil do Instagram, por exemplo @griff.casual.',true); return;
    }
    if (patch.instagram === '') patch.instagram=null;
    lock.current=true; setSaving(true); report('');
    try {
      await store.run('settings.save',patch);
      setEdits(prev=>{
        const remaining={...prev};
        for (const key of changes) if (remaining[key]===edits[key]) delete remaining[key];
        return remaining;
      });
      report('Alterações salvas.');
    } catch(e) {report(e.message || 'Não foi possível salvar. Suas alterações continuam neste formulário.',true);}
    finally {lock.current=false;setSaving(false);}
  }
  const field = key => ({name:key,value:value(key),onChange:e=>change(key,e.target.value)});
  const destination = normalizeCheckoutSetting(value('checkoutWhatsApp'));
  const limit=Number(value('lowStock'));
  const validLimit=value('lowStock')!=='' && Number.isInteger(limit) && limit>=0 && limit<=1000;
  const lowCount=validLimit ? inventoryRows.filter(v=>v.product.status==='active' && v.available<=limit).length : null;

  return <div className="gcfg">
    <header className="gcfg-heading"><h1>Configurações</h1></header>
    <nav className="gcfg-nav" aria-label="Seções das configurações">{Object.entries(sections).filter(([id])=>id!=='equipe' || canManageTeam).map(([id,s])=>
      <a key={id} href={'#/admin/settings/'+id} aria-current={section===id?'page':undefined}>
        {s.label}{changedKeys(id).length>0 && <span className="gcfg-dot" aria-label="Alterações pendentes"> •</span>}
      </a>)}</nav>
    {meta.fields && <section className="gcfg-panel" aria-labelledby="gcfg-title">
      <h2 id="gcfg-title">{meta.title}</h2><p className="gcfg-desc">{meta.description}</p>
      <form onSubmit={submit}>
        <fieldset disabled={!!recovery || saving || store.busy}>
          <legend className="gcfg-sr">{meta.title}</legend>
          <div className="gcfg-fields">
            {section==='loja' && <>
              <Field label="Nome da loja" {...field('name')} required maxLength={100} wide hint="Usado no painel e nos comprovantes."/>
              <Field label="E-mail de contato interno" {...field('email')} type="email" maxLength={180}/>
              <Field label="Telefone interno" {...field('phone')} type="tel" maxLength={30}/>
              <Field label="Endereço comercial" {...field('address')} multiline maxLength={500} wide/>
            </>}
            {section==='canais' && <>
              <Field label="WhatsApp de pedidos" {...field('checkoutWhatsApp')} type="tel" maxLength={30} placeholder="(92) 99999-0000" wide
                hint="Use DDD e número no Brasil. Para outro país, inclua + e o código internacional."/>
              {changes.includes('checkoutWhatsApp') && destination!==null && <p className="gcfg-channel-preview gcfg-wide">{destination
                ? 'Ao salvar, a sacola enviará os pedidos para '+destination+'.'
                : 'Ao salvar, o envio de pedidos pelo WhatsApp ficará desativado.'}</p>}
              <Field label="Perfil do Instagram" {...field('instagram')} maxLength={200} placeholder="@griff.casual" wide
                hint="Aceita @usuário ou o link do perfil. Deixe um canal vazio para ocultá-lo da vitrine."/>
            </>}
            {section==='estoque' && <>
              <Field label="Limite por variação (unidades)" {...field('lowStock')} type="number" inputMode="numeric" min="0" max="1000" step="1" required
                hint="O alerta aparece quando o saldo vendável chega a este valor ou fica abaixo dele."/>
              {lowCount!==null && <div className="gcfg-stock-preview" role="status"><strong>{lowCount}</strong>
                <span>{lowCount===1?'variação ativa em alerta':'variações ativas em alerta'} com este limite</span></div>}
            </>}
          </div>
        </fieldset>
        {recovery ? <p className="gcfg-readonly">Cópia restaurada · somente leitura</p> : <footer className="gcfg-savebar">
          <span className="gcfg-save-state" role="status">{feedback[section]?.error ? '' : changes.length?'Alterações pendentes':feedback[section]?.message}</span>
          {changes.length>0 && <button type="button" className="gcfg-link" disabled={saving}
            onClick={()=>{clearFields(meta.fields);setFeedback(prev=>({...prev,[section]:{message:'Alterações descartadas.'}}));}}>Descartar alterações</button>}
          <button className="ad-button primary" disabled={saving || store.busy || !changes.length}>{saving?'Salvando…':'Salvar alterações'}</button>
        </footer>}
        {feedback[section]?.error && <p className="ad-error" role="alert">{feedback[section].message}</p>}
      </form>
    </section>}
    {section==='conta' && <AccountSettings store={store}/>}
    {section==='equipe' && (canManageTeam ? <TeamSettings store={store}/> :
      <section className="gcfg-panel"><h2>Equipe</h2><p className="gcfg-desc">{recovery
        ? 'As permissões da equipe ficam no painel da loja. A cópia restaurada contém os dados da operação.'
        : 'Entre com uma conta de gerência para administrar a equipe.'}</p></section>)}
    {section==='backup' && <div className="gcfg-backup-stack">
      <BackupPanel state={state} version={store.version}/>
      <section className="gcfg-panel"><h2>Exportação em JSON</h2><p className="gcfg-desc">Baixe os registros da loja para análise em outras ferramentas. As fotos ficam no backup completo.</p>
        <button type="button" className="ad-button secondary" onClick={onExport}>Exportar dados JSON</button></section>
    </div>}
  </div>;
}
