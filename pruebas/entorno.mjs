/**
 * Entorno local descartable. Inyecta una clave efímera, un hogar nuevo y un
 * puerto de prueba. Los avisos son objetos en memoria, no órdenes de trabajo.
 */
import { spawn } from 'node:child_process';
import { randomBytes } from 'node:crypto';
import { mkdtempSync, rmSync } from 'node:fs';
import { once } from 'node:events';
import { createServer } from 'node:net';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { setTimeout as espera } from 'node:timers/promises';

const servidor = fileURLToPath(new URL('../visor/servidor.mjs', import.meta.url));
export function temporal(t) {
  const casa = mkdtempSync(path.join(tmpdir(), 'visor ensayo '));
  t.after(() => rmSync(casa, { recursive: true, force:true }));
  return casa;
}

export async function puertoLibre() {
  const s = createServer();
  s.listen(0, '127.0.0.1'); await once(s, 'listening');
  const p = s.address().port;
  s.close(); await once(s, 'close');
  return p;
}
export async function hasta(consulta, condicion, etiqueta, limite=3000) {
  const vence = Date.now()+limite;
  do {
    const x = await consulta();
    if (condicion(x)) return x;
    await espera(12);
  } while(Date.now()<vence);
  throw new Error('No se observó: '+etiqueta);
}

export async function entorno(t, {args=[], preparar, sinClave=false}={}) {
  // Windows mantiene bloqueado el directorio de trabajo de un proceso vivo.
  // Cerrar sus conexiones y esperar su salida ANTES de retirar el perfil.
  const dir = mkdtempSync(path.join(tmpdir(), 'visor ensayo '));
  let cerrar;
  t.after(async()=>{
    try { await cerrar?.(); }
    finally { rmSync(dir,{recursive:true,force:true,maxRetries:4,retryDelay:120}); }
  });
  const puerto = await puertoLibre();
  let clave = randomBytes(24).toString('hex');
  const url='http://127.0.0.1:'+puerto;
  if (preparar) preparar(dir,puerto,clave);
  const env = {
    HOME:dir, USERPROFILE:dir, LOCALAPPDATA:dir, APPDATA:dir, TEMP:dir,TMP:dir,TMPDIR:dir, VISOR_CLAVE:clave,
    ...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{}),
  };
  if(sinClave) delete env.VISOR_CLAVE;
  const hijo=spawn(process.execPath,[servidor,'--sin-grabar','--port',String(puerto),...args],{env,cwd:dir,stdio:['ignore','pipe','ignore']});
  let salida=''; hijo.stdout.on('data',x=>salida+=x);
  const conexiones=new Map();
  const desconectar=pagina=>{conexiones.get(pagina)?.control.abort();conexiones.delete(pagina);};
  const terminar=async()=>{
    for(const pagina of conexiones.keys())desconectar(pagina);
    if(hijo.exitCode===null&&hijo.signalCode===null){const salida=once(hijo,'exit');hijo.kill();await salida;}
  };
  cerrar=terminar;
  let pantalla, base='', cookie={};
  const solicitar=(ruta,dato,autenticada=true)=>fetch(url+(/^\/(hook|salud)\b/.test(ruta)?'':base)+ruta,{
    method:dato===undefined?'GET':'POST',signal:AbortSignal.timeout(5000),
    headers:{...cookie,'content-type':'application/json',...(autenticada?{'x-visor-clave':pantalla}:{})},
    body:dato===undefined?undefined:JSON.stringify(dato),
  });
  await hasta(()=>solicitar('/salud').then(x=>x.json()).catch(()=>null),x=>x?.ok,'arranque');
  if(!args.includes('--demo')){
    const enlace=await hasta(()=>salida.match(/Visor en (http:\/\/\S+)/)?.[1],Boolean,'enlace privado');
    const inicio=await fetch(enlace,{redirect:'manual'});
    if(inicio.status!==303)throw Error('Falta vinculación');
    base=inicio.headers.get('location').slice(0,-1);
    cookie={cookie:inicio.headers.get('set-cookie').split(';')[0]};
  }
  pantalla=(await (await solicitar('/',undefined,false)).text()).match(/name="visor-clave" content="([^"]+)"/)[1];
  const avisar=(tipo,datos={},sesion='turno')=>solicitar('/hook?k='+clave,{
    session_id:sesion,hook_event_name:tipo,cwd:dir,...datos
  }).then(x=>x.text());
  const foto=()=>solicitar('/foto').then(x=>x.json());
  const pendiente=async (id,sid='turno')=>{
    const buscar=()=>foto().then(f=>f.sesiones.find(s=>s.id===sid)?.necesita.find(n=>n.tuid===id&&n.pid));
    return hasta(buscar, x=>!!x, 'solicitud en curso '+id);
  };
  const responder=(id,decision,opcion,pagina='prueba')=>solicitar('/responder',{id,decision,opcion,pagina}).then(r=>r.status);
  const presencia=async (visible=true,responder=true,pagina='prueba',privado=false)=>{
    if(!conexiones.has(pagina) && !args.includes('--demo') && !args.includes('--repetir')){
      const control=new AbortController();
      const r=await fetch(url+base+'/eventos?pagina='+encodeURIComponent(pagina),{headers:cookie,signal:control.signal});
      if (!r.ok) throw new Error('No hay señal de prueba.');
      // Conservar la respuesta SSE mientras la ventana simulada siga abierta.
      conexiones.set(pagina,{control,respuesta:r});
    }
    return solicitar('/presencia',{pagina,visible,responder,privado});
  };
  return {dir,puerto,clave,base,avisar,solicitar,foto,pendiente,presencia,responder,terminar,desconectar};
}
