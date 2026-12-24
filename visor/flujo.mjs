// Los cambios de herramientas, decisiones y uso siempre fuerzan una foto.
// Para el reloj basta con detectar cambios semánticos de estado.
export function firmaReloj(foto) {
  return JSON.stringify([
    foto.interferencias.map(x => x.id),
    foto.sesiones.map(s => [s.id, s.agentes.map(a =>
      [a.id, a.estado, a.fallosHora, a.causa])])
  ]);
}

export function publicar(clientes, foto, reloj = false) {
  const firma = firmaReloj(foto);
  let datos;
  for (const cliente of clientes) {
    if (cliente.destroyed || cliente.writableEnded) continue;
    if (cliente.writableNeedDrain) {
      cliente.firmaReloj = null;
      if (!cliente.reintento) {
        cliente.reintento = true;
        cliente.once("drain", () => {
          cliente.reintento = false;
          cliente.reanudar?.();
        });
      }
      continue;
    }
    if (reloj && cliente.firmaReloj === firma) {
      cliente.write(": pulso\n\n");
      continue;
    }
    datos ??= "data: " + JSON.stringify(foto) + "\n\n";
    cliente.write(datos);
    cliente.firmaReloj = firma;
  }
}
