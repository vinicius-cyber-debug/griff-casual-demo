import React, {useEffect,useState} from 'react';
const readOnly = async () => { throw new Error('Esta cópia de restauração está aberta somente para conferência.'); };
export default function RecoveryStore({context:Context, children}) {
  const [snapshot,setSnapshot] = useState(null);
  const [error,setError] = useState('');
  async function refresh() {
    try {
      const response = await fetch('./recovery-state.json',{cache:'no-store'});
      if (!response.ok) throw new Error('Não foi possível abrir os registros restaurados.');
      setSnapshot(await response.json()); setError('');
    } catch(e) { setError(e.message); }
  }
  useEffect(()=>{refresh();},[]);
  return <Context.Provider value={{state:snapshot?.state,version:snapshot?.version,loading:!snapshot&&!error,
    recovery:true,demo:false,error,refresh,run:readOnly,upload:readOnly,submitWhatsApp:readOnly}}>
    <p className="ad-recovery-banner" role="status">Cópia restaurada · somente leitura</p>{children}
  </Context.Provider>;
}
