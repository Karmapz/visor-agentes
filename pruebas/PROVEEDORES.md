# Lista para validar 0.50 RC.3

**Antecedentes de la RC.1** · la base visual de 0.13 y los créditos se conservaron. Las regresiones usan Node en Linux y Chromium con eventos ficticios. En Codex se obtuvo la respuesta de inicialización, pero el entorno aislado no permitió crear un hilo; no se hizo un turno. No hay prueba de sesión real de Claude Code ni de Windows.

**Cómo repetir la prueba del paquete:** registra el SHA-256 del ZIP (`Get-FileHash .\BlinkDeck-0.50.0-rc.3.zip`), la versión de Node y el sistema. Descomprime en una ruta con espacios y acentos. Abre **Demo.cmd** sin iniciar sesión. Confirma que la pantalla muestra **DEMO**, que hay seis agentes y que no ofrece aprobar solicitudes. Cierra y comprueba que el servidor se apaga. No confundas esta prueba con abrir la maqueta HTML.

Regresiones dirigidas desde el [listado de comandos](../README.md#desarrollo-y-verificación):

- `control.py`: arrastrar el menú, reducir la ventana y cerrar; acceder a detalle y estados en una columna; conservar el foco al pulsar Privado.
- `privado.py`: una grabación con marcadores ficticios debe ocultarlos desde el primer cuadro, al recargar y en otra ventana. Revelar una ventana no debe revelar las demás.
- `crt.py` y `transiciones.py`: nombres de espera legibles, movimiento reducido y blancos de decisión estables al cambiar de vista.
- `acuse.py`, `conexion.py` y `solicitudes.py`: pérdida de señal, solicitud retirada y respuesta sin confirmación. No reenviar decisiones al reconectar.

## Codex en laboratorio

Esta candidata solo prueba el adaptador de Codex con eventos ficticios. El objetivo del siguiente ensayo es comprobar el transporte en el equipo de destino antes de ofrecer un conector.

1. Consigue autorización para usar una cuenta de prueba. Prepara un directorio de trabajo vacío y un perfil nuevo, separado del habitual. Comprueba la versión de la CLI. No leas conversaciones, archivos de configuración ni credenciales ajenas al ensayo.
2. Inicia el [App Server oficial por entrada/salida estándar](https://developers.openai.com/codex/app-server/). Comprueba el intercambio de inicialización y que el perfil en la respuesta sea el previsto. No expongas un puerto de red. Si falla el aislamiento, detén la prueba.
3. Crea solo un hilo nuevo, efímero y de solo lectura. Comprueba que el identificador del hilo y la notificación de apertura corresponden. Esta etapa no prueba un turno ni el consumo de un evento por el Visor.
4. Con permiso para consumir un turno, pide una respuesta breve sin herramientas y comprueba inicio, texto, finalización y cierre. Conserva únicamente nombres de eventos y resultados, sin rutas ni identificadores de la cuenta.
5. Antes de habilitar controles, un futuro adaptador deberá distinguir fuente, hilo, turno y solicitud en pantalla. En pruebas aisladas verifica que denegar o cancelar actúa solo sobre la solicitud seleccionada. Si no puede entregarse una decisión con certeza, deja la gestión en el cliente oficial. No automatices respuestas.

## Claude Code

Las pruebas locales simulan los avisos de Claude Code; no prueban la aplicación oficial. En un perfil y un proyecto de prueba independientes, verifica primero la observación con `--espera-permiso 0`. Con autorización explícita conecta solo ese proyecto. Comprueba que el inicio, una herramienta inocua, la pausa, la reanudación y el cierre coinciden con la terminal. Luego prueba una denegación y una pregunta de selección simple. Desconecta y verifica que el resto de los ajustes del perfil quedó intacto.

## Criterio de salida

Pide a personas que no hayan visto el producto que abran la demo, ubiquen quién necesita atención, activen Privado y cierren el programa sin ayuda. Anota en qué paso se atascan y repite las pruebas después de cada corrección. No uses nombres ni grabaciones reales.

La demo es independiente. Para declarar un proveedor compatible se necesitan pruebas repetibles del evento real en la terminal y su reflejo en la interfaz, sin decisiones cruzadas, sin datos privados en pantalla al activar Privado y sin mezclar proyectos tras reconectar.
