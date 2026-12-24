// Exporta solo la escena sintética. Cero datos del usuario o de proveedores.
import {readFileSync,writeFileSync} from "node:fs";
import {simular} from "./simulacion.mjs";
import {nuevo,aplicar,aplicarUso,vista,canales} from "../motor/motor.mjs";
const leer=nombre=>readFileSync(new URL(nombre,import.meta.url),"utf8");
const {regs,uso}=simular(),estado=nuevo(),cuadros=[];
let antes=0,instante=0;
for(const r of regs){
  const fecha=Date.parse(r.ts);
  instante+=antes?Math.min(2500,fecha-antes):0;
  antes=fecha;
  const t=1700000000000+instante;
  aplicar(estado,{...r,ts:new Date(t).toISOString()});
  const sid=r.payload.session_id;
  for(const [id,gasto] of Object.entries(uso[sid]||{}))aplicarUso(estado,sid,id,gasto);
  const sesiones=vista(estado,t);
  const f={sesiones,canales:canales(sesiones),ahora:t,modo:"demo",interferencias:[]};
  cuadros.push([instante,JSON.stringify(f)]);
}
const comienzo=cuadros.findIndex(([,s])=>JSON.parse(s).sesiones.some(x=>x.necesita.some(n=>n.tipo==="perm")));
if(comienzo<0)throw Error("Falta la escena de permiso");
const js=leer("vivo.js");
const fin=js.indexOf("function conectar() {");
if(fin<0)throw Error("Revisar el adaptador de la demo");
const local=js.slice(0,fin)+`
  const cuadros=${JSON.stringify(cuadros).replaceAll("<","\\u003c")};
  enLinea=true;
  function mostrar(i){
    if(paused){setTimeout(()=>mostrar(i),200);return;}
    const [t,datos]=cuadros[i];
    if(!i){reset();T0=null;primera=true;canal=null;}
    recibir(JSON.parse(datos));
    const salto=i===cuadros.length-1?3200:Math.max(30,cuadros[i+1][0]-t);
    setTimeout(()=>mostrar((i+1)%cuadros.length),salto);
  }
  reflejarEspera();controlesCanales();mostrar(${comienzo});
})();`;
const pagina=leer("pagina.html")
  .replace('data-modo=""','data-modo="demo"')
  .replace("<head>",`<head><meta http-equiv="Content-Security-Policy" content="default-src 'none'; style-src 'unsafe-inline'; script-src 'unsafe-inline'; font-src data:; img-src data:; connect-src 'none'; base-uri 'none'; form-action 'none'">`)
  .replace(/url\((fuentes\/[\w-]+\.woff2)\)/g,(_,archivo)=>"url(data:font/woff2;base64,"+readFileSync(new URL(archivo,import.meta.url)).toString("base64")+")")
  .replace('<script src="vivo.js"></script>',()=>"<script>"+local+"</script>");
if(pagina.includes("new EventSource")||pagina.includes('src="vivo.js"'))throw Error("Faltó aislar el transporte");
writeFileSync(process.argv[2] || "BlinkDeck-Demo.html",pagina,{flag:"wx"});
