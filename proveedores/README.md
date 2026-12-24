# Adaptadores de observación

BlinkDeck v1 admite archivos de intercambio locales en modo lectura. Cada registro es un objeto JSON de una línea. Usa milisegundos Unix en orden cronológico. Los campos provider, session y project admiten de 1 a 64 letras ASCII, números, guiones o guiones bajos. Usa alias que no revelen nombres de clientes.

Guarda el siguiente ejemplo como ejemplo.blink.ndjson.

```json
{"v":1,"at":1700000000000,"provider":"mi_agente","session":"a","project":"tienda","event":"start"}
{"v":1,"at":1700000001000,"provider":"mi_agente","session":"a","project":"tienda","event":"read"}
{"v":1,"at":1700000003000,"provider":"mi_agente","session":"a","project":"tienda","event":"ok"}
{"v":1,"at":1700000004000,"provider":"mi_agente","session":"a","project":"tienda","event":"end"}
```

Ejecuta `node visor/servidor.mjs --repetir ejemplo.blink.ndjson --bucle`. La reproducción arranca en privado. Usa el ojo tachado para ver los alias.

Cada sesión empieza con start. Cada operación read, search, edit o run se cierra con ok o error antes de abrir la siguiente. El evento end cierra la sesión. La primera versión admite una operación a la vez por sesión y varias sesiones entrelazadas. No se importan comandos, opciones ni permisos accionables. El archivo original permanece bajo tu control.

El adaptador de Codex consume objetos sintéticos de un único hilo en las pruebas. No abre conexiones ni envía decisiones. El receptor de Claude rechaza esos avisos de laboratorio.
