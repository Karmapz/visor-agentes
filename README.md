# BlinkDeck

**Ve quién trabaja, quién espera y cuándo te toca.**

Un monitor local de agentes con aspecto de televisor CRT. Los robots muestran el estado de cada tarea y sus cables indican quién delegó en quién. Cuando uno necesita una decisión, la luz y el panel señalan la misma solicitud.

**0.50.0-rc.2** · Candidata de revisión · [Miguel Pérez](https://github.com/Karmapz) · [MIT](LICENSE)

## Empieza por la demo

Abre **BlinkDeck-Demo.html** si descargaste el paquete con la demo incluida. Desde el código fuente puedes generarla con Node 20 o superior.

```sh
node visor/demo-portatil.mjs
```

La escena comienza con una dependencia pendiente y una prueba fallida. Señala un robot para seguir el cable hasta su agente principal. Prueba el ojo tachado para compartir la pantalla, abre el plan o cambia la disposición. La escena es ficticia y de solo lectura. Todos los recursos de la demo están incluidos. La generación evita sobrescribir un HTML existente.

## Qué cambia en RC.2

- Acabado del monitor, identificación de la ruta por foco o puntero y solicitudes arriba en una ventana estrecha.
- Privado conserva los permisos manuales con confirmación. Pausa deja la decisión en la terminal cuando no hay otra ventana disponible.
- En reposo, el servidor envía un pulso breve en lugar de repetir el historial completo. Las actualizaciones de trabajo siguen siendo completas.
- [Límites de seguridad](SECURITY.md), pruebas de regresión y [ruta hacia 1.0](PLAN.md).

## Probar sin conectar nada

Con Node.js 20 o superior, descomprime el proyecto. En Windows, abre **Demo.cmd**. También puedes arrancar desde la carpeta raíz:

```sh
node visor/servidor.mjs --demo
```

Abre [127.0.0.1:4876](http://127.0.0.1:4876) y busca **DEMO** arriba. Verás un equipo de seis agentes trabajando en una tienda ficticia. Cambia de vista o pulsa una ficha. La demostración se repite, no envía respuestas, no registra herramientas, no escribe grabaciones y no lee ni modifica tus proyectos. Usa Ctrl+C para terminar desde la consola. **Ritmo CRT** solo cambia la animación del tubo. Para acelerar los eventos ficticios al doble, añade `--velocidad 2` al comando de demo.

## Usar con Claude Code

Los lanzadores **Visor.cmd** y **Visor.vbs** arrancan el modo en vivo, no la demo. Desde la consola:

```sh
node visor/servidor.mjs
```

Abre [127.0.0.1:4747](http://127.0.0.1:4747). Si no recibes eventos, revisa **Menú → Canales**. Conectar una carpeta modifica los ajustes de Claude Code de ese proyecto; **Conectar todo** modifica los globales. No es necesario hacerlo para probar la demo. La pantalla usa una credencial efímera distinta de la clave persistente de los avisos. Mantén el servicio en la interfaz local y no reenvíes el puerto.

- **Observar:** inicia con `--espera-permiso 0` si prefieres resolver todo en la terminal. El Visor deja la decisión en la terminal si no identifica la operación con certeza o no puede mostrar la entrada completa (por ejemplo, más de 2048 caracteres en JSON).
- **Responder:** con el Visor visible, puedes decidir manualmente sobre una solicitud asociada o elegir una respuesta simple. Un acuse confirma la entrega al Visor, no que la herramienta se haya ejecutado. Verifica los resultados en la sesión original.
- **Reconectar:** si se corta la señal, se desactivan las decisiones. Si el servidor sigue siendo el mismo, el Visor recupera los datos al volver la conexión. Si aparece «Señal nueva», verifica qué proceso iniciaste antes de recargar la página.
- **Compartir pantalla:** activa el ojo tachado antes de compartir. El Visor sustituye los textos de trabajo por alias y silencia sus avisos. No protege los datos en memoria ni otras aplicaciones. Comparte solo la ventana de BlinkDeck. Para permitir una operación oculta, consulta primero su referencia en una terminal que no estés compartiendo con `node visor/revisar.mjs`. Si compartes todo el escritorio, interrumpe la transmisión para comprobar la operación. La confirmación es manual. Las preguntas de texto pasan a la terminal cuando no hay una ventana disponible fuera de Privado.
- **Grabaciones:** no se guardan por defecto. No publiques archivos de uso, claves, ajustes ni grabaciones: pueden contener comandos y datos privados. Para inspeccionar una grabación propia usa `--repetir archivo.jsonl` en lugar de `--demo`; también es de solo lectura. Cada ventana abre la grabación en privado. El ojo tachado la revela solo en esa ventana; al recargar vuelve a ocultarse.

## Otros agentes

Para observar otro agente sin instalar un conector, convierte sus eventos al [formato de observación v1](proveedores/README.md) y usa `node visor/servidor.mjs --repetir ejemplo.blink.ndjson`. Solo funciona para reproducción local. El observador de Codex se prueba con eventos ficticios sin conectar cuentas.

## Compatibilidad

La demo no requiere cuenta. La integración de Claude Code se ha probado con eventos sintéticos, no contra una sesión de usuario. **La conexión en vivo con Codex sigue pendiente.** Los lanzadores de Windows requieren verificación en un equipo limpio. El [plan de verificación en Windows](pruebas/PROVEEDORES.md) separa las pruebas de transporte, sesión y visualización.

## Desarrollo y verificación

Desde la raíz, regenera la pantalla y ejecuta las pruebas de Node:

```sh
node visor/construir.mjs
node --test pruebas/*.test.mjs
```

Para las pruebas de interfaz necesitas Python, Playwright y Chromium local. Si el ejecutable no es el predeterminado de Playwright, define `CHROMIUM` con la ruta. Los escenarios levantan un servidor local con perfil temporal, claves efímeras y datos sintéticos. Los botones de decisión se prueban solo contra este simulador, nunca en tu cuenta.

```sh
node visor/demo-portatil.mjs
python -B pruebas/verificar.py
# También puedes ejecutar las pruebas individuales
python -B pruebas/demostracion.py
python -B pruebas/pantalla.py
python -B pruebas/privado.py
python -B pruebas/control.py
python -B pruebas/acuse.py
python -B pruebas/conexion.py
python -B pruebas/solicitudes.py
python -B pruebas/crt.py
python -B pruebas/transiciones.py
python -B pruebas/mapa.py
python -B pruebas/equipos.py
python -B pruebas/ventanas.py --salida resultados
```

La fuente visual es `maqueta_visor.html`; no edites a mano `visor/pagina.html`. La maqueta aislada referencia Google Fonts; la aplicación sirve las fuentes locales. El servidor está en `visor/servidor.mjs`, el estado en `motor/motor.mjs` y el enlace de pantalla en `visor/vivo.js`.

Big Shoulders Stencil Display e IBM Plex Mono conservan sus licencias [OFL](visor/fuentes/). Proyecto independiente, no afiliado a Anthropic.
