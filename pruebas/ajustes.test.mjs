import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { randomBytes } from 'node:crypto';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { conectar, quitar, estado, archivoDe, AjustesRotos } from '../visor/canales.mjs';
import { temporal, entorno } from './entorno.mjs';

const ajustes = { puerto:4751, clave:randomBytes(24).toString('hex') };
const origen = {env:{TEMA:'oscuro'},hooks:{Stop:[{hooks:[{type:'command',command:'acción ajena no ejecutable'}]}]}};
const ajenos = puerto=>({env:{TEMA:'claro'},hooks:{
  Stop:[{hooks:[{type:'http',url:'http://127.0.0.1:'+puerto+'/hook-otra-aplicacion',timeout:5}]}],
  PreToolUse:[{matcher:'especial',hooks:[{type:'http',url:'http://127.0.0.1:'+puerto+'/hook',timeout:5}]}],
  SessionStart:[{hooks:[{type:'command',command:'otra-app grabadora/enviar.mjs'}]}],
}});
function escribir(dir,data){
  const f=archivoDe(dir);
  fs.mkdirSync(path.dirname(f),{recursive:true});
  fs.writeFileSync(f,typeof data==='string'?data:JSON.stringify(data));
  return f;
}
const texto=f=>fs.readFileSync(f,'utf8');
const copias=f=>fs.readdirSync(path.dirname(f)).filter(n=>n.endsWith('.bak')).map(n=>path.join(path.dirname(f),n));
test('Varias operaciones el mismo segundo nunca pisan una copia ni pierden integraciones ajenas',t=>{
  t.mock.timers.enable({apis:['Date'],now:1794499200000});
  const dir=temporal(t), f=escribir(dir,origen);
  const instantaneas=[texto(f)];conectar(f,ajustes);instantaneas.push(texto(f));
  assert.ok(estado(f,ajustes).alDia);
  quitar(f);
  assert.deepEqual(JSON.parse(texto(f)),origen);
  const guardadas=copias(f);
  assert.equal(guardadas.length,2);
  assert.deepEqual(new Set(guardadas.map(texto)),new Set(instantaneas));
  assert.ok(guardadas.every(b=>process.platform==='win32'||(fs.statSync(b).mode&0o077)===0));
});
test('Reconectar lo que ya está al día no crea otras copias ni entradas',t=>{
  const f=escribir(temporal(t),origen);
  conectar(f,ajustes);
  const original=texto(f),antes=copias(f).length;
  const r=conectar(f,ajustes);
  assert.equal(r.copia,null);
  assert.equal(copias(f).length,antes);
  assert.equal(texto(f),original);
  assert.ok(estado(f,ajustes).alDia);
});
test('Conectar y quitar conserva otros programas con direcciones o nombres parecidos',t=>{
  const d=ajenos(ajustes.puerto),f=escribir(temporal(t),d);
  assert.equal(estado(f,ajustes).conectada,false);
  assert.equal(quitar(f).n,0);
  conectar(f,ajustes);
  assert.ok(estado(f,ajustes).alDia);
  quitar(f);
  assert.deepEqual(JSON.parse(texto(f)),d);
});
test('Ni inspección ni arranque adoptan conexiones ajenas',async t=>{
  let archivo,antes;
  const e=await entorno(t,{preparar:(dir,puerto)=>{
    archivo=path.join(dir,'.claude','settings.json');
    fs.mkdirSync(path.dirname(archivo));antes=JSON.stringify(ajenos(puerto));fs.writeFileSync(archivo,antes);
  }});
  const r=await (await e.solicitar('/canales')).json();
  assert.equal(r.todas,false);
  assert.equal(texto(archivo),antes);
  assert.equal(copias(archivo).length,0);
});
test('La conexión conocida continúa funcionando aunque el Visor se mueva de carpeta',t=>{
  const f=escribir(temporal(t),origen); conectar(f,ajustes);
  const d=JSON.parse(texto(f));
  for(const ev of ['SessionStart','SessionEnd'])d.hooks[ev].at(-1).hooks[0].command='node "C:/carpeta anterior/Visor/grabadora/enviar.mjs"';
  fs.writeFileSync(f,JSON.stringify(d));
  assert.deepEqual(estado(f,ajustes),{alDia:false,conectada:true});
  conectar(f,ajustes);assert.ok(estado(f,ajustes).alDia);
  quitar(f);assert.deepEqual(JSON.parse(texto(f)),origen);
});
test('Archivo roto, forma inválida o variable de otro programa nunca se pisa',t=>{
  const dir=temporal(t);
  for(const x of ['incompleto', {hooks:{Stop:'otra cosa'}},{hooks:{Stop:[{otro:1}]}},{hooks:[]},{env:[]},{env:{VISOR_PORT:'9999'}}]){
    const f=escribir(dir,x),antes=texto(f);
    assert.throws(()=>conectar(f,ajustes),AjustesRotos);
    assert.equal(texto(f),antes);
    assert.equal(copias(f).length,0);
  }
});
test('No se cambia una configuración enlazada o su destino', {skip:process.platform==='win32'}, t=>{
  const dir=temporal(t), original=path.join(dir,'otro.json');
  fs.writeFileSync(original,JSON.stringify(origen));
  const f=archivoDe(dir);fs.mkdirSync(path.dirname(f));fs.symlinkSync(original,f);
  assert.throws(()=>conectar(f,ajustes),AjustesRotos);
  assert.equal(texto(original),JSON.stringify(origen));assert.equal(copias(f).length,0);
});
test('Una acción no reconocida o con doble ámbito no conecta ni crea archivos',async t=>{
  const e=await entorno(t);
  for(const d of [{todas:true},{todas:true,accion:'otro'},{todas:true,carpeta:'ejemplo',accion:'conectar'},{todas:'no',accion:'conectar'}]){
    assert.equal((await e.solicitar('/canales',d)).status,400);
  }
  assert.equal(fs.existsSync(path.join(e.dir,'.claude','settings.json')),false);
});
test('Reproducir es solo observar. No edita canales y no retiene permisos',async t=>{
  const f=path.join(temporal(t),'demo.jsonl');
  fs.writeFileSync(f,JSON.stringify({ts:new Date().toISOString(),payload:{session_id:'prueba',hook_event_name:'SessionStart'}}));
  const e=await entorno(t,{args:['--repetir',f]});
  assert.equal((await e.solicitar('/canales',{todas:true,accion:'conectar'})).status,409);
  assert.equal(fs.existsSync(path.join(e.dir,'.claude','settings.json')),false);
});
test('Consultar el estado o quitar una conexión inexistente no genera clave, configuración ni copias',t=>{
  const dir=temporal(t),script=fileURLToPath(new URL('../visor/conectar.mjs',import.meta.url));
  for(const opcion of ['--estado','--quitar']){
    const r=spawnSync(process.execPath,[script,dir,opcion,'--port','47707'],{cwd:dir,env:{HOME:dir,USERPROFILE:dir},encoding:'utf8',timeout:4000});
    assert.equal(r.status,0); assert.deepEqual(fs.readdirSync(dir),[]);
  }
});
test('Una instalación sin archivo local vuelve a quedar sin él al retirar',t=>{
  const f=archivoDe(temporal(t));
  conectar(f,ajustes);assert.ok(estado(f,ajustes).alDia);
  quitar(f);assert.equal(fs.existsSync(f),false);
  assert.equal(quitar(f).n,0);
});

test('Una repetición sin instalación no crea clave, no adopta proyectos ni acepta eventos externos',async t=>{
  const f=path.join(temporal(t),'demostracion.jsonl');
  fs.writeFileSync(f,JSON.stringify({ts:new Date().toISOString(),payload:{session_id:'prueba',hook_event_name:'SessionStart'}}));
  const e=await entorno(t,{args:['--repetir',f],sinClave:true});
  assert.deepEqual(fs.readdirSync(e.dir),[]);
  assert.deepEqual(await (await e.solicitar('/canales')).json(),{todas:false,carpetas:[]});
  await e.avisar('SessionStart',{source:'startup'});
  assert.ok(!(await e.foto()).sesiones.some(s=>s.id==='turno'));
});

test('Abrir el programa desde otra copia no cambia conexiones existentes sin solicitarlo',async t=>{
  let archivo,antes;
  const e=await entorno(t,{preparar:(dir,puerto)=>{
    archivo=path.join(dir,'.claude','settings.json');
    conectar(archivo,{puerto,clave:'b'.repeat(48)});
    antes=fs.readFileSync(archivo);
  }});
  assert.deepEqual(fs.readFileSync(archivo),antes);
  assert.equal(copias(archivo).length,0);
  assert.equal((await (await e.solicitar('/canales')).json()).todas,false);
  const r=await e.solicitar('/canales',{todas:true,accion:'conectar'});
  assert.equal((await r.json()).todas,true);
  assert.equal(copias(archivo).length,1);
  assert.deepEqual(fs.readFileSync(copias(archivo)[0]),antes);
});
test('Una clave dañada no se reemplaza al intentarse crear otra',t=>{
  const dir=temporal(t),f=path.join(dir,'.visor','clave');
  fs.mkdirSync(path.dirname(f));fs.writeFileSync(f,'contenido anterior');
  const script=new URL('../visor/clave.mjs',import.meta.url).href;
  const r=spawnSync(process.execPath,['--input-type=module','--eval',
    'import {leerClave} from '+JSON.stringify(script)+'; leerClave();'],
    {cwd:dir,env:{HOME:dir,USERPROFILE:dir},encoding:'utf8',timeout:4000});
  assert.notEqual(r.status,0);
  assert.equal(texto(f),'contenido anterior');
});
