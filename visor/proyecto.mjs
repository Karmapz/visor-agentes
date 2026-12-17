// De qué proyecto es una carpeta. Un canal del Visor es un proyecto: la carpeta raíz del repositorio (la que tiene .git).
// Una sesión en una subcarpeta va al mismo canal. Una copia de trabajo extra (git worktree) o un segundo clon del mismo
// repositorio (mismo «origin») también: es el mismo proyecto, y el canal toma la carpeta del primero que apareció.
// Sin repositorio, el proyecto es la propia carpeta. Solo lee el disco; nunca escribe.
import fs from "node:fs";
import os from "node:os";
import path from "node:path";

const cache = new Map(), porOrigen = new Map();
const CASA = (() => { try { return path.resolve(os.homedir()); } catch { return ""; } })();
const igual = (a, b) => (process.platform === "win32" ? a.toLowerCase() === b.toLowerCase() : a === b);

/** Un segundo clon del mismo repositorio va al canal del primero: se reconocen por la dirección de «origin». */
function mismoOrigen(raiz, git) {
  let url = ""; try { url = /\[remote "origin"\][^[]*?\burl\s*=\s*(\S+)/.exec(fs.readFileSync(path.join(git, "config"), "utf8"))?.[1] ?? ""; } catch {}
  url = url.replace(/\.git$/, "").replace(/\/+$/, "").toLowerCase();
  if (!url) return raiz;
  if (!porOrigen.has(url)) porOrigen.set(url, raiz);
  return porOrigen.get(url);
}

/** Devuelve la carpeta del proyecto, o la misma carpeta si no hay repositorio o no existe en este equipo (por ejemplo, al repetir una grabación de otro). */
export function raizProyecto(carpeta) {
  if (!carpeta || typeof carpeta !== "string") return carpeta;
  if (cache.has(carpeta)) return cache.get(carpeta);
  let raiz = carpeta;
  try {
    if (path.isAbsolute(carpeta) && fs.statSync(carpeta).isDirectory()) {
      let d = path.resolve(carpeta);
      for (let i = 0; i < 64; i++) {
        // Si tu carpeta personal es un repositorio (copias de configuración), no se juntan en ella todos tus proyectos.
        if (CASA && igual(d, CASA) && !igual(d, path.resolve(carpeta))) break;
        const g = path.join(d, ".git");
        let st = null; try { st = fs.statSync(g); } catch {}
        if (st?.isDirectory()) { raiz = mismoOrigen(d, g); break; }
        if (st?.isFile()) {
          // Una copia extra o un submódulo tienen un archivo .git: «gitdir: <repositorio>/.git/worktrees/<nombre>».
          const m = /^gitdir:\s*(.+)$/m.exec(fs.readFileSync(g, "utf8"));
          const w = m && /^(.*)[\\/]\.git[\\/]worktrees[\\/][^\\/]+[\\/]?$/.exec(path.resolve(d, m[1].trim()));
          raiz = w ? w[1] : d; break;
        }
        const arriba = path.dirname(d); if (arriba === d) break; d = arriba;
      }
    }
  } catch { /* sin permiso para leer: la carpeta es su propio proyecto */ }
  cache.set(carpeta, raiz);
  return raiz;
}
