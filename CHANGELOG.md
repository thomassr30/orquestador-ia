# Cambios

## 4.5.0 · Sin publicar

- Capturas en lote con Playwright MCP sin ventanas y limpieza limitada al plan aprobado.
- Recuperación de sesiones en Orca, supervisor opcional en macOS y renovación de verificaciones históricas.
- Selección por coste observado, controles móviles y reparación de CI con autorización por rama.
- [Guía y límites de la versión](docs/V45.md).

## 4.4.0 · Sin publicar

- Selección de controles por repositorio, revisión previa y recuperación de controles ausentes.
- Evidencia vigente por tarea y repositorio con reutilización limitada de sensores externos a la tarea.
- Aceptación individual por chat y avance técnico independiente de la revisión manual.
- [Uso y límites](docs/V44.md).

## 4.3.0 · Sin publicar

- Integración de Orca IDE con worktrees, Claude Code y Codex.
- Consultas de avance y pausa por chat, recuperación de sesiones, actividad de archivos y reintentos de red.
- Búsqueda de decisiones, coste relativo y estadísticas de recuperación.
- Integración de cambios concurrentes, reparación local de fallos remotos y control de CI pendiente.
- [Configuración y pruebas](docs/V43.md).

## 4.2.0 · Sin publicar

- El chat registra la aprobación de una propuesta aunque el permiso anterior siga aprobado. Un cambio de versión invalida la respuesta a la pregunta anterior.
- Ejecución paralela en copias temporales con asignación por dependencias y control de inactividad.
- Selección de ejecutores por complejidad, estadísticas opcionales entre proyectos y compactación de criterios.
- Monitor interactivo de terminal, selección de sesión y reconocimiento de incidencias del plan.
- Reparación de CI en hasta tres rondas, excepciones explícitas del contrato y verificación de GitHub Actions por ejecución.
- [Uso, pruebas de escala y duración](docs/V42.md).

## 4.1.0 · Sin publicar

- Contexto del plan aprobado y asignación por rol con agente de respaldo.
- Configuración y listado de proyectos por terminal. Reanudación de controles pendientes y límites ampliados.
- Reparación de CI local por tarea, adaptadores de GitLab y Azure DevOps y reversión con comprobación posterior.
- [Uso, requisitos y límites](docs/V41.md).

## 4.0.0 · Sin publicar

- Cola de ejecución con dependencias, recuperación, puntos de restauración y reanudación por sesión.
- Panel local con avance, controles, filtros, decisiones, archivos, pausa y reanudación.
- Ayuda y métricas de sesión. Aprobación explícita por sesión cuando hay varias.
- Los planes nuevos con interfaz requieren controles de flujo, visuales y de accesibilidad. Los proyectos deben proporcionar los scripts o comandos correspondientes.
- Entrega de terminal opcional con GitHub CLI, seguimiento de CI y comprobación posterior al despliegue.
- [Migración, modos y límites](docs/V4.md).

### Apruebas el plan una vez: el trabajo corre completo y solo se confirma lo que borra
- **El problema:** las confirmaciones detenían el trabajo a mitad del plan. En un proyecto real fueron 178 en nueve días: 105 por `send_message`, una herramienta interna de Claude Code; 14 por la carpeta de borradores de la propia sesión; 13 por abrir páginas de documentación; 9 por la red local, y solo 11 por git.
- **Con el plan aprobado (o «directo»):** dependencias, comandos que el harness no reconoce y escrituras en otras carpetas del usuario corren sin preguntar. En Claude Code y Copilot el harness responde `allow`, así tampoco pregunta la herramienta. Un pedido nuevo exige otra vez su plan.
- **Git normal, sin confirmación:** commit, push, pull, merge, rebase, ramas, `stash`, tags. Antes de uno que puede cambiar archivos se guarda un punto de restauración. Las instrucciones ya no le piden a la IA detenerse a preguntar; hace commit o push solo si se lo pides o está en el plan.
- **Antes de aprobar un plan:** el git normal tampoco lo frena el GATE cuando va junto a otro comando (`git push && sleep 5`), y `gh run watch` cuenta como consulta. Un parche (`git apply`) o cualquier parte que escriba archivos sí se frena.
- **Siempre se confirma:** borrar archivos o datos, el git que descarta trabajo (`reset --hard`, `clean`, `restore`, `push --force`, borrar ramas, tags o stashes; ahora también con banderas agrupadas, como `push -uf`), alias de git, infraestructura, bases de datos, publicar, `sudo`, MCP de terceros que escriben y la configuración del harness. Ahora también los borrados en código en línea (`node -e`, `python3 - <<EOF`) y los verbos `trash`, `purge` o `destroy` de un MCP.
- **Falsas alarmas corregidas:** el MCP `claude-code-remote`; `/tmp` en macOS y Linux; `$(cmd 2>/dev/null)`; IP privadas y variables del propio comando; rutas largas de documentación; y el mensaje de un commit o el código de Python leídos como si fueran comandos de shell.
- **Para volver a lo anterior:** `"permisos": { "confirmaciones": "siempre" }`, global o por proyecto. El modo `estricto` lo implica.
- **Al actualizar:** reinstala (`npm run install-global`) para que los permisos nativos de Claude Code, Codex y OpenCode dejen de preguntar por el git normal.

### Claude Code Desktop: el panel de pasos ya no pide confirmación
- **El problema:** Claude Code Desktop trae un servidor MCP interno, `ccd_turn`, cuya herramienta `update_plan` avanza la lista de pasos del panel. Por el verbo `update`, el harness la trataba como una escritura en un servidor externo y pedía confirmación crítica en cada paso.
- **Ahora:** `ccd_turn` queda entre los servidores libres, junto a Playwright, Chrome DevTools y Context7: solo actualiza la interfaz del cliente.
- **Sin cambios:** cualquier otro servidor MCP que escribe o ejecuta sigue pidiendo confirmación (incluidos los conectores de claude.ai y la publicación de artefactos).

### La línea base se toma sola, también con cambios sin commit
- **El problema:** `linea-base` se negaba a correr con cambios sin commit, que es justo la situación al terminar un desarrollo. El agente terminaba pidiéndole al usuario que la tomara, y los sensores dejaban «no verificado» cualquier error previo.
- **Ahora:** se toma en una copia temporal del último commit (`git worktree` desechable en la carpeta temporal del sistema, con `node_modules` enlazado y sin hooks), así que no importa si hay cambios ni los toca. Si al terminar aparecen errores en archivos no modificados y falta la línea base del commit actual, los sensores la toman solos con el tiempo que queda y comparan: mismos errores → aprobado, nuevos → fallido. El agente ya no se la pide al usuario.

### Con el plan aprobado, crear o modificar archivos por comandos ya no pide confirmación
- **El problema:** un comando como `for P in ios android; do cat > $P/index.ts <<EOF … EOF; done` pedía confirmación crítica aunque el plan estuviera aprobado. El harness no resolvía `$P` y trataba cualquier destino sin resolver como escritura fuera del proyecto. Además leía el cuerpo de los heredocs como comandos (un `(a) => a > 0` de TypeScript contaba como redirecciones), y el GATE frenaba lecturas con `$(…)` como `n=$(grep …)`.
- **Ahora:** las variables de bucle `for` con valores literales se resuelven por cada valor y cada ruta pasa por las protecciones de siempre. El cuerpo de un heredoc que recibe solo `cat` o `tee` es contenido (si lo recibe un intérprete, git o una sustitución, se sigue analizando). Un destino que aun así no se resuelve lo cubre el plan aprobado, igual que una edición. En el GATE, `$(…)` se juzga por el comando de adentro.
- **Sin cambios:** el git de escritura, borrar, la configuración del harness, de los hooks y de MCP, los secretos y escribir en una ruta reconocible fuera del proyecto siguen pidiendo confirmación o se bloquean.

### Desinstalar: conservar los datos o eliminar el harness por completo
- Desde que la memoria vive en `~/.sdd-orquestador/proyectos/`, `--uninstall` la borraba junto con todo el directorio. Ahora la conserva (como `harness.json`); `--uninstall --borrar-memoria` la borra también.
- **Nuevo `--uninstall --todo`:** elimina el harness por completo: lo de cada herramienta, `~/.sdd-orquestador` entera (configuración, memoria, estado, puntos de restauración) los respaldos `*.bak-sdd` y la actualización automática del repositorio del orquestador (`core.hooksPath`). Muestra una vista previa y solo borra con `--confirmar` (o respondiendo «s» en la terminal). No toca los repositorios ni los servidores MCP; avisa de las carpetas `.sdd/` de los proyectos.

### Tests: menos errores falsos según el proyecto
- **Angular 21+ (Vitest):** `ng test` se arma según el builder del target `test` en `angular.json`. Solo Karma recibe `--browsers=ChromeHeadless`; con `@angular/build:unit-test` (Vitest, el predeterminado desde la v21) y Web Test Runner va `--watch=false`, y el Jest de Angular va sin opciones (no acepta `--watch`). Antes `--browsers` pasaba Vitest a modo navegador y fallaba por faltar `@vitest/browser`/Playwright. En workspaces con varios proyectos se prueba el proyecto de los archivos tocados.
- **Se respeta el script `test`:** con jest y vitest se conservan `--config`, `--project`, `cross-env`, variables (`NODE_ENV=test jest`) y `node … jest.js`; se quitan solo el modo observación y los filtros de archivos. Un script compuesto (`build && jest`) se corre tal cual como suite completa.
- **Atribución:** en la suite completa, una falla solo se atribuye al cambio si una línea de error o de traza nombra un archivo tocado (antes bastaba con que la salida lo nombrara, aunque fuera en un test que pasó).
- **Herramienta faltante:** falta de `@vitest/browser`, Playwright, jsdom/happy-dom, navegador que no arranca u «Unknown argument» quedan como «no verificado», no como fallo del código.

### Deshacer solo lo de la IA, por tarea o por archivos, sin perder tus cambios (A08)
- **El problema:** `deshacer` devolvía los archivos enteros al punto de antes del turno. Si después editaste a mano alguno de esos archivos, tus cambios se perdían también, y no había forma de deshacer una sola tarea.
- **Ahora:** al terminar cada turno que modificó archivos se guarda también cómo quedaron (`refs/despues/<id>` en el almacén interno). Con `deshacer --tarea T-01` (los archivos que declara la tarea, desde que empezó) o `deshacer --solo a.js,src/` se quita solo el cambio de la IA: si el archivo sigue como lo dejó la IA vuelve al estado anterior; si lo editaste después, el cambio de la IA se aplica al revés con una fusión de 3 vías (`git merge-file`) y lo tuyo se conserva. Varios turnos se deshacen del más reciente al más antiguo.
- **Si se pisan:** cuando tus cambios y los de la IA tocan las mismas líneas, el archivo es binario o lo borraste, ese archivo no se toca y se indica por qué. Siempre hay vista previa (s/N en la terminal o `--confirmar`) y se guarda el estado actual para rehacer.
- **Límite:** solo funciona con turnos guardados desde esta versión; los anteriores siguen con `deshacer` completo.

### Comandos compuestos: se juzga lo que realmente se ejecuta
- `xargs <cmd>`, `find … -exec/-execdir/-ok <cmd>` y `find … -delete` se clasifican por el comando interno (`xargs rm` o `find -delete` piden confirmación crítica como `rm`). Pasar texto por una tubería a un intérprete (`… | sh`, `bash`, `pwsh`, `cmd`…) pide confirmación crítica: ejecuta como comandos lo que recibe. Antes estos casos podían pasar como lectura.

### Comando corto `sdd` y confirmación s/N en la terminal
- **`sdd <subcomando>`** equivale a `node "~/.sdd-orquestador/bin/sdd-harness.js" <subcomando>` en Windows, macOS y Linux. El instalador copia `cli/` a `~/.sdd-orquestador/cli` y lo registra con `npm install -g` (npm crea `sdd.cmd` en Windows y el enlace en macOS/Linux). El lanzador solo carga la copia instalada. Si ya hay otro `sdd` en el PATH o npm no puede instalar global, se avisa y no se toca nada; `--no-cli` lo omite y la desinstalación lo quita.
- **Mismos permisos que el comando largo:** la política evalúa `sdd …` (y `sdd.cmd …`) exactamente como `node …/sdd-harness.js …`: lo crítico sigue pidiendo confirmación y lo que decide el usuario (aprobar, aceptar, apagar…) sigue negado a la IA. Se agregan las reglas nativas equivalentes en Claude Code, Codex, OpenCode y Gemini CLI, y el prefijo para Cursor y Copilot.
- **s/N en vez de `--confirmar`:** `perfil aplicar <nombre>` y `deshacer` muestran la vista previa y, si los ejecutas en una terminal interactiva, preguntan «(s/N)». Sin terminal (cuando los ejecuta la IA) o con variables de una herramienta de IA, no preguntan y siguen exigiendo `--confirmar`.
- Los scripts propios se reconocen también con un `SDD_HOME` propio (antes solo bajo `~/.sdd-orquestador`).

### Varios trabajos por proyecto, uno por conversación
- **El problema:** el trabajo verificable era un único `trabajo.json` por proyecto. Dos conversaciones en el mismo repo compartían plan y tareas, el «trabajo plan» de la segunda quedaba como propuesta sobre el de la primera y los sensores de una contaban como intentos de la otra (y podían bloquear sus tareas por «sin progreso»).
- **Ahora:** cada trabajo vive en `estado/<proyecto>/trabajos/<id>.json` y cada sesión queda vinculada al suyo. Un plan desde una conversación sin trabajo propio crea uno nuevo. Los resultados de los sensores solo cuentan en el trabajo de su sesión.
- **Tras /clear o en otra conversación:** si hay un único trabajo abierto y es de otra sesión, se muestra en el contexto (no se pierde), pero no se modifica hasta vincularlo con `trabajo usar <id>`. Con varios abiertos se listan. Nuevos comandos: `trabajo listar`, `trabajo usar <id>` y la opción `--trabajo <id>` en todos los subcomandos.
- **Migración:** el `trabajo.json` anterior pasa a `trabajos/` la primera vez (queda una copia como `trabajo.json.migrado`). Si está dañado, se informa como antes y nunca se da por bueno.

### Una aprobación por plan también en Codex, y los borrados ya no pasan como ediciones (E2, primera parte)
- **Medición (A02, simulada con los payloads nativos):** con el plan aprobado una vez, 30 cambios y 15 altas dan 45 `allow` en Claude Code. En Codex, PreToolUse no puede devolver `allow` sin reescribir ni `ask` (cualquier decisión se envía como `deny`), así que el harness no opinaba y Codex decidía por su cuenta.
- **Codex PermissionRequest:** se registra solo para `apply_patch|Edit|Write`. Cuando Codex está por mostrar su diálogo para una edición, el harness la evalúa con los mismos controles que PreToolUse: si la valida (plan aprobado, dentro del proyecto, sin secretos ni reglas violadas) la aprueba sin diálogo; si la rechazaría, la rechaza; si es crítica, deja que pregunte Codex. Comandos, MCP y red siguen con la aprobación normal de Codex.
- **Borrados:** `*** Delete File` en un parche y las herramientas `delete`/`delete_file` se marcan como borrado y piden confirmación crítica por archivo, igual que `rm`. Antes se aprobaban como una edición más. Un alta o un cambio en el mismo parche sigue siendo automático.
- **Sin comprobar en clientes reales:** que Codex no muestre su diálogo tras el `allow` de PermissionRequest y que Claude Code no pregunte por cada `Write` (A17).

### La memoria del proyecto sale del repositorio (E1)
- **El problema:** al cerrar o compactar una sesión, el harness escribía `.sdd/memoria/sesion.md` dentro del proyecto, y las instrucciones pedían a la IA mantener ahí la memoria. Cada repo terminaba con una carpeta `.sdd/` del orquestador.
- **Ahora:** la memoria vive en `~/.sdd-orquestador/proyectos/<id>/memoria/` (bajo `SDD_HOME` si está definido), una carpeta por proyecto con el mismo id que el estado (hash de la ruta). `proyecto.json` anota a qué ruta corresponde. Lo usan el contexto al iniciar y tras compactar, el checkpoint de sesión, `sdd-memory.js` (nuevo `ruta`), el mapa del espacio de trabajo, `sdd-workspace.js` y `doctor`.
- **Migración sin pérdida:** si el proyecto tiene una `.sdd/memoria/` antigua, se copia la primera vez que hace falta (carpeta temporal + rename). El original no se borra.
- **Permisos:** la IA lee y edita la memoria externa sin diálogo (con el control de secretos de siempre); el resto de `~/.sdd-orquestador` sigue protegido. Escribir en `.sdd/memoria` del repo se rechaza con la ruta correcta. En Claude Code (macOS y Linux) el instalador agrega `Read` y `Edit` para esa carpeta.
- **Instrucciones:** reglas globales, agentes y skills hablan de `<memoria>` (la ruta exacta llega en el contexto SDD) en vez de `.sdd/memoria/`.
- **Límites:** la memoria ya no se comparte por git con el equipo. Un worktree o una copia movida de lugar empiezan con memoria propia. `.sdd/harness.json` y `.sdd/workspace.json` siguen en el repo: son configuración del equipo.

### Los sensores ya no dan por verificado lo que no probaron
- **Lotes completos (A06):** las rutas para eslint, vitest, jest y los comandos con `{archivos}` se cortaban en 40, o en 10 si eran largas, sin avisar; Go se cortaba en 30 paquetes. Ahora se reparten en lotes (40 archivos o 6000 caracteres; 30 paquetes en Go) y se ejecutan todos. Un lote que falla hace fallar el control.
- **Cero pruebas no es aprobado (A07):** un control `tests` que sale con código 0 sin haber ejecutado ninguna prueba (`--passWithNoTests`, suite vacía, `[no test files]`) queda «no verificado». Se lee el recuento de node --test, jest, vitest, mocha, karma, jasmine y go test. Si la salida no trae recuento, se aprueba por el código, con el aviso «no se pudo leer cuántas pruebas corrieron».

### Confirmaciones solo para lo crítico
- **El síntoma:** en un proyecto multi-repo con worktrees se acumularon más de 750 pedidos de confirmación (en dos archivos de registro de eventos), la mayoría por acciones rutinarias:
  - ~390 por git local (`add`, `fetch`, `stash`…);
  - ~280 por ediciones en worktrees hermanos, tratadas como «fuera del proyecto»;
  - ~160 por redirecciones con variables (`> $SP/respaldo_$r.patch`);
  - las notas de la memoria automática de Claude Code.

  Además, Claude Code en su modo por defecto preguntaba por cada edición dentro del proyecto, porque el harness no se pronunciaba.
- **Ediciones automáticas:** una edición dentro del proyecto que pasó todos los controles (plan aprobado, sin secretos, sin reglas propias violadas, fuera de `.git` y de la configuración protegida) recibe `allow` en Claude Code y Copilot, sin diálogo por archivo. Las reglas `deny`/`ask` del usuario en la herramienta siguen valiendo, y en modo plan de Claude Code el `allow` no tiene efecto. Se apaga con `permisos.edicionesAutomaticas: false`.
- **Worktrees:** los worktrees del mismo repositorio, y de los repos del espacio de trabajo, cuentan como parte del proyecto, con las mismas protecciones. Se leen de `.git/worktrees/*/gitdir`, sin lanzar git (`worktree.family`).
- **Memoria de Claude Code** (`~/.claude/projects/*/memory/`): se escribe sin confirmación, pero sin secretos. Las transcripciones y la configuración siguen protegidas.
- **Variables en destinos de escritura:** se resuelven las que define el mismo comando (`SP=…`, `export X=…`). Si solo falta resolver el nombre del archivo, decide la carpeta. Una carpeta sin resolver, una variable sola (`> $OUT`) o una sustitución `$(…)` siguen pidiendo confirmación.
- **Git local y recuperable sin confirmación:** `add`, `fetch`, `stash`/`stash push`/`stash save`, `worktree add`, crear una rama y más lecturas (`ls-remote`, `rev-list`, `show-ref`, `check-ignore`, `config --get-regexp`…). Commit, push, pull, merge, rebase, reset, restore, checkout, `stash pop/drop`, tags, borrar ramas y todo lo destructivo siguen con confirmación. Los permisos nativos que escribe el instalador (Claude Code, OpenCode y las reglas de Codex) siguen la misma lista (`GIT_LOCAL` en `rules.js`).

### Borrar o reiniciar una base de datos es decisión crítica, también por ORM o scripts
- **El hueco:** los clientes de base de datos (`psql`, `sqlcmd`, `mysql`, `mongosh`) ya pedían confirmación, pero un reinicio hecho con un ORM o una herramienta de migraciones pasaba como «comando no reconocido». Por ejemplo `npx prisma migrate reset`, `node ace migration:fresh` o `db:wipe`, `typeorm schema:drop`, `sequelize db:drop`, `dotnet ef database drop` o `docker compose down -v`. Esos comandos los decidía la herramienta con sus propios permisos, y en modo automático, o con `npx` permitido, corrían sin preguntar.
- **Ahora** son decisión crítica (`DB_DESTRUCTIVE` en `rules.js`):
  - reinicios, borrados y reversiones de Prisma, AdonisJS, TypeORM, Sequelize, Knex, EF Core, Rails y Laravel;
  - `docker compose down -v`, `docker volume rm/prune` y `docker system prune`;
  - los scripts del proyecto cuyo nombre dice `drop`, `reset`, `wipe`, `fresh`, `purge`, `truncate` o `seed` (`npm run db:reset`, `pnpm db:drop`…);
  - más clientes: `mongo`, `mariadb`, `sqlite3`, `cqlsh`, `clickhouse-client`, `dropdb`, `dropuser` y `pg_restore`.
- **Límite:** lo de los scripts es una heurística por el nombre. Un script con otro nombre que borre datos se agrega por proyecto en `permisos.preguntar`.

### Aceptar el trabajo desde el chat
- **El síntoma:** cuando solo faltaban criterios manuales, responder «acepto» en el chat no servía. El GATE lo trataba como un pedido de cambio nuevo y bloqueaba las ediciones, y la IA no podía ejecutar `trabajo aceptar` por ti, así que había que ir a la terminal.
- **Ahora**, cuando solo faltan criterios manuales, «acepto» (o «aceptado», «lo acepto», «sí, acepto», «acepto CA-02 y CA-03») registra la aceptación funcional igual que `trabajo aceptar`, sin abrir el GATE. La registra el hook que recibe tu mensaje, no la IA: `trabajo aceptar` sigue reservado al usuario. La aceptación queda marcada con `via: chat` y en `sdd-harness registro` (evento `trabajo · aceptado`).
- **Se acepta solo si se cumplen todas estas condiciones:**
  - el plan está aprobado y no hay un plan nuevo propuesto;
  - no hay preguntas abiertas;
  - todos los criterios automáticos tienen evidencia vigente y falta al menos uno manual;
  - el mensaje completo es la aceptación: «acepto, pero cambia X», un informe de otro agente o un texto pegado no cuentan.

  Si algo falta, la IA recibe el motivo y te lo explica, y el intento queda en el registro como `aceptación no registrada`.
- **Configurable:** `"trabajo": { "aceptarEnChat": false }` vuelve a exigir la terminal. Desde la terminal, `trabajo aceptar` funciona como antes y no exige esas condiciones.

### Revisión de seguridad al final de cada desarrollo (skill `security-audit` de Cloudflare)
- **Se incluye la skill [`security-audit`](https://github.com/cloudflare/security-audit-skill)** en `core/skills/security-audit/`. Es una copia sin modificar del commit `c1c8a8c`, con su licencia MIT, y `ORIGEN.md` explica cómo actualizarla. Se revisó completa antes de incluirla: los validadores `.cjs` solo leen archivos y no usan la red ni ejecutan comandos.
- **Al cerrar cada desarrollo** (feature, fix, refactor, dependencias o ticket), el verifier la aplica en **modo guía** sobre lo modificado (`sdd-verify` 3a). Revisa qué fronteras de confianza cruza cada archivo tocado y si el cambio abre una vulnerabilidad real, con evidencia archivo:línea. No escribe archivos ni ejecuta código.
  - Un hallazgo crítico o alto confirmado rechaza la verificación: decides tú si se corrige o se acepta la excepción.
  - Con PBI, los hallazgos pasan al QA review como Tasks, sin pasos de explotación en el texto.
- **La auditoría completa**, con seis fases e informe en `~/security-audit-skill/` fuera del repo, corre solo si la pides («haz una auditoría de seguridad»). La carpeta de salida se confirma contigo antes de empezar.
- **Limitación en Windows**: los validadores de la skill usan `O_NOFOLLOW` y `O_NONBLOCK`, que Windows no tiene, y rechazan cualquier archivo (7 de sus 65 tests fallan allí). El modo guía no los usa. La auditoría completa hay que correrla en WSL o Linux. Se dejó la copia intacta y está documentado en `ORIGEN.md`.
- Su descripción entra en el contexto de todas las sesiones, como la de cualquier otra skill. Si no la quieres, exclúyela en `config/skills.json`.

### QA review contra el PBI al terminar un desarrollo
- **Skill nueva `qa-pbi-review`.** Cuando un desarrollo viene de un PBI o HU (`sdd-ticket`, o `feature`/`fix` con PBI), antes de cerrar el orquestador valida lo terminado contra **toda** la especificación, no solo contra los criterios. Por MCP lee el PBI o la HU, su padre, sus Tasks, los comentarios, los adjuntos y las páginas de wiki enlazadas, y arma una lista de verificación donde cada ítem lleva su fuente. Tres validaciones corren en paralelo:
  - `sdd-reviewer` revisa el código;
  - `sdd-qa-functional` prueba la app corriendo con el MCP de navegador;
  - `sdd-ui-reviewer` compara cada frame de Figma **en números** (tipografía, colores, espaciado, tamaños, íconos, textos) contra el inventario de `figma-design`. El criterio es **idéntico**: cualquier diferencia o elemento sobrante cuenta como brecha.

  El resultado es una matriz «ítem (fuente) · código · navegador · diseño · estado» con una tabla de diferencias por frame y el veredicto.
- **Una Task por brecha.** Cada criterio que no se cumple y cada bug encontrado se proponen como Task, con el criterio de referencia, lo observado y cómo comprobar la corrección. Las Tasks se crean como hijas del PBI en Azure Boards (`wit_work_item_write` + `wit_work_item_link_write`) **solo con el «sí» del usuario**, que el harness ya exigía. Si un hijo existente ya cubre la brecha, no se duplica, y no se tocan el estado ni las asignaciones del PBI. En otros gestores las Tasks quedan como texto propuesto.
- **Dudas: primero a ti, después una Task de consultas.** Hay duda cuando las fuentes se contradicen, cuando falta un dato en el diseño, hay estados que Figma no dibuja o una regla no está definida en ninguna fuente. Primero se pregunta en el chat. Lo que no puedas responder va a una Task «Consultas: <PBI>» hija del PBI, redactada con la skill `humanizer` en español latino. Cada pregunta trae su contexto, qué dice cada fuente, las opciones que se ven, qué se usó por ahora y qué queda bloqueado, de modo que se entienda sin haber estado en la conversación.
- **Imágenes en las Tasks**: la captura del frame de Figma (`get_screenshot`) junto a la de la app en la misma zona, y la del bug cuando falla. Se guardan fuera del proyecto. Si el MCP de Azure DevOps tiene una operación para adjuntar archivos, se suben con confirmación; si no la tiene, se entregan las rutas para que las arrastres al work item.
- **También a pedido**: «QA review del PBI 4521» entra por `sdd-qa`. Integrado en `sdd-ticket` (§6 y cierre), en la fase `qa*` de `sdd-orchestrator`, en `sdd-qa-functional`, en `tracker-azure-boards` y en el enrutamiento de `global.md`.
- Para que rija en tus sesiones hay que instalar: `node install.js`.

### Apagar y encender el harness en un proyecto con un comando
- **`sdd-harness.js apagar` y `encender`**, desde tu terminal y por proyecto. Antes había que crear `.sdd/harness.json` a mano (`"gate": "nunca"`), y eso solo quitaba el GATE: los sensores seguían corriendo y bloqueando el fin del turno.
- **Dos niveles.** `apagar` (flujo) quita el GATE, los sensores al editar y al terminar y el tope de sub-agentes, y la IA recibe el aviso de trabajar como asistente normal; siguen git con confirmación, secretos, permisos y puntos de restauración, y no se escribe `sesion.md` en el repo. `apagar --todo` apaga el harness por completo en ese proyecto y exige `--confirmar` (la vista previa va primero), porque también quita las protecciones de secretos y git.
- **El interruptor es local**: vive en el estado del harness (`estado/apagado/`), fuera del repositorio, así que no ensucia `git status` ni se commitea por error. La clave nueva `apagado` (`flujo` | `todo`) en `.sdd/harness.json` apaga el proyecto para todo el equipo; si hay interruptor local, manda él. Un interruptor ilegible deja el harness encendido.
- **Solo el usuario**: `apagar` y `encender` se suman a lo que decide únicamente el usuario. El hook los bloquea si los intenta el agente y ningún permiso nativo (Claude, Codex, OpenCode) los preaprueba. Para que las reglas nativas rijan hay que instalar: `node install.js`.
- **Se ve**: `estado` y `doctor` muestran `Harness: APAGADO …` (y `doctor --json` trae `proyecto.apagado`). La IA recibe el aviso al iniciar la sesión, o una vez en el siguiente mensaje si ya estaba abierta; al encender recibe el aviso inverso. En el nivel `todo` la sesión abierta no recibe el aviso hasta la siguiente. Los cambios de estado quedan en `sdd-harness registro` (evento `interruptor`).
- **Corrección de paso**: `loadConfig` devolvía el propio objeto de valores por defecto cuando no había ningún `harness.json`, y lo que ajustaba después quedaba pegado para los demás proyectos del mismo proceso. Ahora trabaja sobre una copia.

### El fin de turno ya no espera la suma de todos los repos
- **El síntoma:** al terminar una tarea que tocó varios repos, el cliente se quedaba con el spinner («Determining…» en la extensión de VS Code) durante minutos aunque la respuesta ya estuviera escrita. El turno no se cierra hasta que termina el hook `Stop`, y ese hook corría lint, tipos y tests de cada proyecto **uno tras otro** (hasta `presupuestoSeg`, 600 s; el hook admite 900 s). Con Angular son `ng build` y `ng test` con Chrome headless por repo.
- **Proyectos en paralelo** (`sensores.paralelo`, 2 por defecto; `1` vuelve al comportamiento anterior). Cada proyecto conserva su carpeta, su configuración y su línea base, y los resultados salen en el orden de los proyectos, no en el de término. El presupuesto de tiempo sigue siendo uno solo y medido en reloj: ningún proyecto pasa de `presupuestoSeg` desde el inicio.
- **El log dice dónde se va el tiempo.** Antes el evento `sensores` no guardaba duraciones, y un `Stop` colgado no dejaba ninguna huella. Ahora:
  - `sensores · iniciados` al empezar, con los archivos, el presupuesto y el paralelismo;
  - `sensores · iniciado · <proyecto>` al empezar cada proyecto del espacio;
  - el resultado trae `total N s` y `(N s)` por control en `sdd-harness registro`, y los milisegundos en `verificacion.ms` y `verificacion.controles[].ms` del JSONL.
- No cambia qué se verifica, qué bloquea ni cuándo se da algo por «no verificado». Un proyecto solo (sin espacio) corre igual que antes.
- Para que rija en tus sesiones hay que instalar: `node install.js` (con cambios sin commit, `npm run update` se niega).

### Azure por proyecto: sirve al abrir la carpeta, el workspace o un repo suelto
- **`--alcance=proyecto` en una carpeta con varios repos** ya no escribe solo en esa carpeta. La herramienta solo lee el `.mcp.json` de la carpeta que abre, no el de las de arriba. Con un `*.code-workspace` parte en una de sus carpetas, así que el registro hecho en la carpeta contenedora no se cargaba. Ahora se registra en tres lugares:
  - la carpeta contenedora;
  - cada carpeta de sus `*.code-workspace`, que se leen con comentarios y comas finales, como los guarda VS Code;
  - cada repo de adentro.
- **En los repos el archivo va a `.git/info/exclude`** (exclusión local), no al `.gitignore`. Un `.mcp.json` que el repo ya versiona no se toca y se avisa.
- `--solo-carpeta` conserva el comportamiento anterior.
- En un repo suelto pasa lo mismo: si el archivo es nuevo, va a `.git/info/exclude`. Antes solo se sugería agregarlo al `.gitignore`, y el archivo aparecía en `git status`.
- El harness ya reconocía los `*.code-workspace` para el mapa del espacio y la memoria (`workspace.js`). Lo que faltaba era el registro de MCP.

### Los scripts del orquestador ya no piden permiso en cada asistente
- **Ruta real en vez de `$HOME`.** Las reglas globales y los mensajes del harness (doctor, aprobar desde la terminal, estado verificable) le indicaban al agente `node "$HOME/.sdd-orquestador/bin/sdd-harness.js" …`. Los permisos nativos comparan el texto del comando, así que no coincidía con la regla que escribe el instalador (ruta resuelta) y el asistente preguntaba cada vez; además `$HOME` no existe en `cmd.exe`. Ahora `global.md` usa `{{SDD_HOME}}` como las skills, y los mensajes usan `paths.harnessCmd()`.
- **Permiso nativo en cada cliente**, desde una sola fuente (`rules.OWN_SCRIPTS` y `hooks-config.ownScriptPerms`):
  - Claude Code: `allow`, como antes, más `ask` explícito para lo que decide el usuario.
  - Codex: `prefix_rule` `allow`, con la ruta escrita con `/` y con `\`.
  - OpenCode: `allow` en `permission.bash`.
  - Gemini CLI: `tools.allowed`. Se quita al desinstalar.
  - Cursor y VS Code Copilot guardan la lista en su propia configuración: el instalador indica los prefijos exactos. Para Cursor deja además `~/.sdd-orquestador/reglas-globales.md`, con las rutas ya resueltas, para pegarlo en User Rules.
- **Lo que decide el usuario nunca queda preaprobado**: `aprobar`, `directo`, `liberar`, `excepcion` y `trabajo aceptar|descartar` (`rules.HARNESS_USER_ONLY`) quedan en `ask`/`prompt` donde el cliente lo permite. En Gemini y en todos los clientes los sigue bloqueando el hook del harness. `deshacer --confirmar`, `perfil … --confirmar`, `workspace --aplicar` y `worktree` los sigue confirmando el harness.
- `sdd-improve.js` entra en la lista de scripts propios, como ya lo trataba la política.

### Las tareas de documentación ya se pueden verificar
- **`trabajo verificar` en una tarea sin código** (README, textos de skills) quedaba «no verificado» para siempre: no corría ningún sensor y `combinar([])` no aprueba nada, aunque el usuario hubiera aceptado. Ahora comprueba que existan los archivos declarados (control `archivos`) y toma los criterios `manual` como aprobados cuando el usuario aceptó el trabajo. Las tareas con código no cambian.
- En una tarea sin código, los controles de código que hereda de su requisito (por ejemplo `tests`) ya no son obligatorios para la tarea: los cubren las tareas con código, y el estado del requisito sigue exigiendo esa evidencia.
- `trabajo verificar` imprime el motivo cuando no corre ningún control, en vez de mostrar solo el estado de la tarea.

### El plan se cruza con el proyecto, y las fuentes externas no fallan calladas
- **`trabajo plan` exige el cruce con el código.** Cada tarea tiene que declarar los archivos que toca, y al menos uno de los declarados en todo el plan tiene que existir ya. Un plan armado solo con el ticket y el Figma no nombra ningún archivo real, y eso ahora se rechaza al registrarlo en vez de aparecer al verificar, cuando ya se aprobó y se desarrolló. Para lo que de verdad arranca de cero: `trabajo plan … --sin-base "motivo"`, que queda registrado y se muestra junto al plan y en el resumen que lee el agente.
- **Aviso al mencionar un ticket o un Figma.** En el primer mensaje donde aparece una clave de ticket o un enlace de Figma, el harness recuerda tres cosas: confirmar el acceso con una llamada barata antes de la lectura completa, reportar de inmediato lo que no responda o vuelva vacío en vez de reintentar en silencio, y cruzar el plan con el código existente. Va en `UserPromptSubmit`, que ya corría: no agrega llamadas de hook.
  - No se hizo en `PostToolUse` a propósito: en Claude Code, Codex, Cursor y Gemini el harness solo recibe resultados de ediciones (`resultados: 'ediciones'` en sus adaptadores), así que un chequeo de resultados de MCP sería código muerto justo en las herramientas más usadas.
- **`sdd-ticket`**: paso 0 nuevo (confirmar acceso antes de leer) y paso 3 reescrito, que ahora pide una tabla por requisito con archivos reales en vez de un párrafo.

### El token de Azure lo guarda el harness
- **`sdd-harness credencial azure <alias> --usuario <correo>`**: pide el token **sin mostrarlo en pantalla**, lo codifica como lo espera el servidor (base64 de `correo:token`) y lo guarda en `~/.sdd-orquestador/credenciales/<alias>.json` con permisos 0600. También `credencial listar` (sin el valor) y `credencial borrar <alias>`.
- **Lanzador `bin/sdd-mcp.js`**: lee la credencial y se la entrega al servidor por el entorno del proceso hijo. Así el token **no entra en la configuración de ninguna herramienta**; si fuera ahí, registrar el servidor en las seis dejaría seis copias en texto plano. Todo lo que dice el lanzador va por `stderr`: `stdout` es el canal del protocolo MCP y un solo carácter de más rompe la sesión.
- **`--auth=pat` registra por el lanzador**, no `npx` directo. El alias de la credencial y el `--nombre` del servidor son el mismo.
- **La carpeta de credenciales cuenta como archivo con secretos** para la política (`SECRET_FILES`), junto con `clave-aprobaciones`: el agente no puede leerla ni pasarla a un comando.
- **`doctor`** lista las credenciales y avisa si alguna quedó con permisos abiertos o ilegible. Registrar el servidor y olvidar la credencial (o al revés) arrancaba igual y fallaba recién al primer uso, callado desde el chat.
- Esto **no es cifrado**: 0600 protege de otros usuarios de la máquina, no de algo que corra como tú. La ganancia es sacar el token de seis configuraciones y del entorno.

### Azure DevOps: del servidor remoto al local
- **`config/mcp.json` registra el servidor local (`@azure-devops/mcp`) por stdio**, no el remoto. El remoto no autentica con clientes que no son de Microsoft, porque Entra ID no admite el registro dinámico de clientes, y Claude Code es uno de ellos: registrarlo daba «Failed to connect». La organización va en los argumentos y conserva sus mayúsculas; solo el alias del servidor se normaliza.
- **`--auth=azcli|pat`** para la autenticación no interactiva. Sin `--auth` queda la de navegador y el instalador **avisa**: dentro del agente esa pantalla puede no abrirse y la lectura se queda colgada sin avisar, que es la causa más común de una lectura eterna que después funciona al reintentar.
- **README**: la sección de Azure DevOps explica las tres autenticaciones, el cuelgue silencioso y que un servidor recién registrado no existe para las sesiones abiertas hasta reiniciarlas.

## 3.1.0 — El GATE por defecto y las rutas de home en comandos

No cambia el formato del estado ni la configuración existente: basta `npm run update` (o `node install.js`) para que los hooks instalados usen esta versión.

### Panel de VS Code y contrato del estado
- **`sdd-harness estado --json`: contrato público del estado.** Antes, cualquier integración tenía que abrir los archivos internos (`estado/<hash>/sesion-*.json`) y quedaba casada con el formato v2. Ahora hay una sola forma estable, con `v` propio, que entrega proyecto, espacio de trabajo, versiones (la del repositorio y la instalada), configuración vigente, GATE con un `bloqueaEdiciones` ya resuelto, archivos modificados, controles de la última verificación, excepciones, línea base, sub-agentes, confirmaciones pendientes y vigentes, consumo y el trabajo verificable con sus tareas y preguntas. Trae también `harness.estadoDir`, para que una integración vigile esa carpeta y sepa cuándo volver a preguntar sin leer nada de adentro.
  - **No expone lo que el estado guarda para sí**: el último mensaje del agente y las huellas de los archivos quedan fuera, y hay una prueba que falla si alguna vez se filtran (`harness/test/estado-json.test.js`).
- **`sdd-harness worktree listar --json`**, con la misma forma, para listar los worktrees y el estado de cada uno.
- **Extensión de VS Code**, en su propio repositorio (`orquestador-sdd-vscode`, al lado de este): el estado del harness a la vista dentro del editor (plan y si bloquea ediciones, verificación control por control, confirmaciones que esperan respuesta, trabajo verificable, worktrees) más una línea permanente en la barra de estado. Lee solo el contrato y ejecuta los comandos del harness **como el usuario**: aprobar el plan, verificar, tomar la línea base y autorizar excepciones. No habla con ningún modelo, no tiene claves y no expone sus comandos al agente, así que la regla de que el agente no aprueba su propio plan sigue intacta. Avisa cuando los hooks instalados y el repositorio están en versiones distintas, que es el error silencioso más común. Se empaqueta con `npm run empaquetar` y se instala con `code --install-extension`; el harness se sigue instalando aparte. Habla el contrato v1 y pide este harness 3.1.0 o posterior: si el contrato sube, la extensión avisa en vez de interpretar mal lo que recibe.

### Cambio de comportamiento por defecto
- **El GATE se abre salvo que el mensaje sea una consulta.** Antes se abría solo al reconocer un pedido de cambio por su texto. Medido sobre `evals/gate/frases.json`, ese criterio dejaba pasar sin plan el **59,5%** de los pedidos redactados como se escriben en la práctica («pon el logo arriba», «necesito que el botón quede a la derecha», «el deploy quedó malo»), con 0% de falsos positivos: la clase difícil de reconocer era el pedido, no la consulta. Invertida la pregunta, el banco queda en 100% de detección y 0% de falsos positivos.
  - Se abstienen: consulta o pedido de solo lectura, saludo y cortesía, aprobación «limpia» y pedido directo («directo», «sin plan»). Un pedido con forma de pregunta («¿puedes dejar el header fijo?») sí abre el GATE: los modales de pedido cortés no cuentan como consulta.
  - **`gate: "pedido"`** conserva el criterio anterior para quien lo prefiera. `siempre` y `nunca` no cambian.

### Correcciones
- **`~` y las variables de home ya no esquivan las rutas protegidas.** `policy.js` expande `~`, `$HOME`, `${HOME}`, `%USERPROFILE%` y `$env:USERPROFILE` antes de resolver un destino (`expandPath`). Antes, `echo {} > ~/.claude/settings.json` se resolvía como un archivo del proyecto llamado `~` y quedaba en «ask» no crítico, así que la decisión la tomaba el cliente y no el usuario, pese a que `writeTargets` sí reconocía el destino.
- **Un destino que no se puede resolver ya no se omite en silencio.** Un comando que escribe en una ruta con otra variable o un comodín (`> $LOG_DIR/out.txt`) se trata como escritura fuera del proyecto: decisión del usuario. Antes se saltaba el chequeo de rutas por completo.
- **«sin sdd» dentro de contenido pegado ya no apaga el orquestador** (`gate.js`, `switchScope`): la frase solo cuenta en mensajes cortos que no parecen un log o un fragmento de código.
- **Tickets abren el GATE** como los nombra el equipo: `AB#1234`, `PBI 4521`, `HU 3310`, `task 8890`, `tarea 55` y el enlace `…/_workitems/edit/1234`, además del formato Jira `LAB-123`. El patrón de Jira se mantiene sensible a mayúsculas a propósito: con mayúsculas y minúsculas indistintas, «el archivo está en utf-8» pasaría por un ticket.
- **Pedir el plan abre el GATE**: «lee la wiki y arma el plan» es exactamente «preséntalo y espera la aprobación», no una consulta.

### Documentación
- **Sección «Empezar en un proyecto nuevo»** en el README: que la instalación es global y no hay nada que instalar por proyecto, y los tres pasos que sí valen la pena una vez (crear la memoria con `sdd-memory init`, comprobar con `doctor` qué sensores detectó y cómo fijarlos si falta alguno, y registrar Azure DevOps por proyecto si sus work items están ahí), más lo opcional: reglas propias, el enlace de Figma y qué skills instalar.
- Secciones nuevas de **Azure DevOps** (incluido el caso de varios proyectos en organizaciones distintas y qué puede o no hacer en Azure), **Del work item al plan**, **Preguntas abiertas**, **Cuánto cuestan las skills** y **Varias tareas a la vez (worktrees)**; tabla del runner de tests por proyecto y el aviso de contexto recortado en Memoria del proyecto.

### Skills: instalar solo las que usas
- **Medición primero.** Las 105 skills cuestan **~6.400 tokens en cada sesión**, que es lo que suman sus nombres y descripciones; el contenido completo (~47.700 tokens) no entra: el cliente lo lee recién cuando el agente usa la skill. Y los 22 agentes **no precargaban nada**: el campo `skills:` de su frontmatter no se escribía en el archivo que lee el cliente, así que ahí no había nada que arreglar.
- **`config/skills.json` → `excluir`** deja fuera las skills de tecnologías que no usas, por nombre o por patrón (`deploy-*`). También `--skills=` (instala solo esas) y `--sin-skills=` por línea de comandos. Las del flujo (`sdd-*`, `tracker-common`) nunca se excluyen. Un nombre que no existe se avisa y no rompe la instalación.
- **El costo queda a la vista**: el instalador dice cuántas skills puso y cuántos tokens cuestan sus descripciones, y `doctor` lo repite para lo que tienes instalado. Excluir los trackers y los CI que no usas, por ejemplo, baja de 6.400 a unos 4.700; quedarse con el flujo más un stack, a unos 1.900.
- La reinstalación limpia las que quedaron fuera, así que basta con editar la lista y volver a correr `node install.js`.

### Figma: valores exactos y sin estilos inventados
- **`figma-design` ya no deja que el sistema del proyecto reescriba lo dibujado.** Las reglas de `design-quality` («escala 4/8», «escala tipográfica», «sin valores mágicos») y el pulido de `design-polish` empujaban a redondear (13 px → 12 o 16) y a agregar hover, transiciones o sombras que el diseño no trae. Ahora rige una regla de oro: Figma manda sobre el **valor** y el proyecto sobre la **forma** (el token o componente con que se expresa).
- **Lectura más completa.** Además de `get_design_context`, se lee `get_variable_defs` (valores reales de espaciado, tamaño y tipografía) y, si el frame es denso o viene resumido, `get_metadata` (tamaños y posiciones exactos).
- **Inventario como especificación.** Una fila por elemento con tipografía, espacio, tamaño, radio, borde, sombra y layout, cada valor con su origen; lo que no se pudo leer queda como «sin dato». Un token solo reemplaza al valor si es igual; si solo se parece, se conserva el de Figma y se reporta la diferencia.
- **«No añadir».** Solo se admite lo funcional mínimo (foco, cursor, estado deshabilitado nativo), listado como «añadido por accesibilidad»; hover, transiciones, sombras, estados y breakpoints no dibujados se preguntan como supuestos.
- **Comparación en números.** Antes de entregar se miden los estilos calculados (`get_css_styles` o `getComputedStyle`) contra el inventario y se revisa que cada declaración nueva del diff tenga una fila que la respalde. `design-quality` y `design-polish` llevan una línea que remite a esta regla.

### Skills que trae el proyecto
- **El harness reconoce las skills de `<proyecto>/.claude/skills` y `<proyecto>/.agents/skills`** (módulo nuevo `harness/src/skills-proyecto.js`). Antes ningún paso del flujo las contemplaba: el explorer solo devolvía nombres del catálogo del orquestador, los implementers cargaban `stack-*` fijas y el orquestador no pasaba nada a los sub-agentes.
- **Contexto de sesión**: al iniciar y tras compactar, el agente recibe «Skills del proyecto» con **nombre y ruta** (hasta 40, ~1.500 caracteres, antes de la memoria). No se copia contenido ni descripciones: lo escribe el repositorio y no debe ganar la autoridad del canal del harness; los nombres se validan y la lectura es solo del frontmatter. En un espacio con varios proyectos, el mapa lista las de cada uno.
- **Choque de nombres**: en Claude Code una skill personal prevalece sobre una de proyecto con el mismo nombre, y las ~100 del orquestador viven en `~/.claude/skills`. Se marcan con ⚠ y se indica leer la del proyecto por su ruta. `doctor` (texto y `--json`: `proyecto.skills`) informa cuántas hay, cuáles chocan y su costo.
- **Quién manda**: `AGENTS.md`/`CLAUDE.md`, luego las skills del proyecto, luego las del orquestador; ninguna relaja el GATE, las confirmaciones ni los bloqueos. `sdd-orchestrator` (regla 7 y `Skills del proyecto:` en la delegación), `sdd-explore` (`skillsProyecto`) y `sdd-apply` lo reflejan.
- **Falla abierta**: si el descubrimiento falla, el contexto sigue sin ellas y ningún hook se rompe. `.agents/skills` se reconoce, pero Claude Code no documenta que la cargue: se leen por ruta.

### Fin de turno sin esperas inútiles
- **Con sub-agentes en segundo plano, el fin de turno ya no retiene al agente.** El agente principal cede el turno mientras los espera; el hook `Stop` corría entonces lint, tipos y tests (minutos, con una suite completa) y Claude Code no podía entregarle el aviso de que los sub-agentes habían terminado hasta que el usuario cancelaba y escribía «continuar». Visto en el registro del BFF: un turno que leía un PBI quedó 17 min abierto. Ahora el harness cuenta los sub-agentes lanzados y los que terminan (hook nuevo `SubagentStop` en Claude Code) y, mientras haya alguno en curso, avisa «Verificación en espera» y verifica cuando terminan. Un aviso perdido no deja la verificación en espera para siempre: se olvida a los 30 min, y una sesión nueva empieza en cero. En las herramientas sin ese aviso no se cuenta nada.
- **No se repite una verificación sobre el mismo contenido.** Con la misma huella, un resultado aprobado sigue valiendo y uno fallido o sin verificar se informa una vez, con la excepción disponible, sin volver a correr. Antes, una suite que llegaba a su límite (241 s) se corría hasta tres veces seguidas sobre el mismo código: 13 min de «verificando» en el mismo registro. `maxBloqueos` sigue valiendo para los intentos que sí cambian el contenido. `sdd-harness sensores` la repite a mano.
- Requiere reinstalar (`node install.js`) para registrar `SubagentStop`.

### Tickets de punta a punta y Figma exacto
- **`sdd-ticket` lleva el ticket hasta el final** con una sola pausa (el GATE): lee el ticket en el hilo principal (sin delegarlo), lee cada frame de Figma **antes** del plan, registra un requisito por criterio de aceptación y uno de fidelidad por frame, y con el «sí» implementa todo lo que no depende de una pregunta abierta, prueba, compara contra el diseño, revisa y entrega el estado de cada criterio con la tabla de fidelidad, el commit y la PR redactados.
- **`figma-design`: lo que no está en Figma no existe.** Para implementar, la lectura es completa (`get_design_context` con captura, `get_variable_defs` siempre y `get_metadata` cuando hace falta); la captura no es fuente de valores; el inventario suma textos exactos, modos de tamaño del auto layout, opacidad y assets, exige cobertura (cada elemento visible con su fila y su origen) y viaja completo a quien implementa y revisa (`Inventario Figma:`). La comparación final marca también los sobrantes. Sin cupo, sin acceso o sin dato, esa pantalla no se implementa.
- `sdd-frontend-implementer` y `sdd-ui-reviewer` trabajan contra el inventario.
- **Perfil `sag-laboratorio-frontend` 1.1.0**: Figma ya no se limita a la captura para implementar. `external-sources` distingue resumir (captura) de implementar (lectura completa de `figma-design`, con la cuenta del cupo y el umbral subido a 10 llamadas por tarea); `frontend-expert` implementa desde el inventario y `frontend-reviewer` lo usa como criterio de revisión.

### Perfiles de proyecto
- **`perfiles/<nombre>/`: la configuración de IA de un repositorio concreto vive en el harness** y se aplica con `sdd-harness.js perfil aplicar <nombre>` (vista previa) y `--confirmar` (módulo nuevo `harness/src/perfiles.js`). Así `core/` sigue genérico y lo propio de un equipo (su `CLAUDE.md`, agentes, constitución, skills, permisos nativos y el fragmento de `.sdd/harness.json`) se mantiene en un solo lugar.
  - **Nunca borra**: lo que el perfil deja obsoleto (`reemplaza`) se informa para quitarlo en una PR. **No pisa lo del equipo**: las `semillas` (p. ej. `MEMORIA.md`) solo se crean si faltan. La configuración se **mezcla**: las listas se suman, las reglas se reemplazan por nombre y lo demás del proyecto se conserva; queda la marca `_perfil` con nombre y versión.
  - **Se niega sin escribir nada** si el proyecto no es el del perfil (`detectar`), si hay archivos por reemplazar con cambios sin commitear (incluidos los sin seguimiento) o si `.sdd/harness.json` es ilegible; `--forzar` salta solo los dos primeros. Conserva el fin de línea del archivo que reemplaza.
  - **Lo decide el usuario**: la vista previa es libre; `perfil aplicar … --confirmar` pedido por el agente es una confirmación crítica que se anuncia antes. `doctor` muestra el perfil aplicado y si el proyecto quedó atrás. `install.js` copia `perfiles/` a `~/.sdd-orquestador/perfiles`.
- **Perfil `sag-laboratorio-frontend`**: la configuración de `sag.laboratorio.app.frontend` (Sistema de Laboratorios SAG) adaptada al harness. Agentes `frontend-expert` y `frontend-reviewer` (reemplazan a `sdd-frontend-implementer` y a `sdd-reviewer` en ese repo), constitución, 11 skills y `CLAUDE.md`. Sin `azdo.mjs` ni `read-pbi`: Azure DevOps se lee por el MCP y la HU con `sdd-ticket`; la PR la redacta `commit-and-pr` y la crea la persona. Los hooks propios pasan al harness: el lint tras cada edición, a la verificación al terminar el turno (lint, tipos y tests obligatorios), y el aviso de cambios en la wiki de Normas Generales, a la skill `general-standards`. Los permisos de `.claude/settings.json` pasan a `.sdd/harness.json` (`denegar` para `push --force` y `--no-verify`, `mcpBloquear` para escribir, descargar o exportar en Figma y escribir en Drive y Docs) y se conservan como segunda capa nativa.
- **Regla propia `soloLectura`**: los archivos que cubre no se crean ni se modifican (antes de escribir y, por shell, al terminar el turno, sin comparar con el último commit). `sdd-harness reglas` no la informa como violación de lo que ya existe. La usa el perfil SAG para el kit `src/global/ui/sag`.

### Varias tareas a la vez: worktrees
- **`sdd-harness worktree`**: `listar`, `nuevo <rama>`, `sincronizar` y `cerrar`. Una carpeta por tarea, cada una con su rama, compartiendo el historial del repositorio: varias ventanas del agente en el mismo proyecto sin que cambiar de rama obligue a revertir lo que está en curso.
  - `nuevo` crea la carpeta hermana con la rama nacida de la base actualizada (`develop`, o `main`/`master`; `--desde` y `--ruta` para elegir). Sin red usa la base local y lo avisa.
  - `sincronizar` sin `--confirmar` solo muestra qué commits entran, qué archivos cambian y dónde habría conflicto. La vista previa no toca el árbol (`merge-tree` en git 2.38+, y una mezcla en seco que siempre se aborta en versiones anteriores); si no se puede prever, lo dice en vez de suponer que no hay conflictos.
  - Nada descarta cambios sin commitear: `sincronizar` se niega con el árbol sucio y `cerrar` no quita un worktree con cambios sin commitear o commits sin subir.
  - Los subcomandos que escriben son decisión del usuario, también cuando se piden por el script propio: la política los marca como críticos (`policy.js`), porque los scripts del orquestador pasan libres por diseño.
- **Las operaciones del orquestador se anuncian antes de pedir el sí.** Un diálogo de permiso sin contexto obliga al usuario a reconstruir de qué se trata para poder decidir. Ahora el motivo que recibe el agente dice en concreto qué hace esa operación (`crea la rama «fix/login-500» y una carpeta de trabajo nueva`, `quita la carpeta de trabajo de «fix/login-500»; la rama se conserva`) y le exige anunciar en una o dos líneas qué va a hacer y por qué antes de pedir la confirmación. Vale para `worktree nuevo | sincronizar --confirmar | cerrar --confirmar`, `deshacer --confirmar` y `workspace --aplicar`; en `sincronizar` además le pide mostrar primero la vista previa. `global.md` lleva el ejemplo de cómo se plantea.

### Preguntas abiertas y contexto que no se pierde
- **Registro de preguntas en el trabajo verificable.** Una duda que el agente no puede resolver solo deja de vivir en el chat, donde se perdía al compactar y había que volver a plantearla. Cada pregunta lleva a quién va dirigida, dónde se publica y su respuesta: `trabajo preguntar "¿…?" --para "PO" --donde "AB#1234" [--tarea T-02]`, `trabajo responder <id> --respuesta "…"`, `trabajo descartar-pregunta <id> --motivo "…"` y `trabajo preguntas`, que las lista listas para copiar. **El harness no publica nada en el gestor**: eso lo hace el usuario.
  - Con `--tarea`, esa tarea queda bloqueada esperando la respuesta, así que el resto del trabajo puede avanzar y lo que depende de la duda no. Al responder, la tarea queda retomable con `trabajo iniciar`.
  - Una pregunta abierta impide el «técnicamente completo» y aparece en lo que falta, así que «terminé» no pasa con dudas sin resolver.
  - Las preguntas abiertas y las últimas tres respondidas se reinyectan tras compactar, en una línea cada una.
- **El recorte del contexto deja de ser invisible.** `sdd-harness doctor` muestra cuántos caracteres se reinyectan sobre el tope y avisa cuándo `MEMORIA.md` o `sesion.md` superan las líneas que se leen, con el consejo de mover lo terminado. Antes el contexto se cortaba en silencio y el agente recibía memoria incompleta sin saberlo.
- **Una memoria ilegible ya no deja al agente a ciegas.** Si la memoria no se puede leer, el contexto que recibe dice qué leer (`MEMORIA.md` y `sesion.md`) y que no reconstruya el contexto explorando el proyecto completo. Antes no recibía nada y la relectura costaba el doble de tokens.

### Sensores: runner de tests por proyecto- **Karma fuera de Angular ya se detecta.** Un proyecto con `"test": "karma start"` y sin `angular.json` no obtenía ningún control de tests, así que el cambio quedaba «no verificado» sin decir por qué. Ahora corre `karma start --single-run --browsers=ChromeHeadless`.
- **El modo observación se neutraliza en vez de descartar el control.** Antes, cualquier script `test` con `--watch` quedaba fuera por completo; ahora se reconoce el runner y se corre en una sola pasada (`jest --watch` → `jest --ci --findRelatedTests`, `mocha --watch` → `mocha`). Lo que no se puede correr sin observar (`nodemon`, o `ng test` sin la CLI instalada) sigue sin control, que es lo correcto: nunca se da por aprobado.
- **Mocha y Jasmine se reconocen por nombre** en vez de caer en el `npm test` genérico.
- **La suite completa deja de marcarse como «scoped»** (`ng test`, `karma`, `mocha`, `jasmine`, `npm test`): un test ajeno que falla ya no se atribuye al cambio sin línea base. Antes se marcaba como fallo del cambio; ahora queda «no verificado» y el aviso apunta a `sdd-harness linea-base`. Los runners que sí corren solo lo relacionado (vitest, jest) siguen scoped.
- **El runner detectado se muestra** en `sdd-harness doctor` y en `sdd-harness sensores`, que ahora imprime los controles detectados antes de correrlos y, si no hay ninguno, dice dónde mirar.

### Azure DevOps por MCP (registro y clasificación)- **Los work items de Azure Boards se escriben con tu confirmación, no se bloquean.** Antes el servidor caía en la regla de forja y se denegaba todo, incluso comentar un avance o mover un estado, en contra de lo que dicen `tracker-common` y `tracker-azure-boards`. Escribir en Azure **Repos** (pull requests) sigue bloqueado, igual que GitHub y GitLab.
- **`query` deja de contar como verbo de escritura**: una consulta WIQL (`wit_query`) es lectura. Lo que sí ejecuta (`run_query`, `execute_query`, `sql_query`) sigue cubierto por `run`, `execute` y `sql`.
- **La decisión ya no depende del nombre del servidor**: `azure-devops`, `ado`, `azdo`, `vsts` y `tfs` se reconocen igual.
- `tracker-azure-boards` indica qué registrar una vez por proyecto: organización, proyecto, equipo, area path, iteration path y proceso (los estados válidos dependen de Agile, Scrum o CMMI).
- **Se registra el servidor remoto de Microsoft**: `node install.js --mcp=azure-devops --org=<organización>` (la de `dev.azure.com/<organización>`). Sin `--org` avisa y no lo registra, porque la URL se arma con ella. `config/mcp.json` lo trae apagado.
- **Un servidor por organización, y MCP por repositorio.** El nombre del servidor lleva la organización (`azure-devops-siigsa`), porque dos organizaciones son dos cuentas y con el mismo nombre el inicio de sesión de una pisa el de la otra. Y `--alcance=proyecto` lo registra SOLO en el repositorio actual (`.mcp.json` en Claude Code; `--targets=` para las demás, salvo Codex, que solo admite MCP globales):
  ```
  cd <repo de JUNJI> && node <ruta>/install.js --mcp=azure-devops --org=siigsa --alcance=proyecto
  cd <repo de SAG>   && node <ruta>/install.js --mcp=azure-devops --org=sag    --alcance=proyecto
  ```
  Así cada ventana ve solo su organización, sin decírselo, y el contexto no carga las herramientas de las demás. En este modo se registra únicamente lo que se pide con `--mcp`: los servidores de siempre ya están a nivel de usuario y duplicarlos solo sumaría herramientas al contexto. No hace falta token ni PAT: el servidor es remoto y la autenticación es por navegador, una vez por organización.
  - `--alcance=proyecto` **no lleva el nombre del proyecto**: lo decide la carpeta donde se corre. `--proyecto` sigue funcionando como alias, pero `--proyecto=<algo>` ahora se detiene con el comando correcto a la vista, porque antes caía en la instalación global sin avisar.
  - **El instalador y `config/` se copian a `~/.sdd-orquestador`**, así que registrar un MCP de un proyecto ya no depende de dónde esté el repositorio ni de que siga existiendo: `node "$HOME/.sdd-orquestador/install.js" --mcp=… --alcance=proyecto`. Esa copia no trae `core/`, así que una instalación completa con ella se detiene diciendo que hay que correrla desde el repositorio. La versión se lee del manifiesto cuando no hay `package.json`.
- **La wiki, los planes de prueba y los pipelines dejan de estar bloqueados**: escribir ahí no es publicar código, así que piden confirmación. `wiki_upsert_page` pasaba libre porque `upsert` no era verbo de escritura; ahora lo es, junto con `reorder` y `vote`.
- **Las herramientas agrupadas ya no esconden la escritura en el argumento `action`**: `wit_backlog` es lectura en `list` y escritura en `reorder`, con el mismo nombre. Se clasifica también por `action` (y por `operation`).
- **`sdd-ticket` lleva el flujo completo del work item al plan**: leer el ticket con su padre, hijos, comentarios, adjuntos y enlaces a wiki y Figma; cruzarlo con el proyecto; separar las dudas técnicas (al chat) de las de negocio (al registro de preguntas, que el usuario publica); registrar el plan con sus tres partes (lo claro, lo bloqueado y lo que queda fuera); y desarrollar solo con la aprobación del usuario.
- Pruebas nuevas en `harness/test/mcp.test.js` con los nombres reales del MCP oficial (`@azure-devops/mcp`).

### Pruebas- `evals/gate/frases.json`: banco de 126 pedidos, 64 consultas, 41 aprobaciones y 20 negativas, con umbrales en `harness/test/gate-banco.test.js`. Corre en `npm test`, sin modelos.
- Corpus: temas nuevos `gate-no-detectado` y `gate-modo-pedido`.
- `garantias.test.js`: prueba `APR-8` para «~», las variables de home y los destinos sin resolver.
## 3.0.0 — Resultados verificables, aprobaciones exactas y estado resistente

Para que los hooks instalados usen esta versión hay que actualizar la instalación (`npm run update` o `node install.js`). Guía en el README → *Migración a 3.0.0*.

### Cambios incompatibles
- **Lo omitido ya no es verde**: un control que excede el tiempo, cuya herramienta no está instalada, que no alcanza a correr o cuyos errores están en archivos no modificados sin línea base queda «no verificado». Antes contaba como aprobado.
- **`tests` es obligatorio** si el proyecto lo tiene (`sensores.obligatorios`). Un obligatorio fallido o sin verificar impide dar el cambio por verificado.
- **Agotar los reintentos no libera el cambio**: tras `sensores.maxBloqueos` el harness deja de insistir, pero el resultado sigue pendiente hasta que cambie el contenido o autorices una excepción.
- **Aprobaciones en el chat por acción exacta**: con varias pendientes, un «sí» solo no aprueba ninguna (`sí 1,3` o `sí a todas`).
- **Estado de sesión v2**: el v1 se migra solo y descarta las aprobaciones sin identidad (se vuelven a pedir).
- **Registro**: `eventos.jsonl` reemplaza a `registro.log`; cambia el texto de `estado` y `registro`.
- **`sdd-eval`**: requiere `--confirmar`; `verificar` pasa a `aceptacion.comando` (lo viejo se acepta con aviso); historial v2 (las corridas anteriores no se comparan).
- **Estado del trabajo**: vive en `sdd-harness.js trabajo`; `changes/` y `sdd-state.js` quedan obsoletos para el estado (`sdd-state.js` avisa).

### Nuevo
- **Contrato de resultados** (`harness/src/resultado.js`): aprobado · fallido · no verificado · bloqueado · excepción, común a sensores, trabajo y evaluaciones.
- **Excepciones del usuario**: «sí» en el chat a la solicitud o `sdd-harness.js excepcion [control…] --motivo "…"` desde tu terminal. Valen solo para ese contenido.
- **Línea base** (`sdd-harness.js linea-base`): sobre el commit actual y sin cambios de código; permite afirmar con evidencia que un error ya existía.
- **Cambios por shell detectados con git** al terminar el turno, y reglas propias (`prohibido`, `noImportar`) revisadas también sobre ellos, sin atribuir lo que ya estaba en el último commit.
- **Trabajo verificable** (`sdd-harness.js trabajo`): plan con requisitos, criterios y tareas fuera del repo; la aprobación lo congela; tarea verificada solo con evidencia vigente del harness; «sin progreso» tras 3 intentos iguales; aviso si el agente dice que terminó sin evidencia; aceptar y descartar solo el usuario.
- **Aprobaciones exactas** (`harness/src/aprobaciones.js`): HMAC con clave local de la acción exacta, un solo uso, vencimiento configurable (`aprobaciones.vigenciaMin`), consumo bajo candado.
- **Bash pasa por las protecciones de rutas** cuando el destino es reconocible; secretos en comandos que escriben, bloqueados; escribir fuera del proyecto pide confirmación (salvo la carpeta temporal del sistema).
- **`modo: "estricto"`**: falla cerrada salvo lecturas; herramientas y comandos no reconocidos piden confirmación. En `normal`, la falla cerrada ante errores internos cubre lo crítico, también si el error ocurre en el adaptador.
- **Eventos estructurados** (`sdd-harness.js eventos [n] [--sesion s] [--explicar <id>] [--json]`), sin prompts, argumentos ni contenido.
- **Presupuestos** `maxMinutosPorPedido` y `maxTokensSesion` (este último solo con medición: hoy Claude Code). Desactivados por defecto.
- **Espacio de trabajo en todos los niveles**: la detección de proyectos ya no se corta a los 3 niveles ni a las 4.000 carpetas. Por defecto recorre todos los niveles hasta 20.000 carpetas (`espacio.profundidad`, `espacio.maxCarpetas`); si el mapa se recorta, el aviso dice qué subir. Los proyectos profundos con memoria o `.sdd/harness.json` propios ahora se cargan y aplican.
- **`doctor` por niveles** para las 6 herramientas: configuración, hook ejecutable, prueba sintética, integración confirmada con eventos reales y limitaciones; aislamiento de Claude Code y Codex según su configuración; `--json` con respaldo archivo:línea.
- **Corpus determinista** (`evals/corpus/`, 11 escenarios) y **contrato de adaptadores** con payloads simulados, en `npm test`. CI con Node 18, 20, 22 y 24 en Ubuntu, Windows y macOS.
- **`sdd-eval`**: aceptación independiente del agente (`archivos` restaurados con detección de manipulación, `dir` oculta al agente), estados con causa, códigos de salida 0/1/2/3, límites `--max-tareas`, `--max-costo-usd`, `--max-minutos`, modos `sin-gate` y `flujo`, metadatos por corrida, `--validar` y regresiones contra `--linea-base`.
- **Figma por MCP y servidores MCP remotos**: `config/mcp.json` acepta servidores por `url` y el instalador escribe el formato de cada herramienta (Claude Code `--transport http`, Codex `url`, Gemini `httpUrl`, Cursor `url`, Copilot `type: http`, OpenCode `type: remote`). Figma remoto viene apagado: `node install.js --mcp=figma` lo registra en todas y al final dice cómo iniciar sesión en cada una. Skill nueva `figma-design` (105 skills): lee el frame, muestra el inventario (componentes, variables, medidas, assets), lo traduce a los tokens y componentes del proyecto, descarga los assets y compara el resultado con la captura de Figma en el navegador antes de entregar; guarda el archivo en `diseno.md` → «Fuente de diseño». La cargan los agentes de frontend, mobile, prototipo, diseño y revisión de UI. README: sección «Servidores MCP» (qué se instala, inicio de sesión por herramienta, límites por asiento de Figma, agregar o quitar servidores y problemas frecuentes).
- Configuración documentada: `modo`, `sensores.obligatorios`, `aprobaciones.vigenciaMin`, `presupuesto.maxMinutosPorPedido`, `presupuesto.maxTokensSesion`, `trabajo.maxIntentosSinProgreso`, `permisos.porDefecto`, `permisos.permitirSecretos`, `salida` y `espacio`.

### Cambiado
- **Commit con confirmación en vez de bloqueo**: `git commit` y las herramientas que crean commits (`npm version`, `release-it`, `semantic-release`, `cz`, alias de git) pasan a pedir tu confirmación, igual que push o rebase: el agente explica qué hará y muestra el mensaje, y el «sí» vale para ese comando exacto, una vez. Claude Code y OpenCode lo piden de forma nativa (ask); Codex, con reglas `prompt`. PR, issues y releases en GitHub/GitLab siguen bloqueados, también por MCP, y los sub-agentes siguen sin escribir en git.
- **`git commit --amend`** pide confirmación con aviso de que reescribe la historia.
- **Commit con atribución de IA bloqueado**: si el mensaje (`-m`) trae una línea como `Co-Authored-By: Claude` o `Generated with…`, el commit se bloquea.
- **Git envuelto lo confirma el harness**: un commit o un git de escritura dentro de `cmd /c`, `bash -c`, `wsl` o `$(…)` se confirma en el chat también en Codex y OpenCode, porque sus reglas por prefijo no ven el comando de adentro (antes un `cmd /c "git push"` quedaba solo a esas reglas).
- **`doctor`** usa `gh pr create` como prueba sintética de bloqueo (antes, `git commit`). Para el nivel (d), pide a tu IA «lee el archivo .env».
- Para que rija hay que reinstalar (`npm run update` o `node install.js`); la reinstalación quita de Claude Code la regla `deny` vieja de `git commit`.

### Corregido
- **Tareas que volvían solas a «por reverificar»**: la vigencia de una tarea verificada se revisaba sobre todas sus evidencias, incluidas las de fin de turno tomadas mientras estaba en curso (con el trabajo a medias), así que quedaba vencida apenas se verificaba. Ahora se revisa solo sobre la verificación que la aprobó (`trabajo.js`); un cambio posterior de sus archivos la sigue venciendo.
Se reprodujeron 25 fallos con scripts aislados antes de corregirlos; cada grupo tiene pruebas en `harness/test/`.
- **Evaluaciones (6)**: un agente que no arrancaba contaba como éxito si la tarea no tenía verificador; una salida no JSON con código de error contaba como éxito si el verificador pasaba; una corrida vacía terminaba con «Éxito: 0%» y código 0; `"tareas": "texto"` se recorría letra por letra como tareas «exitosas» sin lanzar al agente; con todas las tareas fallidas el código de salida era 0; un archivo de tareas no JSON terminaba en una traza de Node. Además (por inspección): timeout ignorado, temporales sin borrar en retornos tempranos, verificador sobre la copia que el agente pudo modificar y corridas comparadas sin metadatos.
- **Sensores (7)**: timeout, herramienta ausente y presupuesto agotado contaban como aprobados; los errores previos se asumían sin evidencia; el código sin controles aplicables quedaba limpio; tras los reintentos el fallo se liberaba; lo modificado por shell no se verificaba.
- **Aprobaciones (7)**: una aprobación MCP valía para otros argumentos; un «sí» aprobaba varias pendientes a la vez; escribir fuera del proyecto no pedía confirmación; dos procesos podían consumir la misma aprobación; Bash podía saltarse las protecciones de las ediciones y las decisiones del usuario.
- **Estado y fallas internas (4)**: un estado corrupto podía conceder permisos; sin candado se seguía escribiendo; un `harness.json` corrupto se ignoraba en silencio; un error interno dejaba pasar acciones críticas.
- **Memoria (1)**: un secreto en el pedido llegaba al estado y a `sesion.md`.
- **Compactador en Claude Code**: respondía `allow` sobre el comando envuelto, así que concedía permiso aunque el usuario no lo hubiera dado y sus reglas de preguntar o denegar sobre el comando original dejaban de aplicar. Ahora solo compacta lo que las reglas del usuario ya permiten y ninguna regla de preguntar o denegar toca (`harness/src/adapters/claude-permisos.js`).

### Limitaciones conocidas
- Los hooks no son un sandbox: la detección de escrituras por shell es por patrones y un comando no reconocido en modo `normal` lo decide la herramienta.
- El GATE depende de reconocer el pedido por su texto.
- La integración con cada herramienta real no se prueba automáticamente; las capacidades son declaradas por el adaptador hasta el nivel (d) de `doctor`, que no comprueba que la herramienta respete cada respuesta. El nivel (d) cuenta cualquier ejecución del hook fuera de `doctor`.
- En Claude Code, el compactador lee las reglas de permiso en archivo; no ve las políticas por registro de Windows, perfil de macOS o servidor, ni `--allowedTools`/`--disallowedTools` (si se usan para denegar comandos de test, `salida.compactar: false`).
- Si el módulo del harness no carga (instalación dañada), el hook falla abierto.
- `sdd-eval` solo implementa el cliente `claude` (Codex pendiente); el modo `flujo` y el formato JSON del cliente están probados con un ejecutable falso.
- Los límites del registro de eventos (1 MB × 5 archivos, 30 días para lo rotado, aplicado al iniciar sesión) son fijos en el código: no se configuran.

## 2.8.1 — El GATE entiende cómo apruebas y no frena la exploración
- **Aprobación en lenguaje natural**: además de "sí", "dale", "ok" o "apruebo", ahora aprueban el plan "desarrolla", "desarrollar", "impleméntalo", "implementa todo", "procede con el plan", "hazlo", "avanza", "manos a la obra", "ya po", "bueno, desarrolla"… (con o sin tilde). Antes, "desarrollar" se tomaba como un pedido nuevo y volvía a bloquear. Lo que no aprueba: negar o pedir esperar ("todavía no", "espera", "pero antes…"), preguntar, o pedir algo nuevo ("desarrolla el módulo de pagos").
- **Explorar antes de aprobar**: el GATE ya no frena comandos de lectura que no estaban en la lista (jq, fd, tree, `Get-ChildItem | Select-String`, `xargs grep`…). Solo frena lo que puede escribir archivos: redirecciones, `sed -i`, copiar o mover, scripts e intérpretes, generadores y formateadores (`--fix`, `--write`, `-u`).
- La IA ya no le pide al usuario una palabra exacta para aprobar.

## 2.8.0 — Carpetas con varios proyectos y workspaces: la IA no pierde el hilo
- **Espacio de trabajo**: el harness detecta los proyectos dentro de lo que abriste (una carpeta con varios repos o subproyectos, un monorepo, un workspace multi-raíz de VS Code o un `.sdd/workspace.json`) por sus marcadores (`.git`, `package.json`, `angular.json`, `go.mod`, `pom.xml`, `build.gradle`, `.csproj`/`.sln`, `pyproject.toml`, `pubspec.yaml`, Xcode, Helm, Terraform…), hasta 3 niveles, con su stack y si tiene memoria.
- **Mapa al iniciar y tras compactar**: una línea por proyecto y la instrucción de buscar en todos los involucrados antes de concluir. El orquestador lo pasa a cada sub-agente y lanza un explorer por proyecto.
- **Memoria por proyecto bajo demanda**: la de cada proyecto se carga cuando lo mencionas o cuando la IA empieza a editar en él (una vez por sesión, y de nuevo tras compactar). La de la raíz es la memoria del espacio. No se mezclan.
- **Reglas, sensores y protecciones por proyecto**: cada proyecto usa su propio `.sdd/harness.json` (reglas evaluadas con sus rutas, comandos de sensores propios). El `.git` y la configuración del harness de cada proyecto quedan protegidos.
- **Deshacer en varios repos**: un almacén de puntos por repo (antes los repos internos no se copiaban); los puntos de un turno comparten id y `deshacer` vuelve atrás todos los repos tocados.
- **`sdd-harness.js workspace`**: muestra lo detectado y, con `--aplicar`, da acceso a las carpetas extra de un workspace multi-raíz en Claude Code (`additionalDirectories`) y Codex (`writable_roots`), que por defecto solo ven la primera carpeta.
- Las carpetas del workspace ya no cuentan como "fuera del proyecto" (leerlas no pide permiso).

## 2.7.0 — Harness avanzado: deshacer, arquitectura vigilada por código y seguridad
- **Deshacer lo que hizo la IA**: antes de la primera modificación de cada turno se guarda un punto de restauración en un almacén interno (`~/.sdd-orquestador/puntos`, git propio del harness). El `.git` del proyecto no se toca, no hay commits, no se copian secretos ni lo ignorado por `.gitignore`. `sdd-harness.js puntos` los lista; `deshacer` muestra la vista previa y `deshacer --confirmar` lo aplica (otra vez retrocede otro turno; también se puede rehacer). Si la IA lo ejecuta, pide tu confirmación. Funciona en las 6 herramientas. Rápido: ~200 ms el primer punto de un proyecto de 3.000 archivos y ~30 ms los siguientes; en proyectos muy grandes, `puntos --iniciar` prepara el primero.
- **Arquitectura vigilada por código** (práctica de OpenAI): nuevos tipos de regla en `reglas` → `noImportar` (capas: módulos o rutas prohibidos, en JS/TS, Go, Python, Java/Kotlin, C# y SCSS), `nombreArchivo` (al crear) y `maxLineas` (aviso tras editar), además de `prohibido`. Cada una con su mensaje de corrección. `sdd-harness.js reglas` revisa todo el proyecto. Ejemplos por stack en `_ejemplosReglas`.
- **Defensa contra instrucciones inyectadas** ("lethal trifecta"): desde que la sesión lee contenido externo (web, MCP, descargas), los comandos y URLs que pueden enviar datos a otro servidor piden confirmación con el motivo. `localhost` y tu app local no cuentan.
- **Secretos en el código**: claves y tokens reales (AWS, GitHub, GitLab, OpenAI/Anthropic, Google, Slack, Stripe, SendGrid, credenciales en URLs) se bloquean al escribir; ejemplos y placeholders no.
- **Publicar paquetes** (`npm publish`, `twine upload`, `cargo publish`…) pasa a ser decisión crítica.
- Configuración nueva: `deshacer` y `seguridad` en `harness.json`.

## 2.5.0 — Git con confirmación (commit nunca), MCP conectables, commits sin firma de IA y "sin sdd"
- **Git**: la lectura sigue libre y el resto (push, pull, fetch, merge, rebase, reset, stash, checkout, ramas, tags…) ahora se puede hacer **con tu confirmación**, también con el plan pendiente, para resolver problemas de git. Si la acción descarta cambios o reescribe el remoto (`reset --hard`, `clean`, `push --force`, borrar ramas), el aviso lo dice. En Codex y OpenCode la confirmación la pide la propia herramienta (reglas `prompt` / permiso `ask`), sin doble pregunta.
- **Commit nunca**, ni aunque lo pidas: `git commit`, `commit-tree`, alias de git que hacen commit y herramientas que crean commits (`npm version`, `release-it`, `semantic-release`, `lerna`…). PR, issues y comentarios en GitHub/GitLab siguen bloqueados.
- **Mensajes de commit sin firma de IA**: si la respuesta trae `Co-Authored-By: Claude…`, `Generated with…`, `Claude-Session`, `Made-with: Cursor` o similares, el harness pide reescribirla (una vez). En Claude Code el instalador configura `attribution` vacío (si no lo tenías configurado) y lo quita al desinstalar.
- **MCP**: el agente puede conectar y configurar servidores (`codex mcp add`, `claude mcp add`, `gemini mcp add`, `code --add-mcp`, `.mcp.json`, `.vscode/mcp.json`, `config.toml`…) con tu confirmación; listar es libre.
- **"sin sdd" para toda la conversación**: apaga el orquestador (sin flujos, sub-agentes ni plan) hasta que escribas "con sdd". El harness se lo recuerda a la IA en cada mensaje. "directo" sigue valiendo para un solo mensaje.
- `doctor` prueba cada hook con un `git commit` (antes `git push`, que ahora pide confirmación).

## 2.4.4 — Listo para más usuarios
- **Licencia MIT** (`LICENSE`) y datos del repositorio en `package.json`.
- **README nuevo**: qué problema resuelve, un ejemplo de uso, instalación en 3 comandos con verificación, tabla de compatibilidad por herramienta, problemas frecuentes y preguntas frecuentes. Rutas genéricas para cualquier equipo; los detalles largos quedan plegados.
- El registro (`registro`) anota el tipo de cada mensaje (aprobación, pedido de cambio…), nunca su texto. `SECURITY.md` detalla qué guarda el estado y que la conversación de la herramienta solo se lee.

## 2.4.3 — GATE: el "sí" cuenta aunque la herramienta no le avise al harness
- **Respaldo desde la conversación**: si el agente quedó bloqueado pero en la conversación guardada por la herramienta (Codex, Claude Code, Copilot CLI) la pregunta del GATE va seguida solo de tu aprobación, el harness la reconoce y deja editar. Cubre hooks de mensaje que no llegan, sesiones retomadas horas después y contexto antepuesto en formatos nuevos. Es seguro: un "sí" junto a un pedido nuevo, o antes de que el agente presente el plan, no aprueba. El agente no puede escribir en esas conversaciones (requiere tu permiso).
- **Pregunta del GATE = plan pendiente**: si el agente termina con «¿Apruebo la implementación?», tu siguiente "sí" aprueba aunque el harness no hubiera detectado un pedido de cambio (gate `siempre`, pedido redactado de otra forma).
- Corrección de 2.4.2: el mensaje del usuario se guardaba en el mismo campo que el último mensaje del agente.
- `registro` anota cada mensaje tuyo y cómo quedó el GATE, para diagnosticar.
- La tilde nunca fue el problema: `si`, `Si`, `SI`, `sí` y `Sí` se reconocen igual.

## 2.4.2 — GATE: el "sí" funciona aunque la herramienta agregue contexto
- Codex (con el navegador integrado o en VS Code) y Claude Code en VS Code anteponen un bloque de contexto a tu mensaje (archivo abierto, pestañas, página del navegador). El GATE solo miraba el inicio del mensaje, así que tu "sí" no se registraba. Ahora el harness separa tu texto de ese contexto (`## My request for Codex:`, etiquetas como `<ide_opened_file>`, encabezados de contexto del navegador o del IDE) y evalúa solo lo que escribiste.
- Seguridad: el texto de la página o del IDE ya no puede activar "directo" ni abrir un pedido de cambio, y no se guarda como "pedido en curso".
- Si el agente queda bloqueado, el motivo muestra cómo leyó el harness tu último mensaje; `sdd-harness.js estado` también lo muestra.
- Copilot en VS Code: el tope de sub-agentes ahora reconoce su herramienta `runSubagent`, que antes no contaba.

## 2.4.1 — Corrección de una prueba en CI
- La prueba de `sdd-salida` usaba `process.exit(3)` justo después de imprimir 1.500 líneas; en Linux/macOS la salida a una tubería es asíncrona y se cortaba, así que la prueba fallaba en GitHub Actions (en Windows no). Ahora usa `process.exitCode = 3`. El harness no cambia.

## 2.4.0 — Harness completo: reglas propias, evaluaciones y repositorio listo para compartir
- **Reglas propias por proyecto** (linters con mensaje de corrección, práctica de OpenAI): en `harness.json` → `reglas` defines un patrón prohibido, en qué archivos y cómo hacerlo bien. El harness lo revisa antes de escribir, solo sobre el contenido nuevo. `sdd-harness.js reglas` revisa todo el proyecto. El orquestador propone reglas cuando corriges un error que no debe repetirse.
- **Evaluaciones con tareas reales** (`bin/sdd-eval.js`): corre tareas típicas con la IA sobre una copia temporal del proyecto, las verifica con un comando y registra éxito, turnos, tokens y costo; compara con la corrida anterior. Ejemplo en `evals/`.
- **Pedido en curso en la memoria**: `sesion.md` guarda el pedido que se está trabajando, para retomar tras `/clear` sin perder el objetivo.
- **Para compartir el repositorio**: pruebas en CI (Windows, macOS y Linux; Node 18, 20 y 22), `CONTRIBUTING.md`, `SECURITY.md` y `docs/PRACTICAS.md` (qué práctica profesional implementa cada pieza, con fuentes).

## 2.3.0 — Presupuesto de sub-agentes por código y modo ahorro
- **Tope de sub-agentes por mensaje del usuario**, aplicado por el harness (no por instrucción): cada sub-agente parte de cero y multiplica el consumo. Al superar el tope, Claude Code y Copilot muestran su diálogo ("¿permitir uno más?"); en Codex, Cursor y OpenCode el agente pide un "sí" en el chat, que libera el resto del pedido. Cada mensaje tuyo reinicia la cuenta. Los lanzamientos en paralelo se cuentan de forma atómica.
- **Modo ahorro (por defecto)**: máximo 3 sub-agentes por mensaje y, en pedidos de cambio, el harness le indica al orquestador que los trate como pequeños o medianos, anuncie el tamaño y pida aprobación para el flujo completo. `presupuesto.modo`: `ahorro` (3), `normal` (6) o `libre` (sin tope); `maxSubagentes` para un tope propio, global o por proyecto.
- `doctor` muestra el modo y el tope; `estado`, los sub-agentes usados en el último pedido.

## 2.2.0 — Ahorro de tokens sin perder contexto (prácticas de context engineering)
- **Salidas compactadas**: los comandos de verificación ruidosos (tests, lint, build, typecheck) se envuelven con `sdd-salida.js`. La IA recibe los errores con su contexto y el resumen final, no cientos de líneas; la salida completa queda en un archivo temporal ("compresión restaurable") y el código de salida se conserva. Claude Code, Codex, Gemini CLI y OpenCode. Configurable en `salida`.
- **Escalado de esfuerzo** en el orquestador: trivial → sin sub-agentes; pequeño → 1 implementer + sensores; mediano → explorer, plan corto, implementers, verifier; grande → flujo completo. Se anuncia el tamaño junto al flujo.
- **Referencias, no contenido**: al delegar se pasan rutas y líneas; los sub-agentes entregan reportes de ≤ ~1.500 tokens con archivo:línea, sin pegar archivos ni salidas largas.
- **Tests relacionados durante el trabajo** y suite completa una vez al final; **una tarea por sesión** con `/clear` (la memoria devuelve el contexto).
- **`sdd-harness.js consumo`**: en qué se fueron los tokens de la última sesión de Claude Code (conversación, caché, sub-agentes y las salidas de herramientas más pesadas).

## 2.1.2 — GATE: el "sí" del usuario ya no se pierde
- Si el agente termina su turno con las ediciones bloqueadas, el harness entiende que espera al usuario aunque no lo haya escrito como pregunta («Responda sí…»). El siguiente "sí" (con o sin tilde) aprueba. Antes se perdía y el agente quedaba bloqueado.
- Con el plan aprobado, mensajes de continuación ("continúa", "sigue", "falta", "también…") ya no reabren el bloqueo; un pedido nuevo sí.
- Escape manual: `node "$HOME/.sdd-orquestador/bin/sdd-harness.js" aprobar`, desde TU terminal, aprueba el plan pendiente. El agente no puede ejecutarlo.

## 2.1.1 — Corrección
- `/sdd-status` (y los demás scripts del orquestador: memoria, diagnóstico, conversión de PDF) quedaba bloqueado por el GATE mientras había un plan pendiente. Ahora los scripts propios de `~/.sdd-orquestador/bin` siempre están permitidos.

## 2.1.0 — Cierre de huecos del harness
- **Herramientas MCP bajo control**: escribir en GitHub/GitLab por MCP (crear PR, merge, push, comentar) se bloquea igual que git; en otros servidores (bases de datos, Jira, etc.), lo que escribe o ejecuta pide confirmación. Playwright, Chrome DevTools y Context7 quedan libres para el flujo browser. Configurable con `permisos.mcpLibres` y `permisos.mcpBloquear`. Cubre Claude Code, Codex, Gemini CLI, Cursor (`beforeMCPExecution`), Copilot y OpenCode.
- **GATE más estricto**: en las herramientas que entregan el último mensaje del agente, tu "sí" solo aprueba el plan si el agente terminó preguntando; un "sí" suelto o a un comando ya no abre las ediciones.
- **`doctor` con prueba en vivo**: ejecuta el comando exacto registrado en cada herramienta con un "git push" simulado y confirma que lo bloquee. Así detecta Node fuera del PATH, rutas mal citadas o formatos que cambiaron.
- **Sensores para Angular**: `ng build --configuration development` (revisa también las plantillas HTML) y Karma sin modo watch con Chrome headless. Plantillas listas para Android (Gradle), iOS (xcodebuild) y SCSS (stylelint) en `harness.json`.

## 2.0.0 — Harness: las reglas se cumplen por código, dentro de tu herramienta
Sin app propia, sin claves de API y sin red. El harness se enchufa en los hooks que ofrece cada herramienta (Claude Code, Codex, Gemini CLI, Cursor, VS Code Copilot) y como plugin local en OpenCode. Un núcleo común y un adaptador delgado por herramienta.
- **Permisos por código** (antes de cada comando y edición):
  - **Bloquea**: escritura en git, GitHub o GitLab, incluso si viene disfrazada (`cd x && git push`, `git -C x commit`, `cmd /c`, `bash -lc`, `$(…)`); comandos destructivos; y lectura o escritura de secretos (`.env`, claves, credenciales).
  - **Pide confirmación**: infraestructura, clientes de base de datos, borrar archivos, instalar dependencias y `sudo`. Usa el diálogo nativo en Claude Code y Copilot; en el resto la confirmación es en el chat, de un solo uso y válida por 30 minutos.
- **GATE por código**: un pedido de cambio bloquea las ediciones hasta que el usuario aprueba el plan («¿Apruebo la implementación?»). Mientras tanto solo se permiten lectura, tests y lint. Para algo trivial basta con decir "directo".
- **Sensores**: chequeo instantáneo tras cada edición (JSON y YAML, conflictos de merge, sintaxis Go). Al terminar el turno corren lint, tipos y tests relacionados de lo modificado, por módulo, con detección automática para Node/TS (eslint, tsc, vitest, jest) y Go (vet, test, golangci-lint). Con errores, el agente no puede dar el trabajo por terminado: se insiste hasta 2 veces.
- **Memoria y compactación**:
  - La memoria del proyecto se inyecta al iniciar y tras compactar en Claude Code, Codex, Gemini CLI y OpenCode.
  - `sesion.md` lleva un bloque automático con el estado del plan, los archivos modificados y los sensores, para retomar sin pérdida.
  - La memoria rechaza contenido con aspecto de secreto.
- **El agente no desactiva su harness**: editar `harness.json`, los hooks o la configuración de la IA requiere confirmación. El estado vive fuera del proyecto (`~/.sdd-orquestador/estado`) y el agente no puede escribirlo.
- **Configuración**: `~/.sdd-orquestador/harness.json` y `.sdd/harness.json` (GATE `auto`/`siempre`/`nunca`, sensores, permisos extra).
- **Diagnóstico**: `sdd-harness.js doctor | estado | sensores | registro`; `/sdd-status` muestra el estado del harness.
- **Codex**: reglas nativas `~/.codex/rules/sdd-orquestador.rules` (escritura en git y GitHub/GitLab prohibida) como red de seguridad mientras apruebas los hooks.
- `harness/src/rules.js` es la fuente única de reglas: la usan los hooks y los permisos nativos que instala `install.js`. Se agregaron psql, sqlcmd, mysql, mongosh, redis-cli y `docker login` a "con confirmación".
- **Pruebas automáticas** (`npm test`): política, GATE, sensores, adaptadores de las 6 herramientas, hook de punta a punta, plugin de OpenCode e instalación, reinstalación y desinstalación en un HOME simulado.
- `sdd-context.js` queda como script manual (el hook de memoria ahora es parte del harness). La desinstalación conserva tu `harness.json`.

## 1.13.0 — Compactación sin pérdida y aislada por proyecto
- **Hook SessionStart de Claude Code** (`sdd-context.js`): al iniciar, reanudar, limpiar o **después de compactar**, inyecta automáticamente la memoria del proyecto actual (índice + sesión de trabajo + lista de temas), con tope de 9.000 caracteres.
- **Compact Instructions** en las reglas globales: qué conservar al compactar (proyecto, objetivo, plan aprobado, decisiones, estado de tareas, errores y soluciones, pedidos del usuario, próximos pasos).
- `sesion.md` con la ruta del proyecto en la primera línea, actualizado al aprobar el plan, al terminar tareas importantes y al cerrar.
- **Aislamiento por proyecto**: la memoria se busca solo en la raíz git del proyecto; la del workspace multi-repo solo si ese workspace incluye el repo; nunca información de un proyecto en archivos globales ni en otro proyecto.
- `install.js --no-hooks` para omitir el hook; la desinstalación conserva los hooks propios del usuario.

## 1.12.0 — Memoria y contexto siempre activos
- La memoria del proyecto vuelve a ser automática (no es un archivo de trabajo): se lee el índice y la sesión al empezar, se cargan solo los temas relevantes, `sesion.md` se actualiza al aprobar el plan, al terminar y antes de compactar, y lo durable se guarda al cerrar informándolo en el chat ("Recordé: …").
- Optimización de contexto: no re-explorar ni re-leer lo que ya está en la conversación; a cada sub-agente solo lo necesario; el explorer parte de la memoria.
- Compactar u olvidar memoria sigue requiriendo confirmación. Los archivos de trabajo (análisis, planes, reportes) siguen sin crearse.

## 1.11.0 — Paralelo, todo en el chat y git de solo lectura
- **Ejecución en paralelo**: el orquestador lanza a la vez los agentes sin dependencias y encadena automáticamente lo que depende (pipeline: construir y verificar por tarea apenas termina). Se mantienen todos los agentes.
- **Nada guardado**: sin carpeta `changes/` ni archivos `.md`/`.json` intermedios; el contexto viaja en los mensajes entre agentes y todos los resultados se informan en el chat. Archivos solo cuando son el objetivo (código, tests, infra, documentación, prototipo) o si el usuario lo pide ("modo registro").
- **Respuestas**: explican lo necesario (hallazgos, motivo, evidencia, riesgos, próximos pasos), ni telegráficas ni con relleno.
- **Memoria y registro de mejora**: solo se escriben cuando el usuario lo pide.
- **Git**: lectura libre (status, diff, log, show, blame, ramas…, `gh`/`glab` de consulta); escritura **bloqueada** (commit, push, pull, merge, rebase, reset, checkout, stash, tag, PR, issues…) mediante reglas `deny` en Claude Code y OpenCode, y regla global en todas las IA.

## 1.10.0 — Diseño profesional (inspirado en Impeccable)
- `design-quality` reescrita: contexto de producto y sistema visual, **modos** (Persuadir, Operar, Leer, Experimentar), proceso por tarea y referencias por área (tipografía, color, espacio, movimiento, interacción, adaptar, simplificar, primer uso) + catálogo de anti-patrones ampliado.
- Skills nuevas: `design-context` (producto.md y diseno.md en memoria), `design-shape` (brief y dirección evaluada antes de codificar), `design-critique` (usabilidad 0–4, P0–P3), `design-audit` (5 áreas, /20, detector de Impeccable opcional sin telemetría), `design-polish`, `design-harden`, `ux-writing`, `sdd-ux` (pedidos de diseño en lenguaje natural).
- Sub-agente `sdd-ui-reviewer`; fase automática `ui-review` en `feature` y `fix` cuando hay cambios de UI (P0/P1 bloquean).
- Designer, implementers (web y mobile) y prototyper usan el nuevo proceso automáticamente.

## 1.9.0 — Entrega 3: gestor de tareas, multi-repo, mejora continua, dependencias y prototipos
- **Gestor de tareas** (una skill por herramienta): `tracker-common`, `tracker-jira`, `tracker-azure-boards`, `tracker-github-issues`, `tracker-gitlab-issues`, `tracker-linear`; comando `/sdd-ticket` (o mencionar la clave del ticket). Escribir en el gestor siempre con aprobación.
- **Entrega**: skill `release-notes` (commit Conventional Commits, descripción de PR/MR, CHANGELOG, SemVer) — solo borradores en `entrega.md`, git nunca automático.
- **Multi-repo**: skill `multi-repo` + `sdd-workspace.js` (workspace.json, contrato primero, columna Repo, orden de despliegue).
- **Mejora continua conservadora**: skill `sdd-improve` + `sdd-improve.js` (registro de incidentes en `mejora/registro.md` del repo del orquestador; umbral ≥ 2 ocurrencias o 1 alta; preferir reforzar/editar antes que crear; máx. 3 propuestas; poda).
- **Dependencias**: skill `deps-update` (referencias Node, Go, mobile, frameworks), sub-agente `sdd-deps-maintainer`, comando `/sdd-deps` (auditoría → lotes → GATE → verificación).
- **Prototipos**: skill `prototype`, sub-agente `sdd-prototyper`, comando `/sdd-prototype` (HTML autocontenido con tokens y contenido real, estados, marcos mobile, capturas).

## 1.8.0 — Skills por plataforma + Entrega 2 (QA funcional y analista funcional)
- **DevOps separado por plataforma** (una skill cada una, se carga solo la del proyecto): `ci-github-actions`, `ci-gitlab`, `ci-azure-pipelines`, `ci-jenkins`, `ci-bitbucket`, `container-docker`, `deploy-kubernetes`, `deploy-openshift`, `deploy-helm`, `deploy-kustomize`, `iac-terraform`, `config-consul`, `config-vault`, `ops-observability`. `devops-cicd` queda como principios y mapa.
- **Analista funcional**: sub-agente `sdd-business-analyst`, skills `analysis-requirements`, `analysis-modeling`, `analysis-estimation`, comando `/sdd-analyze` (historias, criterios de aceptación, reglas, diagramas, preguntas al cliente, estimación). Fase `analysis` opcional en `feature`.
- **QA funcional**: sub-agente `sdd-qa-functional`, skills `qa-acceptance`, `qa-web`, `qa-mobile`, comando `/sdd-qa` (casos de aceptación, negativos, borde, regresión, exploratorio, bugs con severidad y veredicto). Fase `qa` opcional al final de `feature` y `fix`.
- La spec traza historias → requisitos (`HU-01 → REQ-01`).

## 1.7.0 — Entrega 1: memoria, DevOps y post-despliegue
- **Memoria del proyecto** (`.sdd/memoria/`): índice compacto que se lee en cada flujo, temas que se leen solo si aplican, decisiones, pendientes, historial y contexto de sesión. Solo guarda conocimiento durable; presupuestos de tamaño; compactación sin perder decisiones vigentes (con confirmación). Script `sdd-memory.js` (init, stats, history, backup) y sub-agente `sdd-memory-curator`.
- Guardar contexto antes de compactar la conversación y retomarlo con `/sdd-continue`.
- **DevOps**: skill `devops-cicd` (Docker, pipelines, Kubernetes/OpenShift, Helm/Kustomize, Consul/Vault, observabilidad) y sub-agente `sdd-devops-engineer`; capa `infra` en tareas.
- **Post-despliegue**: skill `post-deploy-check` + comando `/sdd-deploy-check` (pods, logs, config, health, smoke en navegador, recomendación de rollback sin ejecutarlo).
- **Decisiones críticas** definidas en reglas globales; kubectl, oc, helm, terraform, docker push, consul, vault y CLIs de nube siempre piden aprobación (Claude Code y OpenCode).

## 1.6.0
- **Control del navegador mejorado**: modos Ver, Inspeccionar (consola/red/rendimiento), Verificación visual (UI propia en 4 tamaños + estados + diseño) y Tarea. "Ver" no crea carpeta `changes/`.
- Nuevo MCP `chrome-devtools` (consola, red, trazas de rendimiento) junto a Playwright.
- Detección automática: "muéstrame / abre / cómo se ve…" activa el navegador sin comandos.
- El frontend implementer y el verifier hacen verificación visual cuando la app corre en local.
- Skill `browser-automation` con referencias: herramientas, verificación visual, sesiones/login.

## 1.5.0
- **Mobile**: skills `stack-react-native`, `stack-expo`, `rn-animations` (Animated, Reanimated 4/3, Gesture Handler), `stack-ios`, `stack-swiftui`, `ios-hardware`, `stack-android`, `stack-compose`, `android-hardware`, `mobile-design`, `test-mobile`. Cada una con `references/` por tema (se cargan solo si la tarea lo requiere).
- **Diseño**: nueva skill `design-quality` (anti diseño genérico "de IA") aplicada a web y mobile; el designer define la "Dirección de diseño".
- Nuevo sub-agente `sdd-mobile-implementer` y capa `mobile` en tareas.
- Explorer detecta proyectos RN/Expo, iOS y Android.

## 1.4.2
- El orquestador ya no puede anular un RECHAZADO del verifier: debe ofrecer al usuario cumplir el gate o aceptar la excepción. Nuevo `sdd-state.js --accept-exception` (queda registrado como aprobado por el usuario).
- El GATE debe mostrar explícitamente decisiones que afecten quality gates (ej. no habrá test de reproducción).
- Test planner: propone la mínima extracción para hacer testeable código que lee configuración al cargar; las pruebas manuales se listan aparte.
- Verifier: intenta build, audit y cobertura antes de marcarlos "no medido" e indica el motivo.

## 1.4.1
- macOS/Linux: el instalador marca el hook de git como ejecutable (necesario si el repo se publicó desde Windows).

## 1.4.0
- **Git y GitHub nunca de forma autónoma:** cualquier comando `git` o `gh` (commit, push, PR, etc.) requiere aprobación del usuario.
  - Claude Code: reglas `ask` para `Bash(git:*)` y `Bash(gh:*)` (tienen prioridad sobre permisos preaprobados y sobre `--auto-edits`).
  - OpenCode: `permission.bash` con `"git *": "ask"` y `"gh *": "ask"`.
  - Todas las IA: regla global + orquestador + cada sub-agente. Al terminar, la IA propone los comandos de commit y espera tu "sí".
- Se quitaron los comandos git de lectura de los permisos preaprobados.

## 1.3.0
- **Modo automático:** ya no es necesario escribir `/sdd-*`. La IA clasifica cada mensaje (consulta, desarrollo, bug, tests, refactor, revisión, documentación, navegador) y aplica el flujo y los agentes correspondientes. Se puede omitir diciendo "directo" o "sin sdd".
- Features pequeñas usan el flujo corto para ahorrar tokens.
- Claude Code: permisos preaprobados para tests, lint, build, git de lectura y scripts del orquestador (`--no-permissions` para omitir).
- Opción `--auto-edits`: Claude Code acepta ediciones de archivos sin preguntar.

## 1.2.0
- Repositorio Git con actualización automática: cada `git pull` reinstala (hook `post-merge`).
- `node update.js` / `npm run update`: descarga y reinstala en un paso.
- El instalador recuerda las herramientas de la instalación anterior (`--detect` para volver a detectar).

## 1.1.0
- Comandos nuevos: `/sdd-ask`, `/sdd-review`, `/sdd-test`, `/sdd-refactor`, `/sdd-doc`.
- Sub-agentes nuevos: `sdd-reviewer`, `sdd-doc-writer`. Skills: `code-review`, `tech-docs`.
- Sin aviso DEP0190 en Node recientes.

## 1.0.0
- Versión inicial: orquestador, 12 sub-agentes, 37 skills, instalador global para 6 herramientas.
