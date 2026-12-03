import React, { useEffect, useSyncExternalStore } from 'react';
import { createRoot } from 'react-dom/client';
import Admin from './admin.jsx';
import Storefront from './Storefront.jsx';
import AdminLogin from './AdminLogin.jsx';
import { StoreProvider, useStore } from './store.jsx';

function onRouteChange(update) {
  window.addEventListener('hashchange', update);
  return () => window.removeEventListener('hashchange', update);
}
function isAdminRoute() {
  if (location.hash.startsWith('#/admin')) return true;
  const authenticationRedirect = !location.hash || /[#&](access_token|error)=/.test(location.hash);
  return authenticationRedirect && new URLSearchParams(location.search).get('admin') === '1';
}
function Router({ admin }) {
  const store = useStore();
  useEffect(() => {
    document.title = admin ? 'Griff Casual — Painel administrativo' : 'Griff Casual — Vista sua atitude.';
    window.scrollTo(0,0);
  }, [admin]);
  if (store.loading || (store.error && !store.state)) {
    if (admin) return <Admin/>;
    return <main className="ad-loading" role="status">{store.error
      ? <><h1>Não foi possível carregar a coleção.</h1><button className="ad-button primary" onClick={store.refresh}>Tentar novamente</button></>
      : 'Carregando a coleção da Griff…'}</main>;
  }
  if (!admin) return <Storefront/>;
  if (store.recovery) return <Admin key="recovery"/>;
  if (store.passwordSetup || store.passwordLinkError || (!store.demo && !store.user)) return <AdminLogin/>;
  return <Admin key={store.demo ? 'demo' : [store.user.id,store.user.role].join('/')}/>;
}
function Application() {
  const admin = useSyncExternalStore(onRouteChange, isAdminRoute);
  return <StoreProvider admin={admin}><Router admin={admin}/></StoreProvider>;
}
createRoot(document.getElementById('root')).render(<Application/>);
