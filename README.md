# BlinkDeck

**Ve quién trabaja, quién espera y cuándo te toca.**

Un monitor local de agentes con aspecto de televisor CRT. Los robots muestran el estado de cada tarea y sus cables indican quién delegó en quién. Cuando uno necesita una decisión, la luz y el panel señalan la misma solicitud.

**0.50.0-rc.3** · Candidata de lanzamiento · [Miguel Pérez](https://github.com/Karmapz) · [MIT](LICENSE)

## Empieza por la demo

En el paquete completo, extrae el ZIP en una carpeta nueva y abre **BlinkDeck-Demo.html** en Chrome o Edge. Funciona sin instalar nada, sin internet y sin cuenta. La descarga de código fuente de GitHub no incluye el HTML portátil. Para generarlo desde el código, abre una terminal en la carpeta que contiene este README y usa Node 20 o superior. Para repetir las verificaciones de la candidata, usa Node 24. No necesitas instalar paquetes de npm.

```sh
node visor/demo-portatil.mjs
```

La escena comienza con una dependencia pendiente y una prueba fallida. Señala un robot para seguir el cable hasta su agente principal. Prueba el ojo tachado para compartir la pantalla, abre el plan o cambia la disposición. La escena es ficticia y de solo lectura. Todos los recursos de la demo están incluidos. La generación evita sobrescribir un HTML existente.

## Qué cambia en RC.3

- En vivo y al reproducir una grabación, el lanzador vincula el navegador con la ejecución actual. Conocer el puerto ya no alcanza para leer la pantalla o el historial.
- El comando de conexión rechaza opciones desconocidas, repetidas y contradictorias antes de crear una clave o modificar ajustes.
- El servidor rechaza grabaciones vacías y líneas JSON rotas. Las pruebas cubren sesiones simultáneas, solicitudes con identificadores repetidos, reconexión, cierre y retirada de ajustes.

## Se conserva de la RC.2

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

En Windows, abre **Visor.cmd** para ver el servidor y cerrar con Ctrl+C. **Visor.vbs** oculta la consola y apaga el servidor tras cerrar la última ventana. Para un primer ensayo en cualquier sistema, empieza en modo observación desde la raíz del proyecto.

```sh
node visor/servidor.mjs --abrir --espera-permiso 0
```

El lanzador abre un enlace privado en tu navegador. Si prefieres abrirlo a mano, quita `--abrir` y usa el enlace completo que imprime la terminal. Mantén el enlace fuera de capturas y mensajes. El puerto 4747 por sí solo devuelve 403. Tras reiniciar el servidor utiliza el enlace nuevo. La demo del puerto 4876 funciona sin vinculación.

Desde otra terminal en la misma carpeta, sustituye la ruta del ejemplo por **una carpeta de prueba que ya exista**. El segundo comando consulta el estado. A continuación, abre una sesión nueva de Claude Code en esa carpeta.

```sh
node visor/conectar.mjs "ruta/al/proyecto"
node visor/conectar.mjs "ruta/al/proyecto" --estado
```

Para retirar la conexión, ejecuta el siguiente comando y cierra el servidor. Las copias locales de ajustes anteriores pueden contener datos sensibles. **Menú → Canales → Conectar todo** afecta a la configuración global y no hace falta para esta prueba.

```sh
node visor/conectar.mjs "ruta/al/proyecto" --quitar
```

Para habilitar decisiones, detén el proceso de observación y vuelve a iniciarlo sin `--espera-permiso 0`. Activa Responder en el menú si lo tenías apagado.

- **Observar:** inicia con `--espera-permiso 0` si prefieres resolver todo en la terminal. El Visor deja la decisión en la terminal si no identifica la operación con certeza o no puede mostrar la entrada completa (por ejemplo, más de 2048 caracteres en JSON).
- **Responder:** con el Visor visible, puedes decidir manualmente sobre una solicitud asociada o elegir una respuesta simple. Un acuse confirma la entrega al Visor, no que la herramienta se haya ejecutado. Verifica los resultados en la sesión original.
- **Reconectar:** si se corta la señal, se desactivan las decisiones. Si el servidor sigue siendo el mismo, el Visor recupera los datos al volver la conexión. Si cambia el proceso, vuelve a abrir el visor con el lanzador.
- **Compartir pantalla:** activa el ojo tachado antes de compartir. El Visor sustituye los textos de trabajo por alias y silencia sus avisos. No protege los datos en memoria ni otras aplicaciones. Comparte solo la ventana de BlinkDeck. Para permitir una operación oculta, consulta primero su referencia en una terminal que no estés compartiendo con `node visor/revisar.mjs`. Si compartes todo el escritorio, interrumpe la transmisión para comprobar la operación. La confirmación es manual. Las preguntas de texto pasan a la terminal cuando no hay una ventana disponible fuera de Privado.
- **Grabaciones:** no se guardan por defecto. No publiques archivos de uso, claves, ajustes ni grabaciones: pueden contener comandos y datos privados. Para inspeccionar una grabación propia usa `--repetir archivo.jsonl` en lugar de `--demo`; también es de solo lectura. Cada ventana abre la grabación en privado. El ojo tachado la revela solo en esa ventana; al recargar vuelve a ocultarse.

## Otros agentes

Para observar otro agente sin instalar un conector, convierte sus eventos al [formato de observación v1](proveedores/README.md) y usa `node visor/servidor.mjs --repetir ejemplo.blink.ndjson`. Solo funciona para reproducción local. El observador de Codex se prueba con eventos ficticios sin conectar cuentas.

## Si algo falla

| Síntoma | Acción |
|---|---|
| El sistema no reconoce `node` | Abre la demo portátil o instala [Node.js](https://nodejs.org/) y verifica `node --version` en una terminal nueva. |
| El navegador pide abrir el lanzador | Usa el enlace privado actual en el navegador que permite cookies locales. Evita guardar la dirección como favorito. |
| Puerto ocupado | Detén la copia anterior o usa el mismo `--port 4750` al iniciar, conectar y consultar el estado. Para revisar permisos usa `node visor/revisar.mjs 4750`. |
| Sin agentes | Comprueba la carpeta con `--estado` y abre una sesión nueva. Verifica que no abriste la demo. |
| La grabación no abre | Conserva el original. Revisa que cada línea no vacía contenga JSON completo, fecha y evento de sesión. |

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

Edita la fuente visual `maqueta_visor.html` y regenera `visor/pagina.html` con el constructor. La maqueta aislada referencia Google Fonts; la aplicación sirve las fuentes locales. El servidor está en `visor/servidor.mjs`, el estado en `motor/motor.mjs` y el enlace de pantalla en `visor/vivo.js`.

Big Shoulders Stencil Display e IBM Plex Mono conservan sus licencias [OFL](visor/fuentes/). Proyecto independiente, no afiliado a Anthropic.
