# Visor de agentes · 0.13

Monitor local para seguir las sesiones de Claude Code, sus subagentes y las solicitudes pendientes. La interfaz tiene aspecto de monitor CRT.

**Autor:** [Miguel Pérez (@Karmapz)](https://github.com/Karmapz) · **Código:** [MIT](LICENSE)

Esta es una instantánea histórica del 13 de noviembre de 2026, no un instalador ni una versión para producción. La aplicación conserva su código original. La maqueta se identifica como 0.12; la pantalla generada del Visor indica 0.13.

## Ver una sesión ficticia

Con Node.js 20 o superior, desde la raíz del proyecto:

```sh
node visor/demo.mjs --agentes 5 --salida demo.jsonl
node visor/servidor.mjs --repetir demo.jsonl --uso demo.uso.json --bucle --port 4876
```

Abre [127.0.0.1:4876](http://127.0.0.1:4876) en el navegador. Usa Ctrl+C para detener el servidor. La demostración genera sus propios datos; no necesita una cuenta ni sesiones reales.

## Alcance y privacidad

- Prueba primero la demostración. Los lanzadores de Windows inician el modo en vivo, que puede actualizar conexiones existentes de Claude Code en el mismo puerto. Los ajustes de canales pueden modificar configuraciones del usuario.
- Esta versión histórica no garantiza el ocultamiento de datos al compartir pantalla ni la resolución correcta de solicitudes concurrentes. No la uses para tomar decisiones sensibles. Verifica siempre los permisos en la sesión original.
- No publiques grabaciones, claves ni ajustes locales. Las grabaciones opcionales pueden incluir comandos y datos privados. Esta distribución excluye sesiones, archivos derivados de ellas, copias de seguridad, notas internas y pruebas que necesitan esas sesiones.

## Desarrollo

El servidor local está en `visor/servidor.mjs`, el estado en `motor/motor.mjs` y la conexión de la interfaz en `visor/vivo.js`. Regenera la página con `node visor/construir.mjs` a partir de `maqueta_visor.html`; no edites `visor/pagina.html` a mano. La maqueta aislada referencia Google Fonts; la aplicación sirve las fuentes locales.

Big Shoulders Stencil Display e IBM Plex Mono conservan sus licencias [OFL](visor/fuentes/). Este proyecto independiente no está afiliado a Anthropic.
