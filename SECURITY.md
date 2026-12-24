# Seguridad y privacidad de BlinkDeck

Esta versión supone una cuenta de sistema y aplicaciones locales de confianza. El servidor escucha en 127.0.0.1. No publiques el puerto, no uses túneles y no lo compartas entre usuarios de una máquina de uso común.

- Los avisos usan una clave persistente en ~/.visor/clave y las conexiones generadas pueden incluirla en la dirección del hook. Trata las configuraciones, sus copias y los registros de URL como sensibles.
- La pantalla recibe una credencial efímera por proceso para sus operaciones. Las comprobaciones de origen, las restricciones de scripts y el bloqueo de marcos externos reducen la exposición ante páginas web ajenas. Otro proceso local con acceso al puerto podría leer el panel, obtener la credencial o consultar /foto y /eventos. Esta versión no autentica a cada usuario del sistema.
- Privado sustituye el texto en pantalla y silencia las alertas. Los datos permanecen en memoria. No protege otras ventanas, la terminal, las herramientas del navegador ni las grabaciones externas. Al detener el servidor se descarta su historial en memoria. Las preferencias locales y los ajustes del proveedor pueden persistir.
- Para compartir, selecciona solo la ventana del visor. Comprueba la operación completa y su referencia en una terminal privada con `node visor/revisar.mjs` antes de confirmar. Si usas otro puerto, añádelo al comando. La referencia corta ayuda a identificar el pedido. La confirmación declara que lo revisaste, no lo verifica por ti. Si queda alguna duda, deniega o usa la terminal.
- Para observar únicamente, inicia con `--espera-permiso 0`. Las grabaciones de uso están desactivadas por defecto. El modo de demostración y la reproducción ignoran decisiones.
- No subas archivos de sesiones, comandos, rutas sensibles o claves a reportes públicos. Al comunicar un problema usa datos ficticios y la versión exacta.

Pendiente antes de presentar el modo interactivo como estable: emparejamiento explícito para la consola y sus lecturas, separación de permisos de configuración y revisión independiente en sistemas compatibles. No existe certificación de seguridad.
