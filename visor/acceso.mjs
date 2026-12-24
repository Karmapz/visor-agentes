// Pruebas separadas por finalidad. Ninguna petición del navegador usa la clave de los hooks.
import { createHmac, randomBytes } from 'node:crypto';
import { mismaClave } from './clave.mjs';

export function credencial(clave, instancia, uso) {
  return createHmac('sha256', clave).update('BlinkDeck/rc3/'+instancia+'/'+uso).digest('hex');
}

export function accesoLocal(clave, instancia) {
  const base = '/panel-'+instancia;
  const entrada = '/abrir/'+credencial(clave, instancia, 'vincular');
  const revision = credencial(clave, instancia, 'revisar');
  const sesion = randomBytes(32).toString('hex');
  return {
    entrada,
    // El enlace del lanzador cambia al reiniciar. La URL final no contiene el secreto.
    autorizar(req, res, url) {
      const ruta = url.pathname;
      if (req.method === 'GET' && mismaClave(ruta, entrada)) {
        res.writeHead(303, {Location:base+'/', 'Set-Cookie':
          'blinkdeck='+sesion+'; Path='+base+'/; HttpOnly; SameSite=Strict'});
        res.end();
        return false;
      }
      if (req.method === 'GET' && ruta === '/foto' && mismaClave(req.headers['x-blink-revision'], revision)) return true;
      if (ruta.startsWith(base+'/') && (req.headers.cookie||'').split(';').some(c=>mismaClave(c.trim(),'blinkdeck='+sesion))) {
        url.pathname = ruta.slice(base.length);
        return true;
      }
      res.writeHead(403, {'Content-Type':'text/plain; charset=utf-8'});
      res.end('Abre BlinkDeck desde su lanzador o usa el enlace privado de la terminal actual.');
      return false;
    }
  };
}
