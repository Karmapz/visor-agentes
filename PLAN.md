# De RC.3 a BlinkDeck 1.0

## RC.3 · Candidata

- [x] Vincular consola y lectura de sesiones al proceso en vivo y a la reproducción. Conservar la demo sin cuenta.
- [x] Validar argumentos antes de cambiar ajustes, probar retirada y comprobar el puente en un puerto temporal.
- [x] Simular dos permisos con el mismo identificador en sesiones distintas y reanudar 30 sesiones en tres proyectos.
- [x] Rechazar grabaciones vacías o con líneas rotas antes de abrir la pantalla.

## RC.2 · Revisión

- [x] Distinguir Pausa de Privado. Conservar los permisos manuales y proteger preguntas.
- [x] Separar credenciales de avisos y pantalla. Evitar repetir todo el historial en reposo.
- [x] Generar la demostración sintética portátil e incorporar un formato de observación.
- [ ] Confirmar el navegador en 390, 640, 860, 1366 y 1920 px. Probar teclado, zoom, movimiento reducido y dos ventanas.
- [ ] Comparar la RC.1 y la RC.2 en la misma escena sin revelar datos reales.

## Beta · Uso real

- [ ] Verificar la fuente de eventos en un proyecto descartable. Primero observar, luego gestionar una denegación, una aprobación inocua y una pregunta.
- [ ] Probar caída de señal, caducidad, cierre, conexiones simultáneas y restitución de la configuración. Registrar sistema y versión.
- [ ] Medir una jornada real con 1, 7 y 30 agentes. Medir latencia, RAM, CPU y bytes durante ráfagas. Separar historial y actualizaciones si el coste aumenta.
- [ ] Revisar emparejamiento local, permisos del proceso y acceso a lecturas. Validar la primera imagen de privacidad y la recuperación de señal.
- [ ] Instalar desde cero en Windows. Medir el tiempo incluyendo la preparación de Node. Publicar compatibilidad solo en plataformas verificadas.

## 1.0 · Criterios de salida

- [ ] Cuatro de cinco personas distinguen en cinco segundos quién pide permiso, qué pide y qué falló.
- [ ] Instalación sin instrucciones adicionales en menos de dos minutos, sin pérdida de agentes en una jornada y sin decisiones cruzadas.
- [ ] Verificar dos fuentes independientes con eventos reales antes de anunciar compatibilidad multiagente en vivo. Etiquetar las capacidades de cada adaptador.
- [ ] Revisar licencia, cambios, capturas y descargas antes de integrar en main y etiquetar la versión.

## Encargos para colaboradores

Pedir a cada colaborador una única tarea en una rama propia. Indicar el escenario, los archivos permitidos y el criterio que permite cerrar la tarea. Para cambios de estilos, limitar el alcance a visor/tubo.css y la maqueta, regenerar la página y comparar antes y después. Para cambios en el motor, entregar primero una regresión con eventos ficticios. Nunca usar credenciales reales en pruebas. Reservar la revisión de decisiones, autenticación, privacidad y cambios de proveedor para revisión humana antes de integrar.
