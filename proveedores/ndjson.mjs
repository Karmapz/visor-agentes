// Contrato v1 de observación local. No se almacenan argumentos ni salidas.
const identificador = /^[a-z0-9_-]{1,64}$/i;
const clases = new Map([["read","Read"],["edit","Edit"],["search","Grep"],["run","Bash"]]);
export function importar(texto) {
  const registros = [], sesiones = new Map();
  let anterior = -1;
  for (const [i,linea] of texto.split("\n").entries()) {
    if (!linea.trim()) continue;
    const invalido = () => { throw new Error("Señal incompatible en línea " + (i+1)); };
    let f;
    try { f=JSON.parse(linea); } catch { invalido(); }
    if (f?.v!==1 || ![f.provider,f.session,f.project].every(x=>typeof x==="string" && identificador.test(x))
        || !Number.isSafeInteger(f.at) || f.at<0 || f.at<anterior || f.at>8640000000000000) invalido();
    anterior=f.at;
    const session_id=[f.provider,f.project,f.session].join(":");
    const emitir=(hook_event_name,campos={})=>registros.push({
      ts:new Date(f.at).toISOString(),via:"archivo-v1",
      payload:{session_id,cwd:"/blinkdeck/"+f.project,hook_event_name,...campos}
    });
    const s=sesiones.get(session_id);
    if(f.event==="start"){
      if(s) invalido();
      sesiones.set(session_id,{});
      emitir("SessionStart",{source:"startup",model:f.provider});
      emitir("UserPromptSubmit",{prompt:"Título: "+f.provider+" · "+f.session});
    }else if (!s || s.fin) invalido();
    else if(clases.has(f.event)){
      if(s.op) invalido();
      s.op={tool_use_id:"op-"+i,tool_name:clases.get(f.event),tool_input:{}};
      emitir("PreToolUse",s.op);
    }else if(f.event==="ok"||f.event==="error"){
      if(!s.op) invalido();
      emitir(f.event==="ok"?"PostToolUse":"PostToolUseFailure",s.op);
      s.op=null;
    }else if(f.event==="end"){
      if(s.op) invalido();
      emitir("Stop");emitir("SessionEnd",{reason:"fin de la observación"});s.fin=true;
    }else invalido();
  }
  if(!registros.length) throw Error("Archivo sin eventos");
  return registros;
}
