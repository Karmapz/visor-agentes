// Pruebas con puertos efímeros en la interfaz local. Nunca se pide abrir el navegador.
import {test} from 'node:test';
import {VERSION, ROTULO} from '../visor/version.mjs';
import assert from 'node:assert/strict';
import {spawn,execFileSync,spawnSync} from 'node:child_process';
import {once} from 'node:events';
import {createServer} from 'node:http';
import {fileURLToPath} from 'node:url';
import {existsSync,readdirSync} from 'node:fs';
import path from 'node:path';
import {temporal,entorno,puertoLibre,hasta} from './entorno.mjs';

const servidor=fileURLToPath(new URL('../visor/servidor.mjs',import.meta.url));
function muestra(t) {
  const dir=temporal(t), archivo=path.join(dir,'demo.jsonl');
  const simular=fileURLToPath(new URL('../visor/demo.mjs',import.meta.url));
  execFileSync(process.execPath,[simular,'--agentes','5','--salida',archivo],{
    cwd:dir, env:{HOME:dir,USERPROFILE:dir,...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})},
  });
  return archivo;
}

async function segundo(t,puerto,args=[]){
  const dir=temporal(t);
  const env={HOME:dir,USERPROFILE:dir,LOCALAPPDATA:dir,APPDATA:dir,TEMP:dir,TMP:dir,TMPDIR:dir};
  if(process.platform==='win32')env.SystemRoot=process.env.SystemRoot;
  const hijo=spawn(process.execPath,[servidor,'--port',String(puerto),'--dir',path.join(dir,'datos'),...args],
    {env,cwd:dir,timeout:4500});
  let salida='';
  for(const s of [hijo.stdout,hijo.stderr])s.on('data',d=>{salida+=String(d);});
  const [codigo,senal]=await once(hijo,'close');
  assert.equal(senal,null);
  return {codigo,salida,archivos:readdirSync(dir)};
}

test('Otro servicio local también puede decir OK. No abrirlo ni crear datos',async t=>{
  const otro=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({ok:true,modo:'en vivo'}));
  });
  otro.listen(0,'127.0.0.1');await once(otro,'listening');
  t.after(()=>otro.close());
  for(const opciones of [[],['--grabar']]){
    const r=await segundo(t,otro.address().port,opciones);
    assert.equal(r.codigo,1);
    assert.match(r.salida,/ocupado/i);
    assert.deepEqual(r.archivos,[]);
  }
});

test('Solo se reutiliza una ejecución en vivo compatible, sin cambiar ajustes',async t=>{
  const e=await entorno(t);
  const compatible=await segundo(t,e.puerto);
  assert.equal(compatible.codigo,0);
  assert.match(compatible.salida,/ya está en marcha/);
  assert.deepEqual(compatible.archivos,[]);
  for(const args of [['--demo'],['--repetir',muestra(t)],['--grabar'],['--espera-permiso','0'],['--actualizar-conexiones']]){
    const r=await segundo(t,e.puerto,args);
    assert.equal(r.codigo,1);
    assert.match(r.salida,/ocupado/i);
    assert.deepEqual(r.archivos,[]);
  }
  assert.equal(existsSync(path.join(e.dir,'.claude')),false);
  assert.equal((await (await e.solicitar('/salud')).json()).modo,'en vivo');
});

test('El modo de repetición no se confunde con una sesión en vivo',async t=>{
  const e=await entorno(t,{args:['--repetir',muestra(t),'--bucle']});
  const r=await segundo(t,e.puerto);
  assert.equal(r.codigo,1);
  assert.match(r.salida,/ocupado/i);
  assert.deepEqual(r.archivos,[]);
  assert.equal((await (await e.solicitar('/salud')).json()).modo,'repetición');
});

test('Demo: seis agentes sintéticos, cero conexiones o efectos fuera de memoria', async t=>{
  const e=await entorno(t,{args:['--demo','--velocidad','8'],sinClave:true});
  const salud=await (await e.solicitar('/salud')).json();
  assert.equal(salud.modo,'demo');
  const pagina=await (await e.solicitar('/',undefined,false)).text();
  assert.equal(salud.version,VERSION);
  assert.equal(ROTULO,'0.50 RC.3');
  assert.ok(pagina.includes('<meta name="application-version" content="'+salud.version+'">'));
  assert.ok(pagina.includes('<span>'+ROTULO+'</span>'));
  assert.match(pagina,/github.com\/Karmapz\/visor-agentes/);
  assert.equal(salud.grabando,false);
  const f=await hasta(e.foto,f=>f.sesiones.some(s=>s.agentes.length===6),'seis agentes ficticios',5000);
  assert.equal(f.modo,'demo');
  assert.equal(f.sesiones.length,1);
  assert.match(f.sesiones[0].id,/^demo-/);
  assert.equal((await e.solicitar('/hook',{hook_event_name:'SessionStart'})).status,409);
  assert.equal((await e.solicitar('/canales',{todas:true,accion:'conectar'})).status,409);
  assert.deepEqual(await (await e.solicitar('/canales')).json(),{todas:false,carpetas:[]});
  assert.equal((await e.solicitar('/ajustes',{espera:30})).status,409);
  assert.equal((await e.presencia()).status,409);
  assert.equal(await e.responder('no-hay','allow'),409);
  assert.equal((await (await e.solicitar('/salud')).json()).permisos,0);
  await e.terminar();
  assert.deepEqual(readdirSync(e.dir),[]);
});

test('Una orden de lectura incompleta o contradictoria nunca abre el modo en vivo', async t=>{
  for(const args of [
    ['--repetir'], ['--repetir','--bucle'], ['--repetir','no-existe.jsonl'],
    ['--demo','--repetir',muestra(t)], ['--demo','--grabar'], ['--demo','--actualizar-conexiones'],
    ['--demo','--velocidad','-3'], ['--demo','--espera-permiso','0'],
    ['--demoo'], ['--demo','--port','1'], ['--repetir=sesion.jsonl'],
    ['--espera-permiso','no'], ['--espera-permiso','-1'], ['--espera-permiso','999']
  ]){
    const r=await segundo(t,await puertoLibre(),args);
    assert.ok(r.codigo>0,args.join(' '));
    assert.deepEqual(r.archivos,[]);
    assert.doesNotMatch(r.salida,/Visor en http/);
    assert.doesNotMatch(r.salida,/\bat (?:file:|node:)/);
  }
});

test('El generador explícito no escribe dos salidas distintas en una misma ruta',t=>{
  const dir=temporal(t),simular=fileURLToPath(new URL('../visor/demo.mjs',import.meta.url));
  const r=spawnSync(process.execPath,[simular,'--salida','salida.txt'],{
    cwd:dir, env:{HOME:dir,USERPROFILE:dir,...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})},
  });
  assert.ok(r.status>0);
  assert.deepEqual(readdirSync(dir),[]);
});

test('No se reutiliza por error una versión anterior aunque sea el mismo servicio', async t=>{
  const viejo=createServer((req,res)=>{
    res.writeHead(200,{'content-type':'application/json'});
    res.end(JSON.stringify({servicio:'visor',ok:true,modo:'en vivo',version:'0.13',grabando:false}));
  });
  viejo.listen(0,'127.0.0.1');await once(viejo,'listening');
  t.after(()=>viejo.close());
  const r=await segundo(t,viejo.address().port);
  assert.equal(r.codigo,1);
  assert.match(r.salida,/ocupado/);
  assert.deepEqual(r.archivos,[]);
});
