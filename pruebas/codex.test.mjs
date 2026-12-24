import assert from "node:assert/strict";
import {test} from "node:test";
import * as motor from "../motor/motor.mjs";
import {crearObservadorCodex} from "../proveedores/codex.mjs";

const t=1700000000000;
const mk=(method,params,id)=>({method,params,...(id===undefined?{}:{id})});
const threadId='thr_prueba';
const thread=(id=threadId)=>mk('thread/started',{thread:{id,cwd:'/transcript-DO-NOT-COPY'}});
const turn=(id='turn-1')=>mk('turn/started',{threadId,turn:{id}});
const request=(id,itemId,extra={})=>mk('item/commandExecution/requestApproval',{
 threadId,turnId:'turn-1',itemId,command:'HIDE PASSWORD FROM PAYLOAD',cwd:'/outside-profile',...extra
},id);
const resolve=(id,tid=threadId)=>mk('serverRequest/resolved',{threadId:tid,requestId:id});
function escena(){
 const E=motor.nuevo(); let n=0;
 const c=crearObservadorCodex({hilo:threadId,origen:'prueba-aislada',carpeta:'/demo-codex',
  ahora:()=>t+n++,emitir:reg=>motor.aplicar(E,reg)});
 return {c,foto:()=>motor.vista(E,t+n)};
}
test('ámbito y datos minimizados',()=>{
 const {c,foto}=escena();
 c.ingerir(thread('thr_ajeno')); assert.equal(foto().length,0);
 c.ingerir(thread()); c.ingerir(thread()); c.ingerir(turn());
 assert.equal(foto().length,1); assert.equal(foto()[0].carpeta,'/demo-codex');
 assert.equal(foto()[0].agentes[0].estado,'think');
 assert.equal(JSON.stringify(foto()).includes('DO-NOT-COPY'),false);
});
test('solicitud sin id accionable ni secretos',()=>{
 const {c,foto}=escena(); c.ingerir(thread()); c.ingerir(turn());
 c.ingerir(request(12,'item-a')); c.ingerir(request(12,'item-a'));
 assert.equal(foto()[0].necesita.length,1); const [x]=foto()[0].necesita;
 assert.equal(x.tipo,'perm'); assert.equal(x.pid,undefined);
 assert.equal(JSON.stringify(foto()).includes('HIDE PASSWORD'),false);
 assert.equal(JSON.stringify(foto()).includes('/outside-profile'),false);
});
test('resolución exacta no implica aprobación',()=>{
 const {c,foto}=escena(); c.ingerir(thread()); c.ingerir(turn());
 c.ingerir(request(4,'item-a')); c.ingerir(request('4','item-b'));
 assert.equal(foto()[0].necesita.length,2);
 c.ingerir(resolve(4,'thr_ajeno')); assert.equal(foto()[0].necesita.length,2);
 const keep=foto()[0].necesita[1].tuid;
 c.ingerir(resolve(4)); c.ingerir(resolve(4));
 assert.deepEqual(foto()[0].necesita.map(x=>x.tuid),[keep]);
 assert.equal(JSON.stringify(foto()).includes('resultado no observado'),true);
});
test('descarta otro hilo, turno y métodos no soportados',()=>{
 const {c,foto}=escena(); c.ingerir(thread()); c.ingerir(turn());
 c.ingerir(request(2,'i',{turnId:'viejo'})); c.ingerir(request(3,'i',{threadId:'no-es-hilo'})); c.ingerir(request(undefined,'i'));
 c.ingerir(mk('item/permissions/requestApproval',{threadId,turnId:'turn-1',itemId:'p',permissions:{network:{enabled:true}}},4));
 assert.equal(foto()[0].necesita.length,0);
});
test('cierre de item y de turno',()=>{
 const {c,foto}=escena(); c.ingerir(thread()); c.ingerir(turn());
 c.ingerir(request(1,'i-a')); c.ingerir(request(2,'i-b')); c.ingerir(request(3,'i-b'));
 c.ingerir(mk('item/completed',{threadId,turnId:'turn-1',item:{id:'i-b',status:'declined'}}));
 assert.equal(foto()[0].necesita.length,1);
 c.ingerir(mk('turn/completed',{threadId,turn:{id:'turn-1',status:'interrupted'}}));
 assert.equal(foto()[0].necesita.length,0); assert.equal(foto()[0].agentes[0].estado,'turn');
 assert.equal(JSON.stringify(foto()).includes('concedido'),false);
});
test('desconexión sin reactivar eventos tardíos',()=>{
 const {c,foto}=escena(); c.ingerir(thread()); c.ingerir(turn()); c.ingerir(request(1,'i'));
 c.cerrar(); c.cerrar(); c.ingerir(thread()); c.ingerir(turn('turn-2'));
 assert.equal(foto()[0].necesita.length,0); assert.equal(foto()[0].cerrada,true);
});
test('comportamiento anterior de permisos Claude',()=>{
 const E=motor.nuevo();
 const cb=(h,id)=>motor.aplicar(E,{ts:t,payload:{hook_event_name:h,session_id:'claude-anterior',
   cwd:'/claude',tool_name:'Bash',tool_use_id:id,tool_input:{command:'echo demo'}}});
 cb('SessionStart'); cb('PreToolUse','old'); cb('PermissionRequest','old');
 assert.equal(motor.vista(E,t)[0].necesita.length,1);
 cb('PreToolUse','next');
 assert.equal(motor.vista(E,t)[0].necesita.length,0);
});
test('no recicla identificadores de turnos anteriores',()=>{
 const {c,foto}=escena(); c.ingerir(thread()); c.ingerir(turn()); c.ingerir(request(4,'i'));
 c.ingerir(mk('turn/completed',{threadId,turn:{id:'turn-1',status:'completed'}}));
 c.ingerir(turn()); c.ingerir(request(7,'i'));
 assert.equal(foto()[0].necesita.length,0);
 c.ingerir(turn('turn-2'));
 c.ingerir(request(4,'i',{turnId:'turn-2'}));
 c.ingerir(request(7,'i',{turnId:'turn-2'}));
 c.ingerir(resolve(4));
 assert.equal(foto()[0].necesita.length,1);
});
