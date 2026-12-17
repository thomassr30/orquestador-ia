# Memoria — orquestador-ia
_Actualizada: 2026-11-18_

## Qué es
Harness local de hooks y guías SDD para varios asistentes de programación (Claude Code, Codex, Gemini CLI, Cursor, Copilot, OpenCode). Versión 3.1.0.

## Stack
JavaScript CommonJS en Node.js ≥18, sin dependencias; comandos y pruebas en package.json.

## Mapa de módulos (harness/src)
- `core.js`: decide cada evento (pre/post/stop/prompt/session/compact); falla cerrada para lo crítico (failSafe).
- `policy.js` (permisos, destinos de escritura de Bash con variables del mismo comando; worktrees del repo vía `worktree.family` y la memoria de Claude cuentan como permitidos), `gate.js` (GATE del plan), `aprobaciones.js` (confirmación exacta por HMAC, un uso).
- `state.js` (estado v2: candado con dueño, escritura atómica, .bak, cuarentena, migración), `eventos.js` (JSONL correlacionado, redacción, rotación).
- `resultado.js` (contrato aprobado/fallido/no_verificado/bloqueado/excepcion), `sensors.js` (controles + línea base), `verificacion.js` (cambios por git, huella, excepciones).
- `trabajo.js`: requisitos, tareas, evidencias; plan congelado al aprobar el GATE.
- `budget.js` (sub-agentes, minutos, tokens medidos), `capacidades.js` + `observado.js` (matriz por cliente, niveles de doctor), `adapters/` (contrato por cliente).
- `workspace.js` (detección del espacio de trabajo, mapa de proyectos, caché de 20 min; límites en config `espacio`: `profundidad`, `maxCarpetas`).
- `apagado.js`: interruptor por proyecto (`sdd-harness.js apagar [--todo --confirmar]` / `encender`, solo del usuario). Niveles `flujo` (config.js `aplicarFlujo`: gate nunca, sin sensores ni tope de sub-agentes; siguen git, secretos, permisos, deshacer) y `todo` (`core.handle` no decide nada salvo el aviso de sesión). Interruptor local en `estado/apagado/<hash>.json` (fuera del repo, manda sobre la clave `apagado` de harness.json); `cfg.apagado` y `cfg.apagadoOrigen` los pone `loadConfig`.
- `skills-proyecto.js`: descubre las skills del proyecto (`.claude/skills`, `.agents/skills`), marca las que chocan con una global y arma el bloque de contexto (solo nombre y ruta); lo usan `memory.js`, `workspace.js` y doctor.
- `perfiles.js` + `perfiles/<nombre>/` (perfil.json, harness.json, proyecto/): configuración de IA de un repo concreto aplicada con `sdd-harness.js perfil aplicar <n> [--confirmar]`; nunca borra, semillas solo si faltan, mezcla .sdd/harness.json, se niega con cambios sin commitear. Perfil incluido: `sag-laboratorio-frontend`.
- `bin/sdd-harness.js` (estado, doctor, trabajo, eventos, excepcion, linea-base, perfil…), `bin/sdd-eval.js` (evals con modelos, solo con --confirmar), `bin/sdd-hook.js` (entrada de hooks).
- `core/`: agentes, skills y reglas distribuidas (`core/rules/global.md` = CLAUDE.md global instalado).

## Comandos
`npm test` (unitarias + contrato de adaptadores + corpus `evals/corpus`, sin modelos); `node bin/sdd-harness.js doctor|trabajo|eventos`; `node bin/sdd-eval.js <tareas> --validar`.

## Trampas conocidas
- `loadConfig` parte de `structuredClone(DEFAULTS)`: sin ningún harness.json, `merge` devolvía el MISMO objeto y lo que se ajustaba después (apagado, gate, problemas) quedaba pegado para los demás proyectos del proceso. Cualquier ajuste nuevo sobre `cfg` es seguro; no vuelvas a mutar DEFAULTS.
- Un `.json` cuenta como código (`CODE_EXT`): una tarea de `trabajo` que declare `config/harness.json` y un control `tests` no se puede verificar con solo documentación; declarar los .md aparte.  Si sus sensores no producen resultados (ninguno revisa JSON), `verifyTask` igual corre «archivos» y los criterios manuales (arreglado 2026-11-23). `trabajo verificar` usa la copia instalada: para probar un arreglo de trabajo.js sin instalar, `node bin/sdd-harness.js trabajo verificar`.
- El harness que protege las sesiones es la copia instalada en ~/.sdd-orquestador: los cambios del repo no rigen hasta instalar/actualizar.
- Los tests no deben escribir credenciales literales (el propio harness lo bloquea): armarlas en tiempo de ejecución.
- `claude` real está en C:\nodejs junto a node.exe: los tests de sdd-eval usan SDD_EVAL_CLAUDE_BIN y un PATH sin esa carpeta.
- En Codex/OpenCode el git no destructivo se delega a reglas nativas (nativeGitAsk): usar Gemini/Cursor en pruebas de aprobación por chat de git.
- Leer stdin en scripts: como stream hasta «end», nunca fs.readFileSync(0) después de tocar process.stdin (en Linux/macOS queda no bloqueante y falla con EAGAIN si la entrada llega tarde; en Windows no se ve).
- Tests de hooks de Claude que pasan por la compactación dependen de ~/.claude/settings.json del equipo (claude-permisos.js): en CI no existe. Usar HOME/USERPROFILE y SDD_CLAUDE_MANAGED_DIR temporales (claudeEnv en hook.e2e.test.js). Para simular CI en local: HOME vacío fuera de %TEMP% y ruta de TEMP con las mayúsculas reales (si no, fallan sensors/corpus por artefacto).
- Commit = confirmación crítica (no bloqueo) desde 2026-11-03; bloqueado solo si el -m trae atribución de IA. La prueba sintética de bloqueo de doctor y de los fixtures `*-deny.json` es `gh pr create`. Git envuelto (cmd /c, bash -c, $(…)) no lleva gitRule: las reglas nativas por prefijo de Codex/OpenCode no lo ven.
- Comandos de scripts propios que se le indican al agente: siempre `{{SDD_HOME}}` (en core/) o `paths.harnessCmd()` (en harness/src), nunca `$HOME`. Los permisos nativos de cada cliente comparan el texto del comando contra la ruta resuelta (`hooks-config.ownScriptPerms`); con `$HOME` el asistente pregunta cada vez. Lo prueba `permisos-nativos.test.js`.
- `npm run update` se niega con cambios sin commit (hace pull): para probar cambios locales usar `node install.js`.
- «Determining…» (u otra palabra rotando) al terminar una tarea, en la extensión de VS Code, = el turno sigue abierto porque el hook Stop está verificando (lint/tipos/tests, hasta `presupuestoSeg` 600 s; el hook admite 900 s). Para diagnosticarlo: `sdd-harness registro` (eventos `sensores · iniciados/iniciado` sin `fin de turno` después = colgado o lento; el resultado trae `total N s` y `(N s)` por control). Los proyectos de un espacio se verifican de a `sensores.paralelo` (2); con 1 vuelve a ser secuencial.
- Un `allow` del hook en Claude Code no salta las reglas `ask`/`deny` de settings.json (y no actúa en modo plan): para liberar un comando hay que sacarlo también de las reglas nativas de install.js (CLAUDE_RULES/OPENCODE_RULES salen de rules.js; `GIT_LOCAL` = git libre). Las ediciones validadas devuelven `allow` (nativeAsk); los tests que esperaban `null` en una edición permitida ahora esperan `allow`.
- `classifyCommand` rechaza cualquier comando que mencione `.sdd-orquestador/estado` (aunque solo lea): para revisar eventos usa Grep, no Bash.
- El repo no tiene etiquetas y ni la 3.0.0 ni la 3.1.0 están publicadas: los cambios nuevos van en su entrada del CHANGELOG; no reescribir entradas de versiones anteriores (2.8.0 salió con 3 niveles).

## Contexto relevante
Decisiones de diseño 3.0.0 en `decisiones.md`; pendientes y riesgos residuales en `pendientes.md`.
Fuente del mapa: implementación 2026-11-03 (lotes 1-7).
