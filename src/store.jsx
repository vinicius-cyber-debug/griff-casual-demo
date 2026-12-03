import React, { createContext, useContext, useEffect, useRef, useState } from 'react';
import { applyCommand, demoState } from './domain.js';
import { emptyState, orderQuote } from './domain.js';
import { acceptWhatsAppRequest, replayWhatsAppConversion } from './whatsapp-requests.js';
import { createClient } from '@supabase/supabase-js';
import { storefrontCategories } from './catalog.js';

import RecoveryStore from './RecoveryStore.jsx';
const StoreContext = createContext(null);
const serverMode = window.__GRIFF_RUNTIME__?.mode === 'server';
function database() { return new Promise((resolve, reject) => { const request = indexedDB.open('griff-admin-demo', 1); request.onupgradeneeded = () => request.result.createObjectStore('data'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(new Error('Seu navegador bloqueou o banco local. Habilite o armazenamento para usar a demonstração.')); }); }
async function localRead() { const db = await database(); try { return await new Promise((resolve, reject) => { const tx = db.transaction('data'); const request = tx.objectStore('data').get('state'); request.onsuccess = () => resolve(request.result); request.onerror = () => reject(request.error); }); } finally { db.close(); } }
async function localCommand(command, expected) { const db = await database(); try { return await new Promise((resolve, reject) => { const tx = db.transaction('data', 'readwrite'); const table = tx.objectStore('data'); const request = table.get('state'); let result; request.onsuccess = () => { try { const current = request.result || { version: 0, state: demoState() }; if (replayWhatsAppConversion(current.state,command) || current.state.appliedCommands.includes(command.id)) { result = current; return; } if (current.version !== expected) throw new Error('Os dados foram alterados em outra aba. Atualize o painel e tente novamente.'); const next = command.type === 'whatsapp.request' ? acceptWhatsAppRequest(current.state,command.data,'demo',orderQuote).state : applyCommand(current.state, command, { demo: true, actor: 'Administrador · demonstração' }); if (next === current.state) { result = current; return; } result = { version: current.version + 1, state: next }; table.put(result, 'state'); } catch (error) { tx.abort(); reject(error); } }; tx.oncomplete = () => resolve(result); tx.onerror = () => reject(new Error('Não foi possível salvar. O armazenamento do navegador pode estar cheio. Exporte os dados e remova imagens muito grandes.')); tx.onabort = () => reject(new Error('A operação foi cancelada; nenhum dado foi alterado.')); }); } finally { db.close(); } }
async function api(path, options = {}) { const response = await fetch(`api/${path}`, { credentials: 'same-origin', ...options }); const result = await response.json().catch(() => ({ error: 'Resposta inválida do servidor.' })); if (!response.ok) throw new Error(result.error || 'Não foi possível concluir a operação.'); return result; }
function DemoStoreProvider({ children }) {
  const [snapshot, setSnapshot] = useState(null); const [error, setError] = useState(''); const [busy, setBusy] = useState(false); const [user, setUser] = useState(null); const reference = useRef(null); const lock = useRef(false);
  async function refresh() { setError(''); try { let result; if (serverMode) { const session = await api('session'); setUser(session.user); result = await api('state'); } else { result = await localRead(); if (!result) { const initial = { version: 0, state: demoState() }; const db = await database(); await new Promise((resolve, reject) => { const tx = db.transaction('data', 'readwrite'); tx.objectStore('data').add(initial, 'state'); tx.oncomplete = resolve; tx.onerror = () => reject(tx.error); }); db.close(); result = await localRead(); } } reference.current = result; setSnapshot(result); } catch (e) { setError(e.message); } }
  useEffect(() => { refresh(); const handler = () => { if (!lock.current) refresh(); }; window.addEventListener('focus', handler); return () => window.removeEventListener('focus', handler); }, []);
  async function run(type, data) { if (lock.current) throw new Error('Aguarde a operação em andamento.'); lock.current = true; setBusy(true); try { const command = { id: crypto.randomUUID(), type, data }; const current = reference.current; if (!current) throw new Error('Aguarde o carregamento dos dados.'); const result = serverMode ? await api('commands', { method: 'POST', headers: { 'Content-Type': 'application/json', 'X-Griff-Admin': '1' }, body: JSON.stringify({ ...command, expectedVersion: current.version }) }) : await localCommand(command, current.version); reference.current = result; setSnapshot(result); return result.state; } catch (e) { if (e.status === 409 || /outra aba|outra sessão|atualize/i.test(e.message)) await refresh(); throw e; } finally { lock.current = false; setBusy(false); } }
  async function upload(files) { const ready = []; for (const file of files) { if (!['image/jpeg', 'image/png', 'image/webp'].includes(file.type) || file.size > 5 * 1024 * 1024) throw new Error('Envie JPG, PNG ou WebP de até 5 MB.'); const bitmap = await createImageBitmap(file); const scale = Math.min(1, 1600 / Math.max(bitmap.width, bitmap.height)); const canvas = document.createElement('canvas'); canvas.width = Math.max(1, Math.round(bitmap.width * scale)); canvas.height = Math.max(1, Math.round(bitmap.height * scale)); const context = canvas.getContext('2d'); context.fillStyle = '#fff'; context.fillRect(0, 0, canvas.width, canvas.height); context.drawImage(bitmap, 0, 0, canvas.width, canvas.height); bitmap.close(); const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/jpeg', .85)); if (!blob || blob.size > 1500000) throw new Error('A imagem é muito grande. Reduza a resolução e tente novamente.'); if (serverMode) { const body = new FormData(); body.append('image', blob, file.name.replace(/\.[^.]+$/, '') + '.jpg'); const result = await api('media', { method: 'POST', headers: { 'X-Griff-Admin': '1' }, body }); ready.push({ name: file.name, url: result.url }); } else { const url = await new Promise((resolve, reject) => { const reader = new FileReader(); reader.onload = () => resolve(reader.result); reader.onerror = reject; reader.readAsDataURL(blob); }); ready.push({ name: file.name, url }); } } await run('media.add', { media: ready }); return ready; }
  async function submitWhatsApp(input) {
    if (serverMode) return api('whatsapp-requests', {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input)});
    const next = await run('whatsapp.request',input);
    const reference = next.whatsappRequests?.find(x => x.key === input.key)?.reference || next.orders.find(o => o.whatsappSubmissionId === input.key)?.whatsappReference;
    return {reference};
  }
  return <StoreContext.Provider value={{ state: snapshot?.state, version: snapshot?.version, loading: !snapshot && !error, error, busy, user, demo: !serverMode, run, upload, refresh, submitWhatsApp }}>{children}</StoreContext.Provider>;
}
export function useStore() { return useContext(StoreContext); }

const runtime = window.__GRIFF_RUNTIME__ || {};
const cloudEnabled = runtime.mode === 'supabase' && runtime.url && runtime.publishableKey && new URLSearchParams(location.search).get('demo') !== '1';
const supabase = cloudEnabled ? createClient(runtime.url, runtime.publishableKey, { auth: { persistSession: true, autoRefreshToken: true, detectSessionInUrl: true } }) : null;
async function cloudAPI(path, token, options = {}) {

  const response = await fetch(`${runtime.url}/functions/v1/${runtime.functionName || 'griff-admin'}/${path}`, { ...options, headers: { apikey: runtime.publishableKey, ...(token ? { Authorization: `Bearer ${token}` } : {}), ...options.headers } });
  const result = await response.json().catch(() => ({ error: 'O servidor retornou uma resposta inválida.' }));
  if (!response.ok) { const error = new Error(result.error || 'Não foi possível acessar o servidor.'); error.status = response.status; throw error; }
  return result;
}
function PublicCloudStore({ children }) {
  const [state, setState] = useState(null);
  const [error, setError] = useState('');
  const generation = useRef(0);
  async function refresh() {
    const stamp = ++generation.current;
    setError('');
    try {
      const catalog = await cloudAPI('catalog');
      if (stamp !== generation.current) return;
      const initial = emptyState();
      setState({ ...initial, ...catalog, categories: storefrontCategories(catalog.products, catalog.categories),
        settings: { ...initial.settings, ...catalog.settings } });
    } catch (e) { if (stamp === generation.current) setError(e.message); }
  }
  useEffect(() => {
    refresh();
    window.addEventListener('focus', refresh);
    return () => { generation.current++; window.removeEventListener('focus', refresh); };
  }, []);
  const submitWhatsApp = input => cloudAPI('whatsapp-requests', null, {method:'POST', headers:{'Content-Type':'application/json'}, body:JSON.stringify(input)});
  return <StoreContext.Provider value={{ state, loading: !state && !error, error, demo: false, refresh, submitWhatsApp }}>{children}</StoreContext.Provider>;
}

function CloudAdminSession({ children }) {
  const [session, setSession] = useState(undefined);
  useEffect(() => {
    const { data } = supabase.auth.onAuthStateChange((_event, next) => setSession(next));
    return () => data.subscription.unsubscribe();
  }, []);
  return <CloudStoreProvider key={session?.user?.id || 'signed-out'} session={session}>{children}</CloudStoreProvider>;
}

function CloudStoreProvider({ session, children }) {
  const [snapshot, setSnapshot] = useState(null);
  const [user, setUser] = useState(null);
  const [error, setError] = useState('');
  const [authError, setAuthError] = useState('');
  const [busy, setBusy] = useState(false);
  const [loading, setLoading] = useState(true);
  const current = useRef(null);
  const lock = useRef(false);
  const generation = useRef(0);
  const pendingCommand = useRef(null);
  function clearAccess() {
    current.current = null;
    setSnapshot(null);
    setUser(null);
  }
  function accept(result, identity) {
    current.current = result;
    setSnapshot(result);
    setUser({ ...identity, role: result.role });
  }
  async function refresh() {
    const stamp = ++generation.current;
    setAuthError('');
    setError('');
    if (!session) {
      clearAccess();
      setLoading(session === undefined);
      return;
    }
    try {
      const info = await cloudAPI('session', session.access_token);
      const result = await cloudAPI('state', session.access_token);
      if (generation.current === stamp) accept(result, info.user);
    } catch (e) {
      if (generation.current !== stamp) return;
      clearAccess();
      if (e.status === 401 || e.status === 403) setAuthError(e.message);
      else setError(e.message);
    } finally {
      if (generation.current === stamp) setLoading(false);
    }
  }
  useEffect(() => {
    refresh();
    const focus = () => { if (!lock.current) refresh(); };
    window.addEventListener('focus', focus);
    return () => { generation.current++; window.removeEventListener('focus', focus); };
  }, [session?.access_token, session === undefined]);

  async function run(type, data) {
    if (!user || !current.current) throw new Error('Entre com uma conta autorizada.');
    if (lock.current) throw new Error('Aguarde a operação em andamento.');
    lock.current = true;
    setBusy(true);
    try {
      const { data: auth, error } = await supabase.auth.getSession();
      if (error || auth.session?.user.id !== user.id) throw new Error('Sua sessão mudou. Entre novamente.');
      const fingerprint = type + JSON.stringify(data);
      if (pendingCommand.current?.fingerprint !== fingerprint) {
        pendingCommand.current = { fingerprint, id: crypto.randomUUID() };
      }
      const result = await cloudAPI('commands', auth.session.access_token, {
        method:'POST', headers: { 'Content-Type':'application/json', 'X-Griff-Admin':'1' },
        body: JSON.stringify({ id:pendingCommand.current.id, type, data, expectedVersion:current.current.version })
      });
      pendingCommand.current = null;
      generation.current++;
      accept(result, user);
      return result.state;
    } catch (e) {
      if ([400,401,403,409].includes(e.status)) pendingCommand.current = null;
      if ([401,403,409].includes(e.status)) await refresh();
      throw e;
    } finally { lock.current = false; setBusy(false); }
  }
  async function upload(files) {if(!user)throw new Error('Entre para enviar imagens.');const ready=[];for(const file of files){if(!['image/jpeg','image/png','image/webp'].includes(file.type)||file.size>5*1024*1024)throw new Error('Use JPG, PNG ou WebP de até 5 MB.');const bitmap=await createImageBitmap(file);const factor=Math.min(1,1600/Math.max(bitmap.width,bitmap.height));const canvas=document.createElement('canvas');canvas.width=Math.max(1,Math.round(bitmap.width*factor));canvas.height=Math.max(1,Math.round(bitmap.height*factor));const ctx=canvas.getContext('2d');ctx.fillStyle='#fff';ctx.fillRect(0,0,canvas.width,canvas.height);ctx.drawImage(bitmap,0,0,canvas.width,canvas.height);bitmap.close();const blob=await new Promise(resolve=>canvas.toBlob(resolve,'image/jpeg',.85));if(!blob||blob.size>1500000)throw new Error('Reduza a imagem antes de enviar.');const body=new FormData();body.append('image',blob,file.name);const {data}=await supabase.auth.getSession();const result=await cloudAPI('media',data.session?.access_token,{method:'POST',body});ready.push({name:file.name,url:result.url});}await run('media.add',{media:ready});return ready;}
  async function signIn(email) {const redirect=`${location.origin}${location.pathname}?admin=1`;const {error}=await supabase.auth.signInWithOtp({email:email.trim(),options:{emailRedirectTo:redirect,shouldCreateUser:true}});if(error)throw new Error(error.message);}
  async function signOut(){const {error}=await supabase.auth.signOut();if(error)throw new Error(error.message);clearAccess();location.hash='/admin';}
  return <StoreContext.Provider value={{state:snapshot?.state,version:snapshot?.version,loading,error,authError,busy,user,demo:false,run,upload,refresh,signIn,signOut}}>{children}</StoreContext.Provider>;
}
export function StoreProvider({admin, children}) {
  if (runtime.mode === 'recovery' && ['127.0.0.1','localhost','[::1]'].includes(location.hostname)) return <RecoveryStore context={StoreContext}>{children}</RecoveryStore>;
  if (!cloudEnabled) return <DemoStoreProvider>{children}</DemoStoreProvider>;
  return admin ? <CloudAdminSession>{children}</CloudAdminSession> : <PublicCloudStore>{children}</PublicCloudStore>;
}
