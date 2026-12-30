---
name: sdd-continue
description: Retoma un cambio SDD pendiente desde su última fase. Usar cuando el usuario quiera seguir o continuar un trabajo anterior, o escriba /sdd-continue.
---
# /sdd-continue — Retomar

Argumentos: $ARGUMENTS

1. Carga `sdd-orchestrator`.
2. Lee `<memoria>/sesion.md` y `MEMORIA.md` (y la conversación actual si sigue disponible). Si el usuario usó el modo registro, también `changes/<id>/state.json`.
3. Consulta `sdd trabajo estado` y `sdd siguiente --json`. Usa la sesión vinculada. Si cambió la conversación, comprueba el objetivo antes de vincularlo con `sdd trabajo usar ID`.
4. Resume dónde quedó el trabajo y continúa desde la primera tarea disponible. Una pausa explícita requiere que el usuario reanude. Revisa el diff y las evidencias antes de repetir operaciones.

Consulta también `sdd proyectos --json` si hay varias sesiones. Si la tarea tiene verificación pendiente, comprueba el resultado antes de repetir la implementación. Si falla el acceso, sigue con las tareas independientes.
