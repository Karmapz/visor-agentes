import {randomBytes} from "node:crypto";

// El equipo y la cuenta local son el perímetro de confianza. Una web de
// otro origen no debe leer, incrustar ni dirigir la consola local.
export function proteger(req, res, hosts) {
  const host = String(req.headers.host || "").toLowerCase();
  const origen = req.headers.origin;
  res.setHeader("X-Content-Type-Options","nosniff");
  res.setHeader("X-Frame-Options","DENY");
  res.setHeader("Referrer-Policy","no-referrer");
  res.setHeader("Cross-Origin-Resource-Policy","same-origin");
  res.setHeader("Cache-Control","no-store");
  res.setHeader("Permissions-Policy","camera=(), microphone=(), geolocation=()");
  if (!hosts.has(host) || (origen !== undefined && origen !== "http://" + host) ||
      (["cross-site","same-site"].includes(req.headers["sec-fetch-site"]) &&
       req.headers["sec-fetch-mode"] !== "navigate")) {
    res.writeHead(403); res.end(); return null;
  }
  let url;
  try { url = new URL(req.url, "http://" + host); } catch {}
  if (url?.host !== host || url.protocol !== "http:") {
    res.writeHead(400); res.end(); return null;
  }
  return url;
}

export function politicaPagina(res) {
  const nonce = randomBytes(18).toString("base64");
  res.setHeader("Content-Security-Policy", [
    "default-src 'none'", "script-src 'self' 'nonce-" + nonce + "'",
    "style-src 'self' 'unsafe-inline'", "img-src 'self' data:", "font-src 'self'",
    "connect-src 'self'", "object-src 'none'", "frame-ancestors 'none'",
    "form-action 'none'", "base-uri 'none'"
  ].join("; "));
  return nonce;
}
