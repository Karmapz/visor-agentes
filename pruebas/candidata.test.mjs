import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readdirSync, writeFileSync, readFileSync, existsSync, mkdirSync } from 'node:fs';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import path from 'node:path';
import { entorno, temporal, puertoLibre } from './entorno.mjs';

function ejecutar(dir, nombre, ...args) {
  const script=fileURLToPath(new URL('../visor/'+nombre+'.mjs',import.meta.url));
  const env={HOME:dir,USERPROFILE:dir,...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})};
  return spawnSync(process.execPath,[script,...args],{cwd:dir,env,encoding:'utf8',timeout:3500});
}
test('Conectar rechaza errores antes de modificar el perfil',t=>{
  const d=temporal(t);
  for (const args of [['--todas','--estdo'],[d,'--todas'],[d,d],[d,'--quitar','--estado'],[d,'--port','0'],[d,'--port'],[d,'--port','4747','--port','4748']]){
    const r=ejecutar(d,'conectar',...args);
    assert.equal(r.status,1);assert.deepEqual(readdirSync(d),[]);
  }
});
test('Instalación en una carpeta con espacios, reconexión y retirada',t=>{
  const d=temporal(t),proyecto=path.join(d,'Tienda de Panamá');
  mkdirSync(proyecto);
  const archivo=path.join(proyecto,'.claude','settings.local.json');
  assert.equal(ejecutar(d,'conectar',proyecto).status,0);
  const datos=readFileSync(archivo,'utf8');
  assert.ok(JSON.parse(datos).hooks.SessionStart);
  assert.equal(ejecutar(d,'conectar',proyecto).status,0);
  assert.equal(readFileSync(archivo,'utf8'),datos);
  assert.equal(ejecutar(d,'conectar',proyecto,'--quitar').status,0);
  assert.equal(existsSync(archivo),false);
});
test('Sin enlace ni cookie no hay acceso a la consola ni al historial',async t=>{
  const e=await entorno(t);
  const origen='http://127.0.0.1:'+e.puerto;
  for (const ruta of ['/','/pagina.html','/foto?t=100','/eventos','/canales','/abrir/falso',e.base+'/',e.base+'/foto',e.base+'/eventos']){
    const r=await fetch(origen+ruta,{signal:AbortSignal.timeout(2000)});
    assert.equal(r.status,403);assert.doesNotMatch(await r.text(),/visor-clave/);
  }
  assert.equal((await e.solicitar('/foto')).status,200);
});
test('Dos sesiones comparten herramienta y número sin cruzar decisiones',async t=>{
  const e=await entorno(t);
  await e.presencia(true,true,'prueba',true);
  const x={tool_use_id:'misma',tool_name:'Read',tool_input:{file_path:'datos.txt'}};
  const abrir=async id=>{
    await e.avisar('SessionStart',{source:'startup'},id);
    await e.avisar('PreToolUse',x,id);
    const respuesta=e.avisar('PermissionRequest',x,id);
    return {pid:(await e.pendiente('misma',id)).pid,respuesta};
  };
  const [a,b]=await Promise.all(['primera','segunda'].map(abrir));
  assert.notEqual(a.pid,b.pid);
  assert.equal(await e.responder(b.pid,'deny'),200);
  assert.equal(await e.responder(a.pid,'allow'),200);
  for (const [op,accion] of [[a,'allow'],[b,'deny']]){
    assert.equal(JSON.parse(await op.respuesta).hookSpecificOutput.decision.behavior,accion);
    assert.equal(await e.responder(op.pid,'allow'),409);
  }
});
test('Cierre y reanudación de 30 sesiones en tres proyectos sin duplicar canales',async t=>{
  const e=await entorno(t);
  const ids=Array.from({length:30},(_,i)=>'equipo-'+i);
  for(const nombre of ['SessionStart','UserPromptSubmit','SessionEnd','SessionStart']){
    await Promise.all(ids.map((id,i)=>e.avisar(nombre,{cwd:path.join(e.dir,'proyecto-'+i%3),prompt:'Probar',source:'resume'},id)));
  }
  const f=await e.foto();
  assert.equal(f.canales.length,3);
  assert.equal(f.sesiones.length,30);
  assert.deepEqual(new Set(f.sesiones.map(s=>s.id)),new Set(ids));
  assert.ok(f.sesiones.every(s=>!s.cerrada&&s.agentes.length===1));
});
test('Repetición vacía o dañada informa el problema antes de escuchar',async t=>{
  const dir=temporal(t), f=path.join(dir,'datos.jsonl');
  for(const texto of ['','{}','{','{"ts":"2026-01-01","payload":{"session_id":"abc","hook_event_name":"SessionStart"}}\n{']){
    writeFileSync(f,texto);
    const r=ejecutar(dir,'servidor','--repetir',f,'--port',String(await puertoLibre()));
    assert.equal(r.status,2);assert.doesNotMatch(r.stdout,/Visor en/);
    assert.deepEqual(readdirSync(dir),['datos.jsonl']);
  }
});

test('El puente de inicio y cierre funciona en el puerto de la instalación',async t=>{
  const e=await entorno(t,{sinClave:true});
  const script=fileURLToPath(new URL('../grabadora/enviar.mjs',import.meta.url));
  const env={HOME:e.dir,USERPROFILE:e.dir,VISOR_PORT:String(e.puerto),
    ...(process.platform==='win32'?{SystemRoot:process.env.SystemRoot}:{})};
  const enviar=nombre=>{
    const r=spawnSync(process.execPath,[script],{env,cwd:e.dir,timeout:5000,encoding:'utf8',
      input:JSON.stringify({session_id:'ejemplo',cwd:e.dir,hook_event_name:nombre})});
    assert.equal(r.status,0);assert.equal(r.stdout+r.stderr,'');
  };
  enviar('SessionStart');
  assert.equal((await e.foto()).sesiones[0].cerrada,false);
  enviar('SessionEnd');
  assert.equal((await e.foto()).sesiones[0].cerrada,true);
  await e.terminar();
  enviar('SessionStart');
});
