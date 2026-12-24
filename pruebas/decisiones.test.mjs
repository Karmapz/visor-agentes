import { test } from 'node:test';
import assert from 'node:assert/strict';
import { setTimeout as espera } from 'node:timers/promises';
import { entorno } from './entorno.mjs';
const pregunta = (id='q1',texto='¿Qué etiqueta?')=>({
  tool_use_id:id,tool_name:'AskUserQuestion',
  tool_input:{questions:[{question:texto,header:'Etiqueta',multiSelect:false,
    options:['si','no','sí','Texto <uno> & "dos"'].map(label=>({label}))}]},
});
const permiso = (id='p1')=>({tool_use_id:id,tool_name:'Read',tool_input:{file_path:'cuadro.txt'}});
async function abrir(e,x){
  await e.avisar('PreToolUse',x);
  const espera=e.avisar('PermissionRequest',x);
  const {pid}=await e.pendiente(x.tool_use_id);
  return {pid,espera};
}
async function activo(t,args) {
  const e=await entorno(t,{args});
  await e.avisar('SessionStart',{source:'startup'});
  await e.presencia();
  return e;
}
function decision(x){return JSON.parse(x).hookSpecificOutput.decision;}

test('Una pregunta solo acepta una opción textual existente; no es un permiso',async t=>{
  const e=await activo(t), x=pregunta(), {pid,espera}=await abrir(e,x);
  assert.equal(await e.responder(pid,'deny'),409);
  assert.equal(await e.responder(pid,'allow'),409);
  assert.equal(await e.responder(pid,'answer','Ninguna'),409);
  assert.equal(await e.responder(pid,'answer',['no']),409);
  assert.equal(await e.responder(pid,'answer','no'),200);
  assert.deepEqual(decision(await espera).updatedInput?.answers,{'¿Qué etiqueta?':'no'});
  assert.equal(await e.responder(pid,'answer','si'),409);
});
test('Las etiquetas con acentos, comillas, si y no se entregan sin interpretar',async t=>{
  const e=await activo(t);
  for(const [i,opcion] of ['si','no','sí','Texto <uno> & "dos"'].entries()){
    const x=pregunta('q'+i), {pid,espera}=await abrir(e,x);
    assert.equal(await e.responder(pid,'answer',opcion),200);
    const d=decision(await espera);
    assert.equal(d.behavior,'allow');
    assert.deepEqual(d.updatedInput,{...x.tool_input,answers:{'¿Qué etiqueta?':opcion}});
    await e.avisar('PostToolUse',{...x,tool_response:'ok'});
  }
});
test('Un permiso real sin respuesta no decide; texto y doble envío no sirven como permiso',async t=>{
  const e=await activo(t);
  const x=permiso(), {pid,espera:h}=await abrir(e,x);
  assert.equal(await e.responder(pid,'answer','si'),409);
  assert.equal(await e.responder(pid,'allow','si'),409);
  assert.equal(await e.responder(pid,'deny'),200);
  assert.equal(decision(await h).behavior,'deny');
  assert.equal(await e.responder(pid,'allow'),409);
  assert.equal((await e.foto()).sesiones[0].necesita.length,0);
});
test('Sin página, con responder desactivado o con página oculta, resuelve la terminal',async t=>{
  const e=await entorno(t);
  for(const [i,c] of [null,[true,false],[false,true]].entries()){
    if(c)await e.presencia(...c);
    const x=permiso('t'+i);
    await e.avisar('PreToolUse',x);
    assert.equal(await e.avisar('PermissionRequest',x),'');
    await e.avisar('PostToolUse',{...x,tool_response:'ok'});
  }
});
test('Espera cero explícita no cambia al abrir o reconectar dos ventanas',async t=>{
  const e=await activo(t,['--espera-permiso','0']);
  await e.presencia(true,true,'otra');
  for(const intento of [60,120,30]){
    const r=await e.solicitar('/ajustes',{espera:intento});
    assert.equal((await r.json()).espera,0);
  }
  const x=permiso();
  await e.avisar('PreToolUse',x);
  assert.equal(await e.avisar('PermissionRequest',x),'');
  assert.ok(!(await e.foto()).sesiones[0].necesita.some(n=>n.pid));
});
test('Espera explícita positiva prevalece; sin ella el menú sigue funcionando',async t=>{
  const uno=await activo(t,['--espera-permiso','30']);
  assert.equal((await (await uno.solicitar('/ajustes',{espera:120})).json()).espera,30);
  const dos=await activo(t);
  assert.equal((await (await dos.solicitar('/ajustes',{espera:120})).json()).espera,120);
});
test('Una solicitud invalidada por cierre no acepta una decisión tardía',async t=>{
  const e=await activo(t), {pid,espera:h}=await abrir(e,permiso());
  await e.avisar('SessionEnd',{reason:'exit'});
  assert.equal(await e.responder(pid,'allow'),409);
  assert.equal(await h,'');
});
test('Una pregunta distinta o con múltiples opciones posibles vuelve a terminal',async t=>{
  const e=await activo(t,['--espera-permiso','0.4']);
  const x=pregunta(), y=pregunta('q2','¿Otra pregunta?');
  await e.avisar('PreToolUse',x);
  const respuesta=e.avisar('PermissionRequest',y);
  await espera(80);
  assert.ok(!(await e.foto()).sesiones[0].necesita.some(n=>n.pid));
  assert.equal(await respuesta,'');
  await e.avisar('PostToolUse',{...x,tool_response:'ok'});
  y.tool_input.questions[0].multiSelect=true;
  await e.avisar('PreToolUse',y);
  assert.equal(await e.avisar('PermissionRequest',y),'');
});
test('Una sesión solo puede resolver su pregunta concreta aunque haya otra después',async t=>{
  const e=await activo(t);
  const x=pregunta('qA','¿La primera?'),y=pregunta('qB','¿La segunda?');
  await e.avisar('PreToolUse',x);
  await e.avisar('PreToolUse',y);
  const original=e.avisar('PermissionRequest',x);
  const {pid}=await e.pendiente('qA');
  assert.equal(await e.responder(pid,'answer','sí'),200);
  assert.deepEqual(decision(await original).updatedInput.answers,{'¿La primera?':'sí'});
});

test('Otro turno de la misma sesión invalida el permiso anterior, no el de otra sesión',async t=>{
  const e=await activo(t,['--espera-permiso','1']);
  const {pid,espera:h}=await abrir(e,permiso('pA'));
  await e.avisar('UserPromptSubmit',{prompt:'Otro proyecto'},'distinta');
  assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,1);
  await e.avisar('UserPromptSubmit',{prompt:'Nuevo turno'});
  assert.equal(await e.responder(pid,'allow'),409);
  assert.equal(await h,'');
});
test('Dos ventanas compiten por el mismo permiso; el servidor solo lo entrega una vez',async t=>{
  const e=await activo(t);
  await e.presencia(true,true,'otra');
  const {pid,espera:h}=await abrir(e,permiso());
  const resultados=await Promise.all(['allow','deny'].map(d=>e.responder(pid,d)));
  assert.deepEqual([...resultados].sort(),[200,409]);
  assert.equal(decision(await h).behavior,['allow','deny'][resultados.indexOf(200)]);
});
test('Al perder la última ventana activa y volver, un permiso anterior no revive',async t=>{
  const e=await activo(t);
  const {pid,espera:h}=await abrir(e,permiso());
  await e.presencia(false);
  assert.equal(await h,'');
  await e.presencia(true);
  assert.equal(await e.responder(pid,'allow'),409);
  assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,0);
});
test('Al vencer el plazo, ni permitir ni denegar producen respuesta',async t=>{
  const e=await activo(t,['--espera-permiso','0.28']);
  const {pid,espera:h}=await abrir(e,permiso());
  assert.equal(await h,'');
  assert.equal(await e.responder(pid,'allow'),409);
  assert.equal(await e.responder(pid,'deny'),409);
});

test('Una solicitud duplicada no crea un segundo permiso ni reaparece tras la respuesta',async t=>{
  const e=await activo(t,['--espera-permiso','.6']);
  const x=permiso('dup'), {pid,espera:h}=await abrir(e,x);
  const repetida=e.avisar('PermissionRequest',x);
  await espera(110);
  assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,1);
  assert.equal((await e.foto()).sesiones[0].necesita.length,1);
  assert.equal(await e.responder(pid,'allow'),200);
  assert.equal(decision(await h).behavior,'allow');
  assert.equal(await repetida,'');
  const tercera=e.avisar('PermissionRequest',x);
  await espera(110);
  assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,0);
  assert.equal(await tercera,'');
});
test('Con dos operaciones idénticas sin identificar decide la terminal',async t=>{
  const e=await activo(t,['--espera-permiso','.6']);
  const x=permiso('1');
  await e.avisar('PreToolUse',x);
  await e.avisar('PreToolUse',permiso('2'));
  const r=e.avisar('PermissionRequest',{...x,tool_use_id:undefined});
  await espera(110);
  assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,0);
  assert.equal(await r,'');
});
test('Un permiso de otra tarea no se vuelve interactivo tras empezar un turno nuevo',async t=>{
  const e=await activo(t,['--espera-permiso','.6']);
  const x=permiso('anterior');
  await e.avisar('PreToolUse',x);
  await e.avisar('UserPromptSubmit',{prompt:'Cambiar de tarea'});
  const r=e.avisar('PermissionRequest',x);
  await espera(110);
  assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,0);
  assert.equal(await r,'');
});

test('La espera activa prevalece sobre una preferencia vieja hasta cerrar el servidor',async t=>{
  const e=await activo(t);
  const cambia=async (espera,inicial=false)=>{
    const r=await e.solicitar('/ajustes',{espera,inicial});
    assert.equal(r.status,200);
    return (await r.json()).espera;
  };
  assert.equal(await cambia(30,true),30);
  assert.equal(await cambia(120),120);
  assert.equal(await cambia(30,true),120);
  assert.deepEqual((await e.foto()).espera,{segundos:120,fija:false,ajustada:true});
  const fijo=await activo(t,['--espera-permiso','0']);
  assert.deepEqual((await fijo.foto()).espera,{segundos:0,fija:true,ajustada:false});
});

test('Una espera sin valor admitido no altera la configuración que recibió la pantalla',async t=>{
  const e=await activo(t);
  for (const espera of [-30,400,true,'120',null]){
    const r=await e.solicitar('/ajustes',{espera});
    assert.equal(r.status,400);
  }
  assert.deepEqual((await e.foto()).espera,{segundos:60,fija:false,ajustada:false});
});

test('Una ventana oculta no usa la presencia de otra para contestar',async t=>{
  const e=await activo(t);
  await e.presencia(true,true,'otra');
  const {pid,espera}=await abrir(e,permiso());
  await e.presencia(false);
  assert.equal(await e.responder(pid,'allow',undefined,'prueba'),409);
  assert.equal(await e.responder(pid,'deny',undefined,'otra'),200);
  assert.equal(decision(await espera).behavior,'deny');
});

test('Sin señal de navegador asociada, una presencia antigua no retiene permisos',async t=>{
  const e=await entorno(t);
  const r=await e.solicitar('/presencia',{pagina:'pasada',visible:true,responder:true});
  assert.equal(r.status,409);
  const x=permiso('t1');
  await e.avisar('PreToolUse',x);
  assert.equal(await e.avisar('PermissionRequest',x),'');
});

test('La última ventana que desaparece libera la terminal incluso sin evento de visibilidad',async t=>{
  const e=await activo(t,['--espera-permiso','4']);
  const {pid,espera:h}=await abrir(e,permiso());
  e.desconectar('prueba');
  assert.equal(await Promise.race([h,espera(800,'No liberó la terminal')]),'');
  assert.equal(await e.responder(pid,'allow'),409);
  assert.equal((await e.solicitar('/salud').then(r=>r.json())).permisos,0);
});

test('Cerrar una ventana conserva la decisión en la otra sin concederla',async t=>{
  const e=await activo(t);
  await e.presencia(true,true,'otra');
  const {pid,espera:h}=await abrir(e,permiso());
  e.desconectar('prueba');
  await espera(90);
  assert.equal(await e.responder(pid,'allow',undefined,'prueba'),409);
  assert.equal(await e.responder(pid,'deny',undefined,'otra'),200);
  assert.equal(decision(await h).behavior,'deny');
});

test('Sin espacio para mostrar toda la operación decide la terminal, sin espera artificial',async t=>{
  const e=await activo(t,['--espera-permiso','1.5']);
  for (const x of [
    {tool_use_id:'larga',tool_name:'Write',tool_input:{file_path:'ejemplo.txt',content:'ejemplo '.repeat(1000)}},
    {tool_use_id:'vacia',tool_name:'Read',tool_input:{}},
    pregunta('larga2','Pregunta de prueba. '.repeat(300)),
  ]){
    await e.avisar('PreToolUse',x);
    const h=e.avisar('PermissionRequest',x);
    assert.equal(await Promise.race([h,espera(600,'retenida')]),'');
    assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,0);
  }
});

test('Dos permisos independientes del mismo hilo se conservan y se pueden resolver en cualquier orden',async t=>{
  const e=await activo(t);
  const a=await abrir(e,permiso('uno'));
  const b=await abrir(e,{...permiso('dos'),tool_input:{file_path:'segunda.txt'}});
  assert.equal((await e.solicitar('/salud').then(x=>x.json())).permisos,2);
  assert.equal(await e.responder(b.pid,'deny'),200);
  assert.equal(decision(await b.espera).behavior,'deny');
  assert.equal(await e.responder(a.pid,'allow'),200);
  assert.equal(decision(await a.espera).behavior,'allow');
});
