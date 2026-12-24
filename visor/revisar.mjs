// Ejecutar solo en una terminal privada. No decide, no guarda, no recibe claves.
import { credencial } from "./acceso.mjs";
import { leerClave, mismaClave } from "./clave.mjs";
import { VERSION } from "./version.mjs";
const puerto=Number(process.argv[2] || 4747);
if(!Number.isInteger(puerto)||puerto<1||puerto>65535)throw Error("Puerto inválido");
async function obtener(ruta,headers={}){
  const r=await fetch("http://127.0.0.1:"+puerto+ruta,{headers,redirect:"error",signal:AbortSignal.timeout(3000)});
  if(!r.ok)throw Error("Sin conexión");
  return r.json();
}
try{
  const salud=await obtener("/salud");
  if(salud.servicio!=="visor"||salud.modo!=="en vivo"||salud.version!==VERSION)throw Error();
  const k=leerClave({crear:false});
  if(!k || !mismaClave(salud.prueba,credencial(k,salud.instancia,"servidor")))throw Error();
  const f=await obtener("/foto",{"x-blink-revision":credencial(k,salud.instancia,"revisar")});
  const literal=x=>JSON.stringify(String(x)).replace(/[\u007f-\u009f\u202a-\u202e\u2066-\u2069]/g,c=>"\\u"+c.charCodeAt(0).toString(16).padStart(4,"0"));
  let cuenta=0;
  for(const s of f.sesiones)for(const n of s.necesita)if(n.pid&&n.tipo==="perm"){
    console.log("#"+n.pid.slice(0,6).toUpperCase(), literal(s.carpeta),literal(n.detalle));cuenta++;
  }
  if(!cuenta) console.log("Sin permisos activos en BlinkDeck.");
}catch{console.error("No hay una instancia en vivo compatible en ese puerto.");process.exitCode=1;}
