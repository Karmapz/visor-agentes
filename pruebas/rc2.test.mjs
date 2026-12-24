import {test} from "node:test";
import assert from "node:assert/strict";
import {entorno} from "./entorno.mjs";
import {publicar} from "../visor/flujo.mjs";
import {importar} from "../proveedores/ndjson.mjs";
import {nuevo,aplicar,vista} from "../motor/motor.mjs";
import {execFile} from "node:child_process";
import {promisify} from "node:util";
import {fileURLToPath} from "node:url";
const op={tool_name:"Read",tool_input:{file_path:"test.txt"},tool_use_id:"r"};
async function iniciar(t){
  const e=await entorno(t);
  await e.avisar("SessionStart",{source:"startup"});
  await e.presencia(true,true,"prueba",true);
  return e;
}
for(const decision of ["allow","deny"])test("Privado · "+decision+" conserva la petición exacta",async t=>{
  const e=await iniciar(t);
  await e.avisar("PreToolUse",op);
  const salida=e.avisar("PermissionRequest",op);
  const {pid,operacion}=await e.pendiente("r");
  assert.equal(operacion,"Lectura");
  const {stdout}=await promisify(execFile)(process.execPath,[fileURLToPath(new URL("../visor/revisar.mjs",import.meta.url)),String(e.puerto)],{env:{...process.env,VISOR_CLAVE:e.clave}});
  assert.ok(stdout.includes(pid.slice(0,6).toUpperCase())&&stdout.includes("test.txt"));
  assert.equal(await e.responder(pid,decision),200);
  assert.equal(JSON.parse(await salida).hookSpecificOutput.decision.behavior,decision);
  assert.equal(await e.responder(pid,decision),409);
});
test("Una pregunta privada se deriva sin seleccionar opciones", async t=>{
  const e=await iniciar(t);
  const q={tool_name:"AskUserQuestion",tool_use_id:"q",tool_input:{questions:[{header:"Uno",question:"¿Etiqueta?",options:[{label:"A"},{label:"B"}],multiSelect:false}]}};
  await e.avisar("PreToolUse",q);
  assert.equal(await e.avisar("PermissionRequest",q),"");
});
test("Pausa libera el último permiso y al volver no lo reactiva",async t=>{
  const e=await iniciar(t);
  await e.avisar("PreToolUse",op);
  const salida=e.avisar("PermissionRequest",op);
  const {pid}=await e.pendiente("r");
  await e.presencia(false,true);
  assert.equal(await salida,"");await e.presencia();
  assert.equal(await e.responder(pid,"allow"),409);
});
test("La página separa su credencial de los avisos y bloquea marcos externos",async t=>{
  const e=await iniciar(t),r=await e.solicitar("/");
  const html=await r.text(),nonce=html.match(/<script nonce="([^"]+)"/)[1];
  assert.ok(r.headers.get("content-security-policy").includes("'nonce-"+nonce+"'"));
  assert.equal(r.headers.get("x-frame-options"),"DENY");
  assert.equal(r.headers.get("referrer-policy"),"no-referrer");
  const clave=html.match(/name="visor-clave" content="([^"]+)"/)[1];
  assert.equal((await e.solicitar("/hook?k="+clave,{})).status,403);
  assert.equal((await fetch("http://127.0.0.1:"+e.puerto+"/foto",{headers:{Origin:"https://example.org"}})).status,403);
});
test("Un pulso no reenvía el historial y sí detecta cambios de ánimo",()=>{
  const envios=[],c={write:x=>envios.push(x)},a={estado:"think",eventos:Array(5000).fill("lectura")};
  const f={sesiones:[{id:"s",agentes:[a]}],interferencias:[]};
  publicar([c],f);publicar([c],f,true);
  a.estado="lost";publicar([c],f,true);
  assert.equal(envios[1],": pulso\n\n");assert.match(envios[2],/lost/);
});
test("Dos proveedores con el mismo ID permanecen separados y solo observan",()=>{
  const datos=["demo1","demo2"].flatMap(provider=>["start","read","ok","end"].map(event=>({v:1,provider,session:"1",project:"web",event,at:1700000000000,command:"privado"})));
  const regs=importar(datos.map(x=>JSON.stringify(x)).join("\n"));
  assert.ok(!JSON.stringify(regs).includes("privado"));
  const e=nuevo();for(const x of regs)aplicar(e,x);
  const s=vista(e,1700000000000);assert.equal(s.length,2);
  assert.ok(s.every(x=>x.cerrada&&!x.necesita.length));
  assert.throws(()=>importar(JSON.stringify({...datos[0],event:"permitir"})));
});
