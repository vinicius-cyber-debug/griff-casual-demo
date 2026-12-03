import { readFile, writeFile, mkdtemp, rename, lstat, cp, rm } from 'node:fs/promises';
import { resolve, join, dirname, extname } from 'node:path';
import { fileURLToPath } from 'node:url';
import { createServer } from 'node:http';
import { readBackup, createBackup, downloadImage, safeImageSource } from '../src/backup.js';

const root = fileURLToPath(new URL('../',import.meta.url));
const [command,input,destination,projectUrl,storefrontUrl] = process.argv.slice(2);
const site = join(root,'dist');
const requireInput = (value, message) => { if (!value) throw new Error(message); };
const types = {'.html':'text/html; charset=utf-8','.svg':'image/svg+xml','.css':'text/css','.js':'text/javascript','.json':'application/json','.jpg':'image/jpeg','.png':'image/png','.webp':'image/webp'};

async function restore() {
  requireInput(destination,'Informe o ZIP e uma nova pasta de destino.');
  const source = await lstat(input);
  requireInput(source.isFile() && source.size <= 200 * 1024 * 1024,'Arquivo ZIP inválido ou maior que 200 MB.');
  const {restored,manifest,files,mapped} = await readBackup(await readFile(input));
  await lstat(join(site,'assets','app.js')).catch(()=>{ throw new Error('Execute npm run build para preparar o painel de conferência.'); });
  const target = resolve(destination);
  if (await lstat(target).catch(e=>e.code==='ENOENT' ? null : Promise.reject(e))) throw new Error('Escolha uma pasta que ainda não exista.');
  const staging = await mkdtemp(join(dirname(target),'.griff-restauracao-'));
  try {
    await cp(site,staging,{recursive:true});
    await writeFile(join(staging,'runtime.js'),"window.__GRIFF_RUNTIME__ = {mode:'recovery'};\n");
    const html = (await readFile(join(staging,'index.html'),'utf8')).replace(/^\s*<link[^>\n]*https:\/\/fonts\.[^>\n]+>\s*$/gm,'');
    await writeFile(join(staging,'index.html'),html);
    for (const {path} of manifest.images) await writeFile(join(staging,path),files[path],{mode:0o600});
    for (const ref of ['images/hero.jpg','images/griff-original.jpg']) await writeFile(join(staging,ref),files[mapped.get(ref)]);
    await writeFile(join(staging,'recovery-state.json'),JSON.stringify(restored),{mode:0o600});
    await rename(staging,target);
  } catch(e) { await rm(staging,{recursive:true,force:true}); throw e; }
  const s = restored.state;
  console.log('Restauração concluída. Versão '+restored.version+', '+s.products.length+' produtos, '+s.orders.length+' pedidos, '+s.customers.length+' clientes e '+manifest.images.length+' imagens.');
}

async function preview() {
  requireInput(input,'Informe a pasta restaurada.');
  const folder = resolve(input);
  await lstat(join(folder,'recovery-state.json'));
  const headers = {'Cache-Control':'no-store','X-Content-Type-Options':'nosniff','Referrer-Policy':'no-referrer',
    'Content-Security-Policy':"default-src 'self'; script-src 'self'; style-src 'self' 'unsafe-inline'; img-src 'self' data:; connect-src 'self'; form-action 'none'; frame-ancestors 'none'; base-uri 'self'"};
  const server = createServer(async(req,res) => {
    try {
      if (req.headers.host !== '127.0.0.1:'+server.address().port || !['GET','HEAD'].includes(req.method)) throw new Error();
      const path = new URL(req.url,'http://127.0.0.1').pathname;
      const name = path === '/' ? 'index.html' : path.slice(1);
      if (!/^(?:index\.html|favicon\.svg|runtime\.js|recovery-state\.json|assets\/app\.(?:js|css)|images\/[\w-][\w.-]*\.(?:jpg|jpeg|png|webp))$/.test(name)) throw new Error();
      const data = await readFile(join(folder,name));
      res.writeHead(200,{...headers,'Content-Type':types[extname(name)]}); res.end(req.method==='HEAD'?undefined:data);
    } catch { res.writeHead(404,headers); res.end(); }
  });
  server.listen(0,'127.0.0.1',()=>console.log('http://127.0.0.1:'+server.address().port+'/#/admin'));
}

try {
  if (command === 'restore') await restore();
  else if (command === 'preview') await preview();
  else if (command === 'capture') {
    requireInput(input && destination && projectUrl,'Informe snapshot, ZIP de destino e URL do projeto.');
    const snapshot = JSON.parse(await readFile(input,'utf8'));
    const bytes = await createBackup(snapshot, async ref => !storefrontUrl && safeImageSource(ref,projectUrl) === 'static'
      ? readFile(join(root,'public',ref)) : downloadImage(ref,projectUrl,storefrontUrl));
    await readBackup(bytes);
    await writeFile(destination,bytes,{flag:'wx',mode:0o600});
    console.log('Backup gravado e verificado.');
  } else throw new Error('Escolha restore ou preview.');
} catch(e) { console.error(e.message); process.exitCode = 1; }
