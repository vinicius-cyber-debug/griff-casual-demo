import React, { useState } from 'react';
import { createBackup, downloadImage, readBackup } from './backup.js';

export default function BackupPanel({state,version}) {
  const [busy,setBusy] = useState(false);
  const [status,setStatus] = useState('');
  const [error,setError] = useState('');
  async function act(work) {
    setBusy(true); setStatus('Conferindo os registros…'); setError('');
    try { await work(); } catch(e) { setStatus(''); setError(e.message || 'Não foi possível concluir a cópia.'); }
    finally { setBusy(false); }
  }
  function save() {
    return act(async () => {
      const projectUrl = window.__GRIFF_RUNTIME__?.url;
      const bytes = await createBackup({version,state}, ref=>downloadImage(ref,projectUrl,document.baseURI),
        (i,total)=>setStatus('Copiando foto '+i+' de '+total+'…'));
      await readBackup(bytes);
      const url = URL.createObjectURL(new Blob([bytes],{type:'application/zip'}));
      const link = document.createElement('a');
      link.href = url; link.download = 'griff-backup-'+new Date().toISOString().replace(/[:.]/g,'-')+'.zip';
      document.body.append(link); link.click(); link.remove(); setTimeout(()=>URL.revokeObjectURL(url),60000);
      setStatus('Cópia conferida e pronta para baixar.');
    });
  }
  function check(file) {
    if (!file) return;
    return act(async () => {
      if (file.size > 200 * 1024 * 1024) throw new Error('O limite por arquivo é 200 MB.');
      const {snapshot,manifest} = await readBackup(new Uint8Array(await file.arrayBuffer()));
      setStatus('Cópia íntegra · '+snapshot.state.orders.length+' pedidos · '+snapshot.state.products.length+' produtos · '+snapshot.state.customers.length+' clientes cadastrados · '+manifest.images.length+' imagens.');
    });
  }
  return <section className="ad-card ad-access-card"><h2>Backup da loja</h2>
    <p>Guarde o ZIP em um local privado. Ele contém os registros de clientes, vendas, estoque e os arquivos das fotos.</p>
    <button className="ad-button secondary" disabled={busy} onClick={save}>Baixar backup completo</button>
    <label className="ad-button secondary">Verificar um backup
      <input className="ad-file-hidden" type="file" accept=".zip,application/zip" disabled={busy} onChange={e=>{const file=e.target.files[0];e.target.value='';check(file);}}/>
    </label>
    {status && <p role="status">{status}</p>}{error && <p className="ad-error" role="alert">{error}</p>}
  </section>;
}
