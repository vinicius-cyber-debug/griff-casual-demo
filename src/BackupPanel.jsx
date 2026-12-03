import React, { useRef, useState } from 'react';
import { createBackup, downloadImage, readBackup } from './backup.js';
import './settings-backup.css';

function archiveContents({snapshot, manifest}) {
  const {orders, products, customers} = snapshot.state;
  return [
    [orders.length, 'pedido', 'pedidos'],
    [products.length, 'produto', 'produtos'],
    [customers.length, 'cliente', 'clientes'],
    [manifest.images.length, 'imagem', 'imagens']
  ].map(([count, one, many]) => count.toLocaleString('pt-BR') + ' ' + (count === 1 ? one : many)).join(' · ');
}

function downloadZip(bytes) {
  const url = URL.createObjectURL(new Blob([bytes], {type:'application/zip'}));
  const link = document.createElement('a');
  link.href = url;
  link.download = 'griff-backup-' + new Date().toISOString().replace(/[:.]/g,'-') + '.zip';
  try {
    document.body.append(link);
    link.click();
  } finally {
    link.remove();
    setTimeout(() => URL.revokeObjectURL(url), 60000);
  }
}

export default function BackupPanel({state, version}) {
  const picker = useRef(null);
  const lock = useRef(false);
  const [busy, setBusy] = useState(false);
  const [progress, setProgress] = useState(null);
  const [notice, setNotice] = useState(null);

  async function operate(file) {
    if (lock.current) return;
    lock.current = true;
    setBusy(true);
    setProgress(null);
    setNotice({title:file ? 'Verificando o arquivo…' : 'Preparando o backup…'});
    try {
      let bytes;
      if (file) {
        if (file.size > 200 * 1024 * 1024) {
          setNotice({error:true, title:'O ZIP excede o limite de 200 MB.'});
          return;
        }
        bytes = new Uint8Array(await file.arrayBuffer());
      } else {
        const loadImage = ref => downloadImage(ref, window.__GRIFF_RUNTIME__?.url, document.baseURI);
        bytes = await createBackup({version, state}, loadImage, (current,total) => setProgress({current,total}));
        setProgress(null);
        setNotice({title:'Conferindo a integridade do backup…'});
      }
      const archive = await readBackup(bytes);
      if (!file) downloadZip(bytes);
      setNotice({
        title:file ? 'Integridade do backup confirmada' : 'Download do backup iniciado',
        detail:archiveContents(archive),
        name:file?.name
      });
    } catch {
      setNotice({error:true, title:file
        ? 'Não foi possível verificar o arquivo. Selecione um ZIP completo exportado pela Griff.'
        : 'Não foi possível concluir o backup. Confira a conexão e a disponibilidade das fotos e tente novamente.'});
    } finally {
      lock.current = false;
      setBusy(false);
      setProgress(null);
    }
  }

  return <section className="ad-card gcfg-backup" aria-labelledby="gcfg-backup-title">
    <h2 id="gcfg-backup-title">Backup completo</h2>
    <p>O ZIP reúne os registros da loja e as fotos. Guarde a cópia em um local privado.</p>
    <div className="gcfg-backup-actions">
      <button type="button" className="ad-button primary" disabled={busy} onClick={() => operate()}>Baixar backup completo</button>
      <button type="button" className="ad-button secondary" disabled={busy} onClick={() => picker.current?.click()}>Verificar um backup</button>
      <input type="file" hidden ref={picker} accept=".zip,application/zip" onChange={event => {
        const file = event.target.files[0];
        event.target.value = '';
        if (file) operate(file);
      }}/>
    </div>
    <small className="gcfg-backup-hint">A verificação confere o arquivo neste dispositivo. Limite de 200 MB.</small>
    <div role="status" aria-live="polite" aria-atomic="true">
      {notice && !notice.error && <div className="gcfg-backup-notice">
        <strong>{notice.title}</strong>
        {notice.name && <span>{notice.name}</span>}
        {notice.detail && <span>{notice.detail}</span>}
      </div>}
    </div>
    {progress && <label className="gcfg-backup-progress">
      Copiando foto {progress.current} de {progress.total}
      <progress value={progress.current - 1} max={progress.total}/>
    </label>}
    {notice?.error && <p className="gcfg-backup-error" role="alert">{notice.title}</p>}
  </section>;
}
