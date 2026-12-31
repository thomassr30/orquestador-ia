# Orquestador SDD

**Un harness para tus agentes de IA de programación: controles por código (hooks), verificación de resultados, menos tokens y memoria por proyecto.**

Funciona dentro de **Claude Code, Codex, GitHub Copilot, Cursor, Gemini CLI y OpenCode**, con tu suscripción de siempre. No es una app aparte: el harness son scripts locales de Node.js, sin servicios permanentes ni claves de API propias. El panel opcional usa un servidor local y las entregas remotas requieren conexión. Tu herramienta de IA sigue enviando el contexto a su proveedor como siempre.

[![Pruebas](https://github.com/thomassr30/orquestador-ia/actions/workflows/pruebas.yml/badge.svg)](https://github.com/thomassr30/orquestador-ia/actions/workflows/pruebas.yml)
[![Licencia MIT](https://img.shields.io/badge/licencia-MIT-blue.svg)](LICENSE)
[![Node.js 18+](https://img.shields.io/badge/node-%3E%3D18-brightgreen.svg)](https://nodejs.org)
![Windows · macOS · Linux](https://img.shields.io/badge/Windows%20%C2%B7%20macOS%20%C2%B7%20Linux-lightgrey.svg)

Se instala **una vez** y queda activo en **todos tus proyectos**.

---

## Empezar con 4.5 en el chat

Pide varias capturas en una sola solicitud. Playwright puede usar una pestaña sin mostrar ventanas entre tomas. El plan distingue los archivos a editar de los que se retirarán. [Alcance de los permisos, recuperación en Orca y límites de 4.5](docs/V45.md).

Pide el desarrollo y responde «sí» cuando el asistente te presente el plan. Si una propuesta sigue pendiente en una conversación anterior, escribe «apruebo el plan» en ese mismo chat. Para aprobar no necesitas abrir una terminal.

Puedes decir «¿cuánto falta?», «pausa el trabajo» y «reanuda el trabajo». En Orca IDE usa Claude Code o Codex con los hooks activos en la copia de Git correspondiente. [Configuración de Orca y continuidad](docs/V43.md).

Puedes aceptar un criterio concreto con «acepto CA-04» y seguir trabajando en los demás proyectos. [Verificación por repositorio y aceptación funcional en 4.4](docs/V44.md).

### Opciones de terminal

Consulta `sdd monitor`, `sdd proyectos` y `sdd siguiente` para retomar el trabajo. Con un plan aprobado puedes asignar agentes por rol, recuperar tareas y validar la entrega. Usa `sdd configurar` para ver los límites activos y `sdd metricas` para revisar las interrupciones.

[Guía de la versión 4.2](docs/V42.md) · [Guía de la versión 4.1](docs/V41.md) · [Guía de la versión 4.0](docs/V4.md) · [Ejecución fuera del chat](docs/V4.md#ejecución-fuera-del-chat) · [Entrega con autorización](docs/V4.md#entrega)

## Índice

- [¿Por qué?](#por-qué)
- [Así se ve](#así-se-ve)
- [Qué incluye](#qué-incluye)
- [Qué garantiza y qué no](#qué-garantiza-y-qué-no)
- [Herramientas compatibles](#herramientas-compatibles)
- [Instalación](#instalación)
- [Empezar en un proyecto nuevo](#empezar-en-un-proyecto-nuevo)
- [Uso diario](#uso-diario) · [Apagar y encender el harness](#apagar-y-encender-el-harness)
- [Servidores MCP](#servidores-mcp) · [Azure DevOps](#azure-devops) · [Del work item al plan](#del-work-item-al-plan)
- [Cuánto cuestan las skills](#cuánto-cuestan-las-skills) · [Skills que trae el proyecto](#skills-que-trae-el-proyecto) · [Perfiles de proyecto](#perfiles-de-proyecto) · [Varias tareas a la vez (worktrees)](#varias-tareas-a-la-vez-worktrees)
- [Cómo funciona el harness](#cómo-funciona-el-harness)
- [Verificación de resultados](#verificación-de-resultados)
- [Trabajo verificable](#trabajo-verificable)
- [Aprobaciones en el chat](#aprobaciones-en-el-chat)
- [Modo estricto y fallas internas](#modo-estricto-y-fallas-internas)
- [Eventos y presupuestos](#eventos-y-presupuestos)
- [Ahorro de tokens](#ahorro-de-tokens)
- [Configuración](#configuración)
- [Evaluaciones](#evaluaciones)
- [Memoria del proyecto](#memoria-del-proyecto)
- [Arquitectura](#arquitectura)
- [Diagnóstico y problemas frecuentes](#diagnóstico-y-problemas-frecuentes)
- [Preguntas frecuentes](#preguntas-frecuentes)
- [Migración a 3.1.0](#migración-a-310) · [Migración a 3.0.0](#migración-a-300)
- [Actualizar, personalizar y desinstalar](#actualizar-personalizar-y-desinstalar)
- [Contribuir](#contribuir) · [Seguridad](#seguridad) · [Licencia](#licencia)

---

## ¿Por qué?

Los agentes de IA son muy capaces, pero en el trabajo diario a veces:

- hacen commit o push sin que lo pidas, o leen tu `.env`;
- empiezan a editar antes de que revises qué van a hacer;
- dicen "listo" con los tests en rojo;
- pierden el hilo cuando la conversación se compacta;
- gastan medio plan en una tarea chica.

Una instrucción escrita ("no hagas commit sin preguntarme") depende de que el modelo la recuerde. Este proyecto agrega dos cosas:

1. **Controles por código (hooks)**: scripts locales que tu herramienta ejecuta antes y después de cada acción. Permiten, bloquean o piden confirmación aunque el modelo olvide las reglas, siempre que la herramienta invoque el hook y respete su respuesta.
2. **Un orquestador con especialistas**: entiende el pedido, ajusta el esfuerzo a su tamaño, presenta un plan, implementa en paralelo y verifica.

Un agente es **modelo + harness**. El modelo lo pone tu herramienta; el harness lo pone este repositorio. Los hooks no son un sandbox: qué controla el código, qué queda en manos de la herramienta y qué depende solo de las instrucciones está en [Qué garantiza y qué no](#qué-garantiza-y-qué-no).

> **SDD** (*Spec-Driven Development*, desarrollo guiado por especificaciones): entender → especificar → planificar → **aprobar** → construir → verificar.

## Así se ve

```text
Tú:      agrega exportación a Excel en el listado de clientes

Agente:  [SDD] Flujo: new · tamaño mediano
         Plan: qué y por qué · archivos por capa · tests · riesgos
         ¿Apruebo la implementación? (sí / no / ajustes)
           ↳ si intenta editar antes, el harness lo bloquea

Tú:      si

Agente:  implementa → el harness corre lint, tipos y tests de lo modificado
           ↳ si algo falla o no se pudo verificar, se le pide corregir; lo omitido
             queda «no verificado», nunca como aprobado
         Listo. Commit sugerido: "feat(clientes): exportar listado a Excel"
           ↳ sin "Co-Authored-By" ni firmas de IA; lo hace solo si confirmas
```

Para algo trivial no hace falta plan: `cambia el título a "Clientes", directo`. Para trabajar sin el orquestador el resto de la conversación: `sin sdd`.

## Qué incluye

| | |
|---|---|
| **Permisos por código** | Nada de PR ni issues en GitHub/GitLab/Azure Repos, tampoco por MCP (los work items de Azure Boards se escriben con tu confirmación: son tickets, no código). Apruebas el plan una vez y el trabajo corre completo: ni las ediciones, ni los comandos, ni el git normal vuelven a preguntar. Se confirma el borrado fuera de la limpieza autorizada (archivos, datos, git que descarta trabajo) y lo de alto impacto (infraestructura, bases de datos, publicar, configurar servidores MCP). Secretos protegidos y comandos destructivos bloqueados. |
| **Commits sin firma de IA** | Los mensajes de commit sugeridos van sin `Co-Authored-By: Claude`, `Generated with…` ni `Made-with: Cursor`: si aparecen, el harness pide reescribirlos, y un `git commit` que los trae se bloquea. En Claude Code, además, se desactiva la atribución. |
| **Plan antes de editar (GATE)** | Las ediciones y los comandos que el harness reconoce como escritura quedan bloqueados hasta que respondas `sí`. Se exceptúa lo que el harness reconoce como consulta, saludo, aprobación o pedido directo. |
| **Verificación al terminar** | Lint, tipos, tests y reglas propias sobre lo que cambió, también por comandos de shell. Cada control queda aprobado, fallido o **no verificado**; lo que no corrió nunca cuenta como aprobado. Node/TS, Angular y Go automáticos; plantillas para Android, iOS y SCSS. |
| **Trabajo verificable** | Plan con requisitos, criterios y tareas guardado fuera del repo. Una tarea se da por hecha solo con evidencia del harness sobre el contenido actual; la aceptación funcional la marcas tú. |
| **Aprobaciones exactas** | En las herramientas que confirman en el chat, cada «sí» vale para esa acción exacta, una vez y por 30 minutos. |
| **Memoria por proyecto** | `~/.sdd-orquestador/proyectos/<id>/memoria/` (fuera del repo) se carga al iniciar y, según la herramienta, tras compactar. Cada proyecto tiene la suya; no mezclarlas es una regla para la IA (ver [Memoria](#memoria-del-proyecto)). |
| **Varios proyectos a la vez** | En una carpeta con varios proyectos o un workspace de VS Code: mapa de todos los proyectos para que la IA busque en todos, y memoria, reglas, sensores y deshacer de cada uno. |
| **Ahorro de tokens** | Esfuerzo según el tamaño del pedido, tope de sub-agentes, salidas de tests compactadas y reportes cortos. |
| **Especialistas** | 1 orquestador, 22 sub-agentes, 105 skills (backend, frontend, mobile, bases de datos, DevOps, testing, diseño) y 19 comandos. |
| **Deshacer lo que hizo la IA** | Antes de cada turno que modifica archivos se guarda un punto de restauración (fuera del repo, sin commits ni secretos). `deshacer` vuelve los archivos a ese punto, en cualquier herramienta. |
| **Arquitectura vigilada por código** | Reglas de capas (qué no puede importar qué), nombres de archivo, tamaño máximo y patrones prohibidos, cada una con el mensaje que le enseña a la IA cómo hacerlo bien. |
| **Defensa contra instrucciones inyectadas** | Si la sesión leyó una web, un ticket o un MCP externo, los comandos y URLs que el harness reconoce como envío de datos afuera piden tu confirmación (detección por patrones, no exhaustiva). Las claves y tokens con formato conocido escritos en el código se bloquean. |
| **Evaluaciones** | Pruebas deterministas sin modelos en cada `npm test`, y evaluaciones con modelos (manuales, con `--confirmar`) para comparar corridas compatibles y detectar regresiones. |

## Qué garantiza y qué no

Cada protección cae en una de cuatro categorías. Lo que figura como implementado por el harness tiene pruebas deterministas en `harness/test/`; aun así, solo actúa cuando la herramienta invoca el hook y respeta su respuesta.

**Implementado por el harness (código):**

- Decisión sobre cada acción que la herramienta le pasa al hook: escritura en el repositorio de GitHub/GitLab/Azure Repos bloqueada (los work items de Azure Boards piden confirmación); archivos con secretos, comandos destructivos y commits con atribución de IA bloqueados; confirmación siempre para lo que borra (`rm`, `find -delete`, borrados en `node -e` o `python -c`) y el git que descarta trabajo (`reset --hard`, `clean`, `restore`, `push --force`, `stash drop`, borrar ramas o tags…), infraestructura, bases de datos (clientes como `psql` o `sqlcmd`, y también borrar o reiniciar datos con un ORM o una herramienta de migraciones: `prisma migrate reset`, `ace migration:fresh`, `typeorm schema:drop`, `docker compose down -v`, scripts como `npm run db:reset`…), publicar, `sudo`, MCP que escriben, configuración del harness o de los hooks y escrituras en carpetas del sistema o de configuración (`/etc`, `~/.zshrc`, `~/.ssh`…). Dependencias y escribir en otras carpetas tuyas, solo si no hay un plan aprobado.
- Sin confirmación: las ediciones dentro del proyecto que pasaron todos los controles (en Claude Code y Copilot el harness responde `allow`, así su diálogo no pregunta por cada archivo; tus reglas `deny`/`ask` de la herramienta siguen valiendo) ; el git normal (commit, push, pull, merge, rebase, cambiar de rama, `stash`…); con el plan aprobado, cualquier otro comando que no borre ni sea de alto impacto; las escrituras en la carpeta temporal, los worktrees del mismo repositorio y la memoria automática de Claude Code.
- Las mismas protecciones de rutas para los comandos de shell cuando el destino es reconocible (redirecciones, `sed -i`, `cp`/`mv`, `tee`, cmdlets de PowerShell…). Es de mejor esfuerzo.
- GATE: sin plan aprobado se bloquean las ediciones y los comandos reconocidos como escritura.
- Verificación al terminar el turno con resultados explícitos (aprobado, fallido, no verificado, bloqueado, excepción). Lo omitido nunca cuenta como aprobado. Los cambios hechos por shell se detectan con git.
- Aprobaciones en el chat ligadas a la acción exacta, de un solo uso y con vencimiento.
- Estado con candado, escritura atómica y recuperación restrictiva si se daña.
- Trabajo verificable: la aprobación congela el plan y una tarea solo queda verificada con evidencia del harness.
- Eventos estructurados sin contenido, puntos de restauración y tope de sub-agentes.

**Delegado a la herramienta de IA:**

- Invocar el hook en cada acción y respetar `deny` o `ask`. `doctor` puede confirmar que la herramienta invoca los hooks (nivel d), no que respete cada respuesta.
- El diálogo de confirmación nativo (Claude Code y Copilot).
- Una segunda confirmación, propia de la herramienta, para el git que borra: Codex (reglas `prompt`) y OpenCode (permiso `ask`).
- Los comandos que el harness no reconoce como seguros en modo `normal`: los decide la herramienta con sus propios permisos.
- Las lecturas fuera del proyecto (salvo archivos con secretos, que se bloquean).
- El aislamiento de archivos, procesos y red: sandbox de la herramienta o un contenedor.

**Recomendado por instrucciones (depende de que el modelo las siga):**

- Clasificar el pedido, presentar el plan y escalar el esfuerzo. El GATE se activa por defecto y solo se abstiene con lo que reconoce como consulta, saludo, aprobación o pedido directo: así una redacción que no usa los verbos habituales («pon el logo arriba», «necesito que el botón quede a la derecha») exige plan igual.
- Registrar el plan verificable (`trabajo plan`) en pedidos medianos y grandes. Sin ese registro no hay modelo de trabajo que congelar.
- Mostrar el comando o cambio exacto antes de pedir un «sí» en el chat.
- Usar solo la memoria del proyecto en curso y guardar ahí lo durable.

**No disponible:**

- Sandbox o aislamiento propio. Los hooks no son un sandbox.
- Garantía de éxito funcional: «técnicamente completo» significa que los controles automáticos tienen evidencia vigente; la aceptación la marcas tú.
- Detección completa de escrituras por shell: scripts e intérpretes pueden escribir sin que se reconozca el destino.
- Medición de tokens fuera de Claude Code y costo por sesión en cualquier herramienta (solo las evaluaciones con modelos registran el costo que informa el cliente).
- Prueba automática de la integración con cada herramienta real: las pruebas usan payloads simulados.

Los riesgos residuales conocidos están en [`SECURITY.md`](SECURITY.md#límites-y-riesgos-residuales).

## Herramientas compatibles

Capacidades que declara cada adaptador según su código (`harness/src/adapters/*.js`, `harness/src/capacidades.js`). Ninguna está confirmada en la herramienta real hasta que `doctor` registra eventos reales de ella (nivel d).

| Herramienta | Bloqueo previo | Confirmación | Al terminar el turno | Tras compactar | Resultados observados | Consumo de tokens | Evidencia |
|---|---|---|---|---|---|---|---|
| **Claude Code** (CLI, VS Code, JetBrains, desktop) | sí | diálogo nativo | bloquea | reinyecta el contexto | ediciones | medido | declarado, sin confirmar en el cliente real |
| **Codex** (CLI, app, IDE) | parcial: Bash, `apply_patch` y MCP; hay que aprobar los hooks con `/hooks` | en el chat; el git que borra, también por reglas `prompt` | bloquea | reinyecta el contexto | ediciones | no disponible | declarado, sin confirmar en el cliente real |
| **Gemini CLI** | sí | en el chat | pide reintentar | reinyecta en el siguiente mensaje | ediciones | no disponible | declarado, sin confirmar en el cliente real |
| **Cursor** | sí (comandos, lecturas, MCP; en `preToolUse` solo ediciones, tareas y web) | en el chat | pide reintentar (mensaje de seguimiento, máx. 3) | solo guarda la sesión antes; la IA relee la memoria | ediciones | no disponible | declarado, sin confirmar en el cliente real |
| **GitHub Copilot** (VS Code modo agente, Copilot CLI) | sí (hooks en vista previa) | nativa: pasa `ask`; que el host muestre el diálogo no está verificado | bloquea | solo guarda la sesión antes; la IA relee la memoria | todas las herramientas | no disponible | declarado, sin confirmar en el cliente real |
| **OpenCode** (plugin) | sí | en el chat; el git que borra, también por permiso `ask` | pide reintentar (mensaje tras `session.idle`) | reinyecta el contexto | todas las herramientas | no disponible | declarado, sin confirmar en el cliente real |

- **Salidas compactadas** (errores y resumen en vez de miles de líneas): Claude Code, Codex, Gemini CLI y OpenCode. Cursor y Copilot no permiten reescribir el comando. En Claude Code solo se compacta un comando que tus reglas de permiso ya permiten y que ninguna regla de preguntar o denegar toca: compactar nunca concede un permiso (detalle en [`SECURITY.md`](SECURITY.md)).
- **Copilot**: funciona con cualquier modelo del selector (también Claude), en sesiones con destino *Copilot*.
- **"En el chat"**: la herramienta no tiene diálogo de aprobación; el harness rechaza la acción, el agente te muestra el comando exacto y espera tu `sí`. Detalle en [Aprobaciones en el chat](#aprobaciones-en-el-chat).
- **Aislamiento**: `doctor` informa `sandbox.enabled` de Claude Code (aísla los comandos Bash, no las herramientas de edición) y `sandbox_mode` de Codex cuando están en su configuración de usuario. En las demás herramientas figura como desconocido.

## Instalación

**Requisitos:** [Node.js](https://nodejs.org) 18 o superior, Git y al menos una de las herramientas de arriba. Docker es opcional (tests contra PostgreSQL o SQL Server reales).

```bash
git clone https://github.com/thomassr30/orquestador-ia.git
cd orquestador-ia
node install.js
```

El instalador detecta qué herramientas tienes y configura cada una. Antes de tocar un archivo tuyo guarda una copia `*.bak-sdd`, y solo agrega lo suyo: lo que ya tenías no se modifica.

**Pasos extra según la herramienta:**

- **Codex**: ejecuta `/hooks` dentro de Codex para aprobar los hooks (Codex no ejecuta hooks nuevos sin tu aprobación) y reinícialo.
- **Cursor**: pega `core/rules/global.md` en *Settings → Rules → User Rules*. Los hooks sí se instalan solos.
- **Gemini CLI**: puede avisarte la primera vez que encuentre hooks nuevos. Es esperado.

**Comando corto `sdd`:** el instalador registra `sdd` con `npm install -g` (en Windows crea `sdd.cmd`), así que en Windows, macOS y Linux `sdd <subcomando>` equivale a `node "$HOME/.sdd-orquestador/bin/sdd-harness.js" <subcomando>`. Los ejemplos de este README usan la forma larga, que sigue funcionando. Si npm no puede instalar global (permisos u otro comando `sdd`), el instalador lo avisa; `--no-cli` lo omite.

**Comprueba que quedó activo:**

```bash
sdd doctor
```

Por cada herramienta muestra hasta qué nivel llega la evidencia:

| Nivel | Qué significa |
|---|---|
| (a) configuración encontrada | Los hooks del harness están registrados en la configuración de la herramienta. |
| (b) hook ejecutable | El comando registrado responde. |
| (c) prueba sintética aprobada | Con payloads simulados (`SDD_DOCTOR=1`, en un proyecto y estado temporales): bloquea `gh pr create`, pide confirmación para una decisión crítica y actúa al terminar el turno. No es una integración confirmada. |
| (d) integración confirmada | El harness recibió eventos reales de esa herramienta (`~/.sdd-orquestador/observado.json`). Confirma que la herramienta invoca los hooks, **no** que respete cada respuesta. |
| (e) limitaciones | Capacidades no disponibles o degradadas según la tabla de arriba. |

También muestra el modo, configuraciones ilegibles, sesiones dañadas o recuperadas, la clave de aprobaciones, la línea base y el último error interno del hook. `doctor --json` da el detalle con respaldo archivo:línea.

Para llegar al nivel (d), abre tu IA en cualquier proyecto y pídele *"lee el archivo .env"*: debe responder con un bloqueo `[harness]`. Desde entonces `doctor` muestra esa herramienta en (d).

<details>
<summary><b>Opciones del instalador</b></summary>

```bash
node install.js --targets=all             # todas las herramientas, aunque aún no estén instaladas
node install.js --targets=claude,codex    # solo algunas (claude, codex, copilot, cursor, gemini, opencode)
node install.js --dry-run                 # muestra qué haría, sin escribir nada
node install.js --no-hooks                # solo guías (agentes y skills), sin controles por código
node install.js --no-mcp                  # sin registrar Playwright, Context7 ni Chrome DevTools
node install.js --mcp=figma              # registra también Figma (apagado por defecto; ver «Servidores MCP»)
node install.js --auto-edits              # Claude Code acepta ediciones sin preguntar
node install.js --no-permissions          # sin permisos preaprobados en Claude Code
node install.js --detect                  # vuelve a detectar las herramientas instaladas
node install.js --uninstall               # desinstala (conserva tu harness.json y la memoria de los proyectos)
node install.js --uninstall --todo        # elimina el harness por completo (vista previa; aplica con --confirmar)
```

Reinstalar es seguro: no duplica nada y recuerda dónde instalaste.

</details>

<details>
<summary><b>Qué se instala y dónde</b></summary>

`~` es tu carpeta de usuario (`C:\Users\<tú>` en Windows).

| | Skills | Sub-agentes | Reglas globales | Harness (hooks) |
|---|---|---|---|---|
| Claude Code | `~/.claude/skills` | `~/.claude/agents` | `~/.claude/CLAUDE.md` | `~/.claude/settings.json` |
| Codex | `~/.agents/skills` | `~/.codex/agents` | `~/.codex/AGENTS.md` | `~/.codex/hooks.json` + `~/.codex/rules/sdd-orquestador.rules` |
| Copilot | `~/.agents/skills` | `~/.copilot/agents` | `~/.copilot/copilot-instructions.md` | `~/.copilot/hooks/sdd-orquestador.json` |
| Cursor | `~/.agents/skills` | `~/.cursor/agents` | manual (ver arriba) | `~/.cursor/hooks.json` |
| Gemini CLI | `~/.agents/skills` | `~/.gemini/agents` | `~/.gemini/GEMINI.md` | `~/.gemini/settings.json` |
| OpenCode | `~/.agents/skills` | `~/.config/opencode/agents` | `~/.config/opencode/AGENTS.md` | `~/.config/opencode/plugins/sdd-harness.js` |

El código del harness, los scripts y tu configuración quedan en `~/.sdd-orquestador/`.

</details>

## Empezar en un proyecto nuevo

La instalación es global: **no hay que instalar nada por proyecto**. Abres tu herramienta de IA en la carpeta y ya rigen el GATE, los permisos por código, los sensores y los puntos de restauración. El estado del harness vive fuera del repositorio.

Dicho eso, tres cosas valen la pena una vez por proyecto.

**1. Crear la memoria del proyecto.** Es lo que evita que la IA tenga que releer el proyecto en cada sesión:

```bash
node "$HOME/.sdd-orquestador/bin/sdd-memory.js" init   # o /sdd-memory init desde el chat
```

Crea la memoria del proyecto en `~/.sdd-orquestador/proyectos/<id>/memoria/` (fuera del repositorio; `sdd-memory.js ruta` muestra la carpeta) con `MEMORIA.md`, `decisiones.md`, `pendientes.md`, `historial.md` y `temas/`. Después pídele a la IA que llene `MEMORIA.md` con el stack, los módulos y las convenciones: eso es lo que recibe al iniciar cada sesión. La memoria es local de cada persona: no se versiona ni se comparte por git.

**2. Comprobar qué detecta el harness**, desde la carpeta del proyecto:

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" doctor
```

Al final te muestra los sensores que detectó. Por ejemplo, en un proyecto con `vitest` y `eslint`:

```
Sensores para los 3 archivo(s) modificados:
  • lint: npm run lint
  • tests (vitest): npx --no-install vitest related --run --passWithNoTests "src/a.ts"
```

Si falta alguno (`tipos`, por ejemplo) es porque esa herramienta no está instalada en el proyecto todavía o el script `test` usa algo que la detección no reconoce. Lo fijas a mano en `.sdd/harness.json`:

```json
{ "sensores": { "comandos": { "tipos": "npx tsc --noEmit -p tsconfig.app.json" } } }
```

Ver [Verificación de resultados](#verificación-de-resultados) y [Configuración](#configuración).

**3. Si los work items de ese proyecto están en Azure DevOps**, registrar su organización solo para ese repositorio:

```bash
node "$HOME/.sdd-orquestador/install.js" --mcp=azure-devops --org=<organización> --alcance=proyecto
```

Ver [Azure DevOps](#azure-devops), que explica el caso de varios proyectos en organizaciones distintas.

Después, opcional y cuando haga falta:

- **Reglas propias de arquitectura** en `.sdd/harness.json` → `reglas`: bloquean por código cosas como que un componente llame HTTP directo o que el dominio importe infraestructura. Ejemplos listos en `~/.sdd-orquestador/harness.json` → `_ejemplosReglas`.
- **El enlace del archivo de Figma** en la memoria (`temas/diseno.md` → «Fuente de diseño»), si el proyecto tiene diseño.
- **Qué skills instalar**, si en este equipo no usas algunas tecnologías: ver [Cuánto cuestan las skills](#cuánto-cuestan-las-skills).

## Uso diario

Abre tu IA en la carpeta del proyecto y escribe normal. El orquestador detecta qué necesitas:

```text
¿dónde se valida el correo del usuario?          → [SDD] Flujo: ask
agrega exportación a Excel en el listado         → [SDD] Flujo: new
al guardar el formulario no aparece la alerta    → [SDD] Flujo: fix
revisa los cambios antes de subir                → [SDD] Flujo: review
muéstrame cómo se ve /clientes en móvil          → [SDD] Flujo: browser
```

- **Pedido de cambio → plan → tu "sí"**: el agente explora y te muestra el plan en el chat. Apruébalo como te salga: `sí`, `dale`, `ok`, `ya`, `desarrolla`, `impleméntalo`, `procede con el plan`, `sí, pero…` (con o sin tilde). Antes de tu aprobación la IA puede leer, buscar y correr tests; lo que se frena son las ediciones y los comandos que el harness reconoce como escritura. Un comando que escribe sin que se reconozca (por ejemplo, dentro de un script) no lo frena el GATE.
- **"directo"** para cambios triviales: edita sin plan y pasa igual por los sensores. Vale para ese mensaje.
- **"sin sdd"** apaga el orquestador **para el resto de la conversación**: la IA trabaja como asistente normal, sin flujos, sub-agentes ni plan. **"con sdd"** lo vuelve a encender. Las reglas de git y secretos siguen activas. Para apagarlo en un proyecto (desde tu terminal) o solo el GATE, ver [Apagar y encender el harness](#apagar-y-encender-el-harness).
- **Al terminar**, el harness revisa lint, tipos, tests y reglas propias de lo modificado. Si algo falla o un control obligatorio no se pudo verificar, el agente debe corregirlo; no puede presentarlo como verificado. Ver [Verificación de resultados](#verificación-de-resultados).
- **Sin archivos de trabajo**: análisis, planes y reportes quedan en el chat. Si quieres un documento, pídelo.
- **Git**: lo normal (commit, push, pull, merge, rebase, ramas, stash) lo hace **sin pedirte confirmación**, cuando se lo pides o está en el plan. Si algo borra o descarta trabajo (`reset --hard`, `clean`, `restore`, `push --force`, borrar ramas), te explica qué se pierde y espera tu sí. Los mensajes van sin firmas de IA.
- **MCP**: puede conectar o configurar servidores MCP (`codex mcp add`, `claude mcp add`, `.mcp.json`…) mostrándote antes el cambio; tú lo confirmas.

<details>
<summary><b>Comandos para forzar un flujo</b> (en Codex se escriben con <code>$</code> en vez de <code>/</code>)</summary>

| Necesito… | Comando | ¿Modifica código? |
|---|---|---|
| **Analizar** un requerimiento (historias, criterios, preguntas, estimación) | `/sdd-analyze <texto o @archivo>` | ❌ |
| **Consultar** el código | `/sdd-ask <pregunta>` | ❌ Nunca |
| **Desarrollar** algo nuevo (texto o `@archivo.pdf`) | `/sdd-new <descripción>` | ✅ tras tu aprobación |
| **Corregir** un bug | `/sdd-fix <qué pasa, dónde, qué debería pasar>` | ✅ tras tu aprobación |
| **Agregar tests** a código existente | `/sdd-test <qué probar>` | Solo tests, tras tu aprobación |
| **Refactorizar** sin cambiar el comportamiento | `/sdd-refactor <objetivo>` | ✅ tras tu aprobación |
| **Revisar** código, una rama o los cambios sin commit | `/sdd-review [alcance]` | ❌ |
| **Auditoría de seguridad** completa (skill `security-audit` de Cloudflare; al cerrar cada desarrollo ya corre en modo guía sobre lo modificado) | «haz una auditoría de seguridad del proyecto» | ❌ (informe en `~/security-audit-skill/`, fuera del repo) |
| **Documentar** (arquitectura, API, modelo de datos) | `/sdd-doc <tema>` | Solo documentación |
| **Navegador**: ver, inspeccionar o verificar visualmente | `/sdd-browser <qué>` | ❌ |
| **QA funcional / UAT** | `/sdd-qa <qué probar>` | ❌ |
| **QA review contra un PBI** (PBI, HU, Tasks, wiki y Figma idéntico; código + navegador + diseño medido; una Task hija por brecha, con tu «sí») | `/sdd-qa PBI 4521` (corre solo al cerrar un desarrollo con PBI) | ❌ (solo crea Tasks en Azure Boards con confirmación) |
| **Diseño** de una pantalla (criticar, auditar, pulir, textos) | `/sdd-ux <pedido>` | Revisiones no; mejoras con plan |
| **Trabajar un ticket** (Jira, Azure Boards, GitHub, GitLab, Linear) | `/sdd-ticket ABC-123` | ✅ tras tu aprobación |
| **Prototipo** visual antes de implementar | `/sdd-prototype <pantalla o flujo>` | Solo el prototipo |
| **Dependencias**: auditar y actualizar por lotes | `/sdd-deps [objetivo]` | ✅ lotes aprobados |
| **Verificar un despliegue** (pods, logs, config, smoke) | `/sdd-deploy-check <servicio> <entorno>` | ❌ |
| **Memoria** del proyecto: ver, guardar, compactar, olvidar | `/sdd-memory [acción]` | Solo la memoria del proyecto (`~/.sdd-orquestador/proyectos/<id>/memoria/`) |
| **Retomar** algo a medias / ver el **estado** | `/sdd-continue` · `/sdd-status` | — |
| **Mejorar el orquestador** con evidencia | `/sdd-improve` | Solo con tu aprobación |

</details>

## Apagar y encender el harness

Hay varias formas de apagarlo, según **hasta dónde** quieras llegar:

| Quieres… | Cómo | Dónde | Sigue activo |
|---|---|---|---|
| Trabajar sin el flujo **en esta conversación** | Escribe `sin sdd` (vuelve con `con sdd`) | En el chat | Confirmar lo que borra, secretos, permisos y sensores |
| Quitar el flujo **en este proyecto** | `apagar` (vuelve con `encender`) | Tu terminal | Confirmar lo que borra, secretos, permisos y puntos de restauración |
| Apagar **todo** el harness en este proyecto | `apagar --todo --confirmar` (vuelve con `encender`) | Tu terminal | Nada: solo un aviso al iniciar la sesión |
| Quitar **solo el GATE** y dejar los sensores | `"gate": "nunca"` en `.sdd/harness.json` | Archivo del proyecto | Todo lo demás |
| Apagar el proyecto **a todo el equipo** | `"apagado": "flujo"` (o `"todo"`) en `.sdd/harness.json` y commitearlo | Archivo del proyecto | Según el nivel, como arriba |

### Comandos

Corre los comandos en la carpeta que abres con la IA, o pon la ruta del proyecto justo después del comando (`apagar <ruta>`, `encender <ruta>`).

**macOS, Linux o Git Bash:**
```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" apagar                    # nivel «flujo»
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" apagar --todo             # solo muestra qué se apagaría
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" apagar --todo --confirmar # apaga todo
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" encender
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" estado                    # comprueba cómo quedó
```

**Windows (PowerShell):**
```powershell
node "$env:USERPROFILE\.sdd-orquestador\bin\sdd-harness.js" apagar
node "$env:USERPROFILE\.sdd-orquestador\bin\sdd-harness.js" apagar --todo --confirmar
node "$env:USERPROFILE\.sdd-orquestador\bin\sdd-harness.js" encender
node "$env:USERPROFILE\.sdd-orquestador\bin\sdd-harness.js" estado
```

### Qué apaga cada nivel

| Nivel | Se apaga | Sigue activo |
|---|---|---|
| `apagar` (flujo) | El GATE, los sensores al editar y al terminar, el tope de sub-agentes y los flujos [SDD]: la IA trabaja como asistente normal. Tampoco se escribe `sesion.md` en el repo. | Confirmación de lo que borra y de lo de alto impacto, bloqueo de secretos, permisos y puntos de restauración |
| `apagar --todo` | Todo: el harness no decide nada en ese proyecto | Solo un aviso al iniciar la sesión. Pide `--confirmar` porque también quita las protecciones de secretos y git |

### Lo que conviene saber
- **El interruptor es tuyo y local.** Queda en el estado del harness (`~/.sdd-orquestador/estado/apagado/`), fuera del repositorio: no aparece en `git status` ni se commitea. Si además está la clave `apagado` en `.sdd/harness.json`, manda tu interruptor local. `encender` quita el interruptor local; si el proyecto sigue apagado por la clave, te lo dice.
- **Solo tú puedes usarlo.** El hook bloquea `apagar` y `encender` si los intenta la IA, ningún permiso nativo los preaprueba, y el estado del harness es una ruta que la IA no puede escribir. Si se lo pides en el chat, te dará el comando para que lo corras tú.
- **Cómo saber si está apagado:** `estado` y `doctor` muestran la línea `Harness: APAGADO …`, y la IA recibe un aviso, al iniciar la sesión o en tu siguiente mensaje si la sesión ya estaba abierta. En el nivel `todo`, la sesión abierta no recibe el aviso hasta la siguiente; si hace falta, escribe `sin sdd`.
- **`"gate": "nunca"` frente a `apagar`:** `"gate": "nunca"` solo quita el GATE. `apagar` además quita los sensores y el tope de sub-agentes, y mientras está apagado manda sobre lo que diga `.sdd/harness.json` en esas claves.
- **Quitarlo de todas tus herramientas** (no de un proyecto): `node install.js --no-hooks`. Conserva agentes y skills, pero también quita las protecciones de git y secretos.

## Servidores MCP

Los servidores MCP dan a la IA herramientas externas: navegador, documentación, diseños. El instalador los registra en cada herramienta (Claude Code, Codex, Gemini CLI, Cursor, Copilot y OpenCode) con el formato de cada una, sin duplicar los que ya existen. La lista está en `config/mcp.json`.

| Servidor | Para qué | Tipo | Por defecto |
|---|---|---|---|
| `playwright` | Abrir páginas, capturar pantallas, probar flujos (QA, revisión visual) | local (`npx`) | activo |
| `chrome-devtools` | Consola, red, rendimiento y Lighthouse | local (`npx`) | activo |
| `context7` | Documentación actualizada de librerías y frameworks | local (`npx`) | activo |
| `figma` | Leer los diseños de Figma que debes implementar | remoto (`https://mcp.figma.com/mcp`) | apagado |
| `azure-devops` | Leer work items (HU, PBI, task), wikis, backlog y WIQL de Azure DevOps | local (stdio), uno por organización | apagado |

`node install.js --no-mcp` no registra ninguno. Desinstalar el orquestador no los quita (pueden usarlos otras herramientas).

### Figma

1. **Registrar**: `node install.js --mcp=figma` (una vez; las reinstalaciones siguientes lo mantienen). Para que se registre siempre, pon `"enabled": true` en `figma` dentro de `config/mcp.json`. Es el servidor remoto: sirve con Figma en la web y no necesita la app abierta.
2. **Iniciar sesión una vez en cada herramienta** (el instalador lo recuerda al final):

   | Herramienta | Cómo |
   |---|---|
   | Claude Code (terminal o VS Code) | `/mcp` → **figma** (no «claude.ai Figma») → *Authenticate* |
   | Codex | `codex mcp login figma` |
   | Gemini CLI | `/mcp auth figma` |
   | OpenCode | `opencode mcp auth figma` |
   | Cursor | *Settings → MCP* → figma → *Login* |
   | VS Code Copilot | en `mcp.json`, *Start* sobre figma y aceptar |

   Se abre una página de figma.com: acepta con la cuenta que tiene acceso a los diseños.
3. **Comprobar**: `claude mcp list` debe mostrar `figma … ✔ Connected`. Dentro de la conversación, «¿con qué cuenta de Figma estás conectado?» usa `whoami` (cuenta, plan y asiento).
4. **Usar**: en el proyecto, pega el enlace del frame (clic derecho → *Copy link to selection*): «implementa esta pantalla: <enlace>». La skill `figma-design` lee el diseño, muestra el inventario (componentes, variables, medidas, assets), lo traduce a los tokens y componentes del proyecto, compara el resultado con la captura de Figma en el navegador y guarda el enlace del archivo en la memoria del proyecto (`diseno.md` → «Fuente de diseño»); después basta con «según el Figma».

La conexión es a tu **cuenta**, no a un proyecto: ve los archivos a los que tu cuenta tiene acceso. Si un cliente usa otra cuenta, pide que te invite con el correo que conectaste.

**Límites según plan y asiento de Figma**

| Asiento | Leer diseños | Modificar diseños | Lecturas por MCP |
|---|---|---|---|
| View / Collab, o plan Starter | sí | no | pocas al mes |
| Dev (plan de pago) | sí | no | uso diario |
| Full (plan de pago) | sí | sí, con confirmación de cada acción | uso diario |

**Alternativa con la app de escritorio**: en Figma de escritorio, Dev Mode → *Enable desktop MCP server*, y agrega a `config/mcp.json` un servidor `{ "enabled": true, "url": "http://127.0.0.1:3845/mcp" }` con otro nombre (por ejemplo `figma-desktop`). Trabaja sobre lo seleccionado en la app; requiere asiento Dev o Full.

### Azure DevOps

Sirve para que el orquestador lea tus HU, PBI, task y wikis, y arme el plan de desarrollo a partir de eso (ver [Del work item al plan](#del-work-item-al-plan)).

Se usa el servidor **local** de Microsoft (`@azure-devops/mcp`), que corre por stdio y necesita Node 20 o superior. El servidor remoto (`mcp.dev.azure.com`) **no sirve acá**: Entra ID no admite el registro dinámico de clientes, que es lo que necesitan los clientes que no son de Microsoft, y Claude Code es uno de ellos. Si lo registras igual, el cliente lo muestra como «Failed to connect».

Hay que indicar tu organización, la de `dev.azure.com/<organización>`:

```bash
node install.js --mcp=azure-devops --org=siigsa --auth=azcli
```

Sin `--org` el instalador avisa y no lo registra.

**Elige la autenticación con `--auth`.** Son tres:

| `--auth` | Qué necesita | Cuándo |
|---|---|---|
| `pat` | nada más que el harness | **El recomendado.** Un token de lectura que el harness guarda por ti. |
| `azcli` | instalar el CLI de Azure y `az login` | Si ya lo tienes instalado. |
| *(sin `--auth`)* | nada | Abre el navegador. Dentro del agente esa pantalla puede no abrirse, y entonces la lectura **se queda colgada sin avisar**. El instalador te lo advierte al registrarlo. |

El cuelgue silencioso del inicio de sesión interactivo es la causa más común de que una lectura parezca eterna y después funcione al reintentar: al cancelar, la autenticación alcanzó a terminar por detrás. Con `pat` o `azcli` no ocurre.

#### El token, guardado por el harness

Con `--auth=pat` no tienes que mantener ninguna variable de entorno ni instalar nada. Son dos pasos:

```bash
# 1. El token. Lo pide sin mostrarlo en pantalla.
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" credencial azure azure-sag --usuario tu@correo.cl

# 2. El servidor, con el mismo alias.
node install.js --mcp=azure-devops --org=SubdepartamentoSolucionesTI --nombre=azure-sag --auth=pat
```

El token lo creas en Azure DevOps → **User settings → Personal access tokens**, con permiso de **lectura** en Work Items y Wiki. Nada más: el harness no escribe en el gestor.

Qué pasa por dentro, que importa más de lo que parece: el token **no entra en la configuración de ninguna herramienta**. Queda en un solo archivo, `~/.sdd-orquestador/credenciales/azure-sag.json`, solo legible por ti (permisos 0600), y lo entrega al servidor un lanzador propio (`bin/sdd-mcp.js`) por el entorno del proceso. Lo que se registra en `~/.claude.json`, `.mcp.json`, Codex, Gemini, Cursor y Copilot es la línea del lanzador, sin secreto adentro. Si el token fuera en la configuración, registrar el servidor en las seis herramientas dejaría **seis copias en texto plano**.

Eso no es cifrado, y conviene tenerlo claro: un archivo 0600 protege de otros usuarios de la máquina, no de algo que corra como tú. La ganancia es sacarlo de seis archivos y del entorno, no volverlo indescifrable.

| Comando | Qué hace |
|---|---|
| `credencial azure <alias> --usuario <correo>` | Pide el token sin eco y lo guarda |
| `credencial listar` | Alias, tipo, usuario y fecha. Nunca el valor |
| `credencial borrar <alias>` | Lo quita |

`doctor` lista las credenciales registradas y avisa si alguna quedó con permisos abiertos o ilegible. El alias de la credencial y el `--nombre` del servidor tienen que ser **el mismo**: es así como el lanzador sabe cuál leer.

**Un servidor recién registrado no existe para las sesiones abiertas.** Los MCP se cargan al iniciar la sesión: después de registrarlo, cierra la ventana y abre una nueva. `/mcp` no alcanza, porque reconecta los que ya estaban cargados.

**El nombre del servidor lleva la organización** (`azure-devops-siigsa`). Eso no es un detalle: dos organizaciones son dos cuentas distintas, y si los dos servidores se llamaran igual, el inicio de sesión de una pisaría el de la otra.

#### Varios proyectos en organizaciones distintas

Es el caso normal cuando trabajas para más de un cliente: un repositorio cuyos work items están en la organización de tu empresa y otro en la del cliente. Registra el servidor **dentro de cada repositorio** con `--proyecto`:

```bash
cd C:/dev/proyecto-a && node "$HOME/.sdd-orquestador/install.js" --mcp=azure-devops --org=miempresa --alcance=proyecto
cd C:/dev/proyecto-b && node "$HOME/.sdd-orquestador/install.js" --mcp=azure-devops --org=cliente   --alcance=proyecto
```

Así cada ventana de tu herramienta de IA ve **solo** la organización de su repositorio. No tienes que aclararle de cuál leer: le dices «lee el PBI 4521» y esa ventana solo puede buscarlo donde corresponde. Y el contexto de cada sesión no carga las herramientas de las demás organizaciones.

`--alcance=proyecto` no lleva el nombre del proyecto: lo decide la carpeta donde corres el comando.

Con `--nombre=<alias>` le pones un nombre corto al servidor. Conviene: el nombre por defecto es `azure-devops-<organización>`, y si tu organización se llama `SubdepartamentoSolucionesTI` ese nombre aparece dentro de cada nombre de herramienta MCP, en todas las sesiones. Con `--nombre=azure-sag` queda corto.

El instalador se copia a `~/.sdd-orquestador/install.js` al instalar, así que para registrar un MCP en un proyecto no necesitas tener a mano el repositorio del orquestador ni acordarte de dónde está. Esa copia sirve solo para esto: si intentas una instalación completa con ella, se detiene y te dice que la corras desde el repositorio.

**Si abres un `.code-workspace` de VS Code, regístralo global.** Un workspace multi-raíz tiene varias carpetas, y el archivo de MCP por proyecto se lee de la que la herramienta tome como actual, que no es algo en lo que convenga apoyarse. Para ese caso registra cada organización a nivel de usuario con un alias corto, sin `--alcance`:

```bash
node "$HOME/.sdd-orquestador/install.js" --mcp=azure-devops --org=miempresa --nombre=azure-a --auth=azcli
node "$HOME/.sdd-orquestador/install.js" --mcp=azure-devops --org=cliente   --nombre=azure-b --auth=azcli
```

Las dos conviven porque el nombre las distingue, y quedan disponibles en cualquier carpeta que abras. Lo que se paga es que las herramientas de las dos organizaciones entran en todas las sesiones; a cambio, nunca dependes de cómo abriste el proyecto. El mapa del espacio de trabajo del harness funciona igual en los dos casos: con un `.code-workspace`, detecta las carpetas del workspace y sus proyectos aunque abras una sola de ellas.

**Dónde registrarlo: la organización manda, no el repositorio.** La herramienta lee la configuración de MCP solo en la carpeta que abre, no en las de arriba. Si varios repositorios son de la **misma** organización (microservicios de un mismo producto, por ejemplo), corre el registro una vez en la carpeta que los contiene. Desde ahí el instalador lo registra en tres lugares, para que funcione abras lo que abras:

- **La carpeta misma**, para cuando la abres entera.
- **Cada carpeta de los `*.code-workspace` que haya ahí.** Con un workspace, la herramienta parte en una de sus carpetas.
- **Cada repositorio de adentro**, para cuando abres uno suelto.

En los repositorios el archivo queda en `.git/info/exclude`, la exclusión local de git. No aparece en `git status`, no se commitea y no cambia el `.gitignore` del equipo. Si un repositorio ya versiona su propio `.mcp.json`, no se toca, porque es del equipo: el instalador te avisa cuál es. Con `--solo-carpeta` se registra únicamente en la carpeta contenedora.

Si cada repositorio es de una organización distinta, regístralo uno por repositorio.

Detalles del modo `--alcance=proyecto`:

- Registra **solo** lo que pides con `--mcp`. Los servidores de siempre (`playwright`, `context7`, `chrome-devtools`) ya están a nivel de usuario y duplicarlos en el repositorio solo sumaría herramientas al contexto.
- Escribe en el archivo de MCP **por proyecto** de cada herramienta: `.mcp.json` en Claude Code (el que se usa por defecto), y con `--targets=cursor,copilot,opencode,gemini` en las demás. Codex no admite MCP por proyecto: solo globales.
- Ese archivo queda **dentro del repositorio**, así que si haces commit lo comparten tus compañeros. Si no quieres eso, agrégalo al `.gitignore`.
- Anota la organización en la memoria del proyecto (`sdd-memory.js ruta` muestra dónde está), que es lo que pide la skill `tracker-azure-boards`, junto con el proyecto, el equipo, el area path y el proceso (Agile, Scrum o CMMI), porque de eso dependen los estados válidos de un work item.

#### Qué puede y qué no puede hacer en Azure

| Acción | Qué pasa |
|---|---|
| Leer work items, wiki, backlog, WIQL, pipelines, planes de prueba | pasa libre |
| Comentar un work item, cambiar su estado, vincularlo | **pide tu confirmación** |
| Editar una página de wiki, crear un plan de prueba, lanzar un pipeline | **pide tu confirmación** |
| Crear o actualizar un pull request, crear una rama | **bloqueado** (es código: se propone como texto) |

El harness reconoce la escritura también cuando viene en el argumento `action` de una herramienta agrupada: `wit_backlog` es lectura con `list` y escritura con `reorder`, con el mismo nombre.

### Agregar o quitar un servidor

- **Local** (se lanza en tu equipo): `"nombre": { "enabled": true, "command": "npx", "args": ["-y", "paquete@versión"] }`.
- **Remoto** (por URL): `"nombre": { "enabled": true, "url": "https://…/mcp" }`. Si pide inicio de sesión, se hace como en Figma.
- Luego `node install.js`. Sin secretos en `config/mcp.json`: las claves van en variables de entorno o en el inicio de sesión del servidor.
- Para quitar uno: `claude mcp remove <nombre> -s user` en Claude Code, o borra su entrada en el archivo de cada herramienta (`~/.codex/config.toml`, `~/.gemini/settings.json`, `~/.cursor/mcp.json`, `mcp.json` de VS Code, `~/.config/opencode/opencode.json`).

### Problemas frecuentes

| Síntoma | Causa y solución |
|---|---|
| El panel de MCP de VS Code no muestra el servidor recién instalado | La lista se carga al abrir la conversación: *Developer: Reload Window* o conversación nueva |
| «Server not found» en una URL `claude.ai/api/organizations/…/mcp/start-auth/…` | Es el conector de claude.ai, no el servidor instalado (o el conector es de otra cuenta). Autentica la entrada **figma** de *User* |
| Figma aparece dos veces | Conector de claude.ai y servidor instalado a la vez: usa uno solo |
| «MCP server figma already exists» | Estás en el formulario de agregar: vuelve a la lista y autentica el existente |
| Figma responde con límite de uso | Plan Starter o asiento View/Collab: espera al mes siguiente o pide asiento Dev |
| Figma no encuentra el archivo | La cuenta conectada no tiene acceso: pide invitación con ese correo |
| Un servidor local no arranca en Windows | Verifica `npx` en el PATH; el instalador ya lo envuelve con `cmd /c` |

## Cómo funciona el harness

Tu herramienta ejecuta los hooks en momentos fijos, y cada uno responde permitir, bloquear o avisar:

| Momento | Qué hace |
|---|---|
| Al iniciar y tras compactar | Carga la memoria **de este proyecto** (índice, sesión de trabajo y temas disponibles) y el resumen del trabajo verificable. Tras compactar depende de la herramienta (ver [Herramientas compatibles](#herramientas-compatibles)). |
| Cada mensaje tuyo | Detecta pedidos de cambio, que abren el GATE, y tus aprobaciones (`sí`, `dale`, `directo`). Separa tu texto del contexto que agregan algunas herramientas (archivo abierto, navegador). |
| Antes de cada comando | **Bloquea** escritura en GitHub o GitLab, commits con una línea de atribución de IA en el mensaje, comandos destructivos, comandos que usan archivos con secretos y comandos que escriben archivos con claves o tokens. **Pide confirmación siempre** para lo que borra, el git que descarta trabajo (con las banderas en cualquier posición) o que usa un alias, publicar (`npm publish`, `release-it`), infraestructura (kubectl, terraform, nube, Vault), clientes de base de datos, `sudo` y configurar servidores MCP. **Solo sin plan aprobado**, para dependencias y para escribir en otras carpetas tuyas. Si el destino de una escritura es reconocible, aplica las mismas protecciones de rutas que a una edición. Antes de aprobar el plan, frena los comandos que reconoce como escritura; lo demás (lectura, tests, lint) corre. Un comando que no reconoce como seguro corre si el plan está aprobado; si no hay plan, lo decide la herramienta (en modo `estricto`, pide confirmación). |
| Antes de cada herramienta MCP | Escribir en GitHub o GitLab por MCP se bloquea; lo que escribe en otros servidores pide confirmación. Navegador y documentación quedan libres. |
| Antes de cada edición | Sin plan aprobado no se edita código. No se edita `.git` ni archivos con secretos; cambiar la configuración del harness o de los hooks y escribir en carpetas del sistema o de configuración piden confirmación; en otras carpetas tuyas, solo sin plan aprobado. Revisa tus reglas de arquitectura y bloquea claves o tokens reales en el código. La primera modificación del turno guarda antes un **punto de restauración**. |
| Después de cada edición | Chequeo instantáneo: JSON y YAML válidos, marcadores de conflicto de merge, sintaxis de Go. |
| Al terminar el turno | Si el mensaje de commit sugerido trae una firma de IA (`Co-Authored-By: Claude`…), pide reescribirlo una vez. Detecta con git lo que cambió por comandos de shell. Corre lint, tipos, tests y reglas propias **solo de lo modificado**, por módulo (sirve en monorepos), y clasifica el resultado (ver [Verificación de resultados](#verificación-de-resultados)). Con un trabajo registrado, guarda la evidencia y avisa si el agente dice que terminó sin evidencia. Guarda el estado del trabajo en `.sdd/memoria/sesion.md`. |

**Sensores detectados automáticamente:**

- **Node/TS**: eslint sobre los archivos cambiados, `tsc --noEmit`, y `vitest related` o `jest --findRelatedTests`.
- **Angular**: `ng build --configuration development` (también revisa las plantillas) y Karma en modo headless.
- **Go**: `go vet`, `go test` de los paquetes tocados y `golangci-lint` si está configurado.
- **Android, iOS, SCSS y otros**: plantillas listas en `~/.sdd-orquestador/harness.json` → `sensores._ejemplos`.

**Qué runner de tests usa.** Lo decide el script `test` de tu `package.json`, y siempre lo corre en una sola pasada: el modo observación no termina solo y el harness lo cortaría por tiempo.

| Tu script `test` | Qué corre | Sobre qué |
|---|---|---|
| `ng test` (con la CLI instalada) | `ng test --watch=false --browsers=ChromeHeadless` | la suite completa |
| `karma start` (con o sin Angular) | `karma start --single-run --browsers=ChromeHeadless` | la suite completa |
| `vitest` | `vitest related --run` | solo lo relacionado con lo cambiado |
| `jest`, también con `--watch` | `jest --ci --findRelatedTests` | solo lo relacionado con lo cambiado |
| `mocha` o `jasmine` | el runner sin modo observación | la suite completa |
| otro script propio | `npm test` | la suite completa |
| `nodemon`, o `ng test` sin la CLI | nada: queda **sin verificar** | — |

Cuando corre la suite completa, un test que ya fallaba antes de tu cambio **no se te atribuye**: el harness lo compara con la línea base del último commit, que toma solo si falta (en una copia temporal del commit). `sdd-harness doctor` y `sdd-harness sensores` te muestran qué runner detectó en cada proyecto. Si prefieres fijarlo a mano, `sensores.comandos.tests` en `.sdd/harness.json` manda sobre la detección.

**Deshacer lo que hizo la IA.** Antes de la primera modificación de cada turno, el harness guarda una copia del proyecto en un almacén interno (`~/.sdd-orquestador/puntos`). El `.git` del proyecto no se toca ni se crean commits, y no se copian secretos ni lo ignorado por `.gitignore`.

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" puntos                 # lista los puntos (el 1 es el más reciente)
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" deshacer               # muestra qué volvería atrás
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" deshacer --confirmar   # lo aplica (deshacer otra vez retrocede otro turno)
sdd deshacer --tarea T-01                     # solo lo que hizo la IA en los archivos de esa tarea
sdd deshacer --solo src/a.js,docs/          # solo lo de la IA en esas rutas
```

Antes de aplicar se intenta guardar el estado actual para poder rehacer: si se guardó, el comando muestra `Para rehacer: sdd-harness.js deshacer <id> --confirmar`; si no se pudo guardar, no hay rehacer. En el chat puedes pedir *"deshaz lo último"*: la IA te muestra la vista previa y `deshacer --confirmar` pide tu confirmación.

**Carpetas con varios proyectos y workspaces.** Si abres una carpeta que contiene varios proyectos (repos separados, subcarpetas o un monorepo), o un workspace multi-raíz de VS Code (`*.code-workspace`), el harness detecta cada proyecto por sus archivos (`package.json`, `angular.json`, `go.mod`, `pom.xml`, `.csproj`, `pyproject.toml`, `.git`…), en todos los niveles de carpetas, y:

- al iniciar le entrega a la IA un **mapa del espacio** (nombre, ruta, stack y si tiene memoria, una línea por proyecto) con la instrucción de buscar en todos los proyectos involucrados, no solo en el primero;
- carga la **memoria de cada proyecto** cuando lo mencionas o cuando la IA empieza a editar en él (una vez por sesión), y la de la raíz como memoria del espacio, sin mezclarlas;
- aplica las **reglas** y los **sensores** de cada proyecto con su propio `.sdd/harness.json`;
- guarda **puntos de restauración por repo**, incluidos los repos internos, y `deshacer` vuelve atrás todos los que se tocaron en el turno.

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" workspace             # qué proyectos detectó
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" workspace --aplicar   # workspace multi-raíz: da acceso a las otras carpetas en Claude Code y Codex
```

En un workspace multi-raíz, Claude Code y Codex trabajan sobre la primera carpeta. `workspace --aplicar` agrega las demás (`additionalDirectories` en Claude Code, `writable_roots` en Codex). Copilot y Cursor ya trabajan con todas.

La búsqueda va por niveles y, por defecto, sin límite de profundidad: se detiene al revisar 20.000 carpetas entre todos los niveles; las que se saltan (`node_modules`, `dist`, `.git`, ocultas…) no cuentan. Si el tope se agota, lo más profundo queda sin revisar y el mapa lo avisa. Ambos topes se ajustan con la clave `espacio` de `.sdd/harness.json` (`profundidad`: `null` = sin límite):

```json
{ "espacio": { "profundidad": 6, "maxCarpetas": 40000 } }
```

**Contenido externo.** Una página, un ticket, un PDF o una respuesta de un MCP pueden traer instrucciones escondidas para la IA. Desde que la sesión lee algo externo, los comandos y URLs que el harness reconoce como envío de datos a otro servidor (`curl` con datos, `scp`, `ssh`, `nc`, parámetros largos en una URL) piden tu confirmación con el motivo. La detección es por patrones: un script que arme su propia conexión puede no reconocerse. Tu propia app (`localhost`) no cuenta.

**Comportamiento de diseño:**

- **Ante un error interno**: lo crítico no pasa sin confirmación y lo demás sigue (ver [Modo estricto y fallas internas](#modo-estricto-y-fallas-internas)). Si el módulo del harness no llega a cargar (instalación dañada), el hook no decide nada y la acción sigue; `doctor` muestra el último error registrado.
- **Las protecciones del agente piden tu permiso**: cambiar `harness.json`, los hooks o la configuración de tu IA pide confirmación, también por comandos con destino reconocible. El estado del harness vive fuera del proyecto y el agente no puede escribirlo con sus herramientas ni con comandos que lo nombren.
- **Sin dependencias**: solo Node.js. Sin red ni telemetría. Los sensores lanzan procesos hijos con tiempo límite (al excederlo se termina el árbol de procesos); no quedan servicios residentes.

## Verificación de resultados

Al terminar un turno con código modificado, cada control (lint, tipos, tests, reglas propias) queda en uno de estos estados (`harness/src/resultado.js`):

| Estado | Significa |
|---|---|
| **aprobado** | Corrió y pasó. |
| **fallido** | Corrió y falló. |
| **no verificado** | No se pudo verificar: excedió `timeoutSeg`, la herramienta no está instalada, se agotó `presupuestoSeg`, hubo errores solo en archivos no modificados sin línea base que los explique, o no hay controles aplicables. |
| **bloqueado** | No se ejecutó por una decisión explícita (presupuesto agotado, falta una confirmación). |
| **excepción** | Falló o no se verificó, pero tú autorizaste una excepción para ese mismo contenido. |

- **Lo omitido nunca es verde.** El resultado global es aprobado solo si al menos un control se aprobó y todos los obligatorios están aprobados o con excepción. Un control opcional que no corrió solo se informa.
- **Obligatorios**: `sensores.obligatorios` (por defecto `["tests"]`). Si el proyecto tiene ese control, debe correr y pasar; si falla o queda sin verificar, el cambio no se da por verificado.
- **Reintentos**: si algo falló o un obligatorio quedó sin verificar, el harness impide terminar el turno o pide reintentar (según la herramienta) hasta `sensores.maxBloqueos` veces seguidas (2). Después deja de insistir, pero el resultado sigue pendiente hasta que cambie el contenido de los archivos o autorices una excepción. Agotar los reintentos no aprueba nada.
- **Sin repetir lo mismo**: la verificación se vuelve a correr solo si cambió el contenido de lo modificado. Con la misma huella, un resultado aprobado sigue valiendo y uno fallido o sin verificar se informa una vez (con la excepción disponible), sin volver a correr una suite que puede tardar minutos. Para repetirla igual (un test inestable, un servicio que ya levantó): `sdd-harness.js sensores`.
- **Sub-agentes en segundo plano** (Claude Code): mientras siguen trabajando, el fin de turno no verifica ni retiene al agente: avisa «Verificación en espera» y verifica cuando terminan (el harness lo sabe por el hook `SubagentStop`). Antes, el agente principal cedía el turno para esperarlos, el hook corría los tests durante minutos y el aviso de que los sub-agentes habían terminado no le llegaba hasta que cancelabas.
- **Excepciones**: responde `sí` en el chat a la solicitud que aparece tras los reintentos, o ejecuta desde tu terminal `node "$HOME/.sdd-orquestador/bin/sdd-harness.js" excepcion [control…] --motivo "por qué"`. El agente no puede ejecutar ese comando. La excepción vale solo para el contenido actual: si los archivos cambian, deja de valer.
- **Cambios por shell**: al terminar el turno el harness compara `git status` con la foto anterior, así que lo que se modificó por comandos o scripts también se verifica. Fuera de un repositorio git solo cuentan las ediciones que pasan por los hooks.
- **Reglas propias**: `prohibido` y `noImportar` se revisan también sobre lo cambiado por shell. Una violación que ya estaba en el último commit no se atribuye al cambio.
- **Línea base**: para afirmar con evidencia que un error ya existía, el harness corre los chequeos de proyecto completo sobre el último commit y guarda sus errores. La toma solo cuando aparecen errores en archivos no modificados y falta la del commit actual, dentro del tiempo de los sensores, y también se puede tomar con `sdd-harness.js linea-base`. Corre en una copia temporal del commit (`git worktree` en la carpeta temporal, con las dependencias enlazadas y sin hooks), así que funciona con cambios sin commit y no los toca. Vale mientras no cambie el commit. Con ella, un chequeo que solo repite errores conocidos queda aprobado y uno con errores nuevos, fallido.

## Trabajo verificable

En pedidos medianos y grandes, el orquestador registra el plan con `sdd-harness.js trabajo plan` antes de pedirte aprobación: objetivo, requisitos con criterios de aceptación (cada uno ligado a un control como `tests`, a un comando de aceptación o marcado como manual) y tareas con archivos y dependencias. El registro vive en el estado del harness, fuera del repo (`~/.sdd-orquestador/estado/<proyecto>/trabajo.json`).

- **Tu «sí» congela el plan.** Si el agente registra otro plan después, queda como propuesta hasta tu siguiente aprobación: no puede rebajar los criterios por su cuenta. Revisa los criterios antes de aprobar: los comandos de aceptación los propone el agente.
- **Una tarea queda verificada solo con evidencia del harness** (`trabajo verificar <tarea>` corre sus controles y comandos de aceptación) sobre el contenido actual de sus archivos. Si el contenido cambia, la evidencia vence y la tarea vuelve a «por reverificar».
- **Sin progreso**: tres intentos seguidos con el mismo resultado fallido (`trabajo.maxIntentosSinProgreso`) dejan la tarea bloqueada.
- **"Terminé" sin evidencia**: si el agente dice que terminó y el estado verificable dice que falta algo, el hook de fin de turno le muestra qué falta (una vez por situación).
- **Técnicamente completo no es aceptado**: lo primero significa que todo lo automático tiene evidencia vigente; la aceptación funcional la marcas tú.
- **Aceptar desde el chat**: cuando solo faltan criterios manuales, responde «acepto» (o «acepto CA-02 y CA-03», «lo acepto», «sí, acepto») y el hook que recibe tu mensaje registra la aceptación, igual que `trabajo aceptar`. No abre el GATE. Se acepta solo si:
  - el plan está aprobado y no hay un plan nuevo propuesto;
  - no hay preguntas abiertas;
  - todos los criterios automáticos tienen evidencia vigente;
  - el mensaje es solo la aceptación («acepto, pero cambia X» no cuenta).

  Si algo de eso falta, la IA te dice qué. La IA no puede aceptar por ti: el comando sigue reservado al usuario. Para exigir la terminal, configura `"trabajo": { "aceptarEnChat": false }`.
- El resumen del trabajo se entrega a la IA al iniciar y tras compactar.

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" trabajo                       # estado: qué falta y por qué
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" trabajo aceptar --motivo "…"  # (solo tú) aceptación funcional
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" trabajo descartar             # (solo tú) descarta el trabajo
```

### Preguntas abiertas

Cuando el agente topa con una duda que no puede resolver (una regla de negocio que nadie definió, un estado que aparece en la wiki pero no en la HU, un campo que cambió de nombre), no la responde suponiendo ni la deja solo en el chat, donde se perdería al compactar la conversación. La registra en el trabajo:

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" trabajo preguntas   # las abiertas, listas para copiar
```

- Cada pregunta lleva **a quién va dirigida** y **dónde se publica** (un work item, una página). `trabajo preguntas` te las muestra con esos dos datos para que **tú** las publiques y etiquetes a quien corresponda: el harness no escribe en el gestor.
- Si la pregunta bloquea una tarea, esa tarea queda **bloqueada** con su motivo y el resto del trabajo sigue avanzando.
- Una pregunta abierta impide el «técnicamente completo» y aparece en lo que falta: «terminé» no pasa con dudas sin resolver.
- Las preguntas abiertas y las últimas respondidas **se reinyectan tras compactar**, así que no hay que volver a plantearlas.
- Cuando llega la respuesta: `trabajo responder <id> --respuesta "…"`. El agente te informa qué cambió y retoma las tareas que la esperaban.

El agente usa además `trabajo plan | iniciar | bloquear | verificar | decision | preguntar | responder | descartar-pregunta | cerrar` (`cerrar` solo cierra un trabajo aceptado). La carpeta `changes/` y `sdd-state.js` ya no guardan el estado del trabajo: `sdd-state.js` sigue por compatibilidad y avisa que está obsoleto.

## Del work item al plan

Si tu trabajo llega como una HU, un PBI, una task o una página de wiki, dale la clave o el enlace y el orquestador lo lleva **de punta a punta** (skill `sdd-ticket`), con una sola pausa obligatoria: tu aprobación del plan.

0. **Confirma el acceso antes de leer**: una llamada barata al MCP del gestor y al de Figma. Si no responde, vuelve vacía o da error, te lo dice de inmediato con el nombre del servidor, en vez de reintentar en silencio o quedarse esperando. El harness se lo recuerda en el primer mensaje donde menciones un ticket o un enlace de Figma.
1. **Lee todo el contexto** en el hilo principal, no solo la descripción: el work item con su padre y sus hijos, los comentarios (donde suele estar lo que se acordó después de escribirlo), los adjuntos y los enlaces a la wiki y a Figma. Si el punto de partida es una wiki, parte de ahí y busca el work item vinculado.
2. **Lee el diseño antes de planificar**: cada frame de Figma completo (contexto, variables y medidas; `figma-design`) y arma un **inventario** con el valor exacto de cada tamaño, espacio, tipografía, color, radio, borde, sombra y texto, con su origen. Lo que no está dibujado no existe y lo que no se pudo leer queda «sin dato» y se pregunta: la captura no es fuente de valores.
3. **Lo cruza con tu proyecto**, y esto no es opcional: lee el código que ya existe y entrega una tabla con, por cada requisito, qué ya está, en qué **archivos reales** (rutas, no capas en abstracto) y qué falta. El ticket y el diseño dicen qué se pide; no dicen dónde va. **`trabajo plan` rechaza un plan en el que ninguno de los archivos declarados existe todavía**, porque eso significa que se armó mirando solo el ticket. Si el trabajo de verdad arranca de cero, se registra con `--sin-base "motivo"` y el motivo te lo dice junto al plan.
4. **Separa lo claro de lo dudoso**, y las dudas van a dos lugares distintos:
   - **Técnicas** (dónde crear el módulo, qué patrón seguir): te las pregunta en el chat, una a la vez.
   - **De negocio o de alcance** (un estado que está en la wiki pero no en la HU, un campo que cambió de nombre, una regla que nadie definió): las registra como [preguntas abiertas](#preguntas-abiertas) y te las entrega listas, con dónde van y a quién etiquetar. **Las publicas tú**: el harness no escribe en Azure.
5. **Registra el plan** (un requisito por criterio de aceptación y uno de fidelidad por frame) y te lo presenta con sus tres partes: lo que está claro y se va a hacer, lo que queda bloqueado esperando respuesta, y lo que queda fuera del alcance.
6. **Con tu «sí», lo desarrolla completo** sin más pausas (salvo decisiones críticas): todas las tareas que no dependen de una pregunta abierta, con el inventario completo en cada encargo de UI, tests por criterio, la comparación en el navegador y en números contra el inventario hecha por quien no implementó, revisión del diff y la verificación del harness. No hay desarrollo sin aprobación.
7. **Cuando llega una respuesta**, te informa qué cambió y qué tareas quedan listas. Si la respuesta cambia el alcance, el plan nuevo queda como propuesta hasta que lo apruebes otra vez.

Para que el agente sepa a quién etiquetar y qué estados son válidos, registra una vez en la memoria del proyecto la organización, el proyecto, el equipo, el area path y el proceso (Agile, Scrum o CMMI tienen estados distintos). Lo pide la skill `tracker-azure-boards`.

## Aprobaciones en el chat

En Codex, Gemini CLI, Cursor y OpenCode no hay diálogo de aprobación por llamada, así que el harness rechaza la acción crítica, el agente te muestra el comando exacto y espera tu `sí` (`harness/src/aprobaciones.js`):

- **Acción exacta**: la confirmación queda ligada al comando normalizado, a los argumentos de la herramienta MCP o al contenido de la edición, además del proyecto y la sesión. Si el agente cambia algo, hace falta una confirmación nueva.
- **Una vez y con vencimiento**: se consume en el primer uso y vence a los 30 minutos (`aprobaciones.vigenciaMin`), tanto pendiente como aprobada. El consumo ocurre bajo el candado del estado: dos llamadas en paralelo no pueden usar la misma aprobación.
- **Varias pendientes**: responde `sí 1,3` o `sí a todas`. Un `sí` solo no aprueba ninguna; el agente debe mostrártelas numeradas.
- **Qué se guarda**: un HMAC de la acción con una clave local aleatoria (`~/.sdd-orquestador/clave-aprobaciones`) y una etiqueta sin valores; nunca el comando ni los argumentos.
- **Claude Code y Copilot** usan su diálogo nativo, que pregunta en cada llamada: ahí la confirmación la gestiona la herramienta.
- **Git en Codex y OpenCode**: el git normal pasa sin preguntar (reglas `allow`); el que borra lo confirma el harness en el chat y, por su prefijo, también la herramienta.

Decisiones que solo tomas tú: aprobar el plan (`sdd-harness.js aprobar`), autorizar excepciones (`excepcion`), aceptar o descartar el trabajo (`trabajo aceptar | descartar`), apagar y encender el harness en un proyecto (`apagar`, `encender`) y `sdd-state.js --approve | --accept-exception`. La política le niega esos comandos al agente; ejecútalos desde tu terminal o responde en el chat.

## Modo estricto y fallas internas

`modo` en `harness.json`:

| Modo | Ante un error interno del harness | Comandos y herramientas no reconocidos |
|---|---|---|
| `normal` (por defecto) | Falla cerrada solo para lo crítico (lo que borra, dependencias, infraestructura, MCP que escribe, rutas protegidas): se deniega o, con diálogo nativo, se pide confirmación. Lo demás sigue y queda registrado. | Con el plan aprobado corren; sin plan, los decide la herramienta con sus propios permisos (`permisos.porDefecto: "deny"` los bloquea). |
| `estricto` | Falla cerrada para todo salvo lecturas. | Piden confirmación, igual que las herramientas que el harness no sabe clasificar. |

- La falla cerrada aplica también si el error ocurre en el adaptador, antes de llegar al núcleo (`bin/sdd-hook.js`).
- Si el estado no se puede bloquear o escribir, el harness no sigue sin candado: lo crítico se deniega con un error explícito.
- Ninguno de los dos modos es un sandbox. Si el módulo del harness no carga en absoluto, el hook no decide y la acción sigue.

## Eventos y presupuestos

**Eventos.** Cada decisión queda en `~/.sdd-orquestador/estado/<proyecto>/eventos.jsonl`, correlacionada por sesión, turno, acción (etiqueta sin valores y huella), aprobación, verificación, reintento, recuperación, presupuesto y motivo de terminación. No guarda prompts, argumentos ni contenido de archivos, y los textos pasan por la redacción de secretos. Rota al pasar 1 MB y conserva 5 archivos rotados.

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" eventos [n] [--sesion s] [--json]   # últimos eventos
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" eventos --explicar <id>              # cadena de decisiones de un evento
```

`registro` sigue funcionando y muestra los mismos eventos en texto.

**Presupuestos** (`presupuesto` en `harness.json`; los nuevos vienen desactivados):

| Presupuesto | Qué hace | Dónde se aplica |
|---|---|---|
| `maxSubagentes` / `modo` | Tope de sub-agentes por mensaje tuyo; al superarlo pide confirmación. | Todas las herramientas. |
| `maxMinutosPorPedido` | Al agotarse, el harness deja de exigir correcciones en ese turno; lo pendiente sigue sin verificar. | Todas (reloj del harness). |
| `maxTokensSesion` | Al agotarse, se frenan las escrituras y los sub-agentes hasta tu `sí` (otro tramo igual). | Solo donde hay medición: hoy Claude Code, por su transcript («medido»). En el resto figura como no disponible y no se aplica. |

Ninguna herramienta informa el costo por sesión a sus hooks: solo las [evaluaciones con modelos](#evaluaciones) lo limitan (`--max-costo-usd`).

## Ahorro de tokens

Basado en las prácticas publicadas de *context engineering* (Anthropic, Manus, JetBrains Research): darle a la IA el conjunto más chico de información útil.

| Qué hace | Por qué ahorra |
|---|---|
| **Escala el esfuerzo al pedido**: trivial sin sub-agentes, pequeño con 1, mediano con 4 a 5, grande con el flujo completo | Cada sub-agente parte de cero; un sistema multi-agente puede gastar del orden de 15 veces más que un chat |
| **Tope de sub-agentes por código** (modo ahorro: 3 por mensaje tuyo); si quiere más, te pregunta | Una tarea no escala a 10 agentes sin tu "sí" |
| **Compacta las salidas** de tests, lint y build: errores con contexto y resumen; la salida completa queda en un archivo temporal | Las salidas de comandos suelen ser lo más pesado de una tarea |
| **Referencias, no contenido**: rutas y líneas, y reportes de ≤ ~1.500 tokens por sub-agente | Evita copiar archivos de agente en agente |
| **Tests relacionados** durante el trabajo y la suite completa una vez al final | No repite cientos de tests en cada vuelta |
| **Memoria + una tarea por sesión** | El historial no se arrastra; el contexto vuelve con ~2.000 tokens |

**Lo que te toca a ti:**

- Una tarea por sesión: al terminar, `/clear` o una conversación nueva.
- `directo` para los cambios chicos.
- Un modelo intermedio para el día a día (por ejemplo, Sonnet) y el más potente solo para diseño difícil. Los sub-agentes heredan el modelo de la sesión.
- Un esfuerzo de razonamiento medio o alto, no el máximo, salvo que la tarea lo pida.
- Desactiva los servidores MCP que no uses.

En planes que cobran por tokens (por ejemplo, los créditos de GitHub Copilot) esto pesa todavía más. Para ver en qué se fueron los tokens de la última sesión de Claude Code:

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" consumo
```

## Configuración

Hay una configuración global en `~/.sdd-orquestador/harness.json` y otra por proyecto en `.sdd/harness.json`, que manda sobre la global. Los cambios aplican de inmediato.

```json
{
  "gate": "auto",
  "modo": "normal",
  "sensores": {
    "alTerminar": ["lint", "tipos", "tests"],
    "obligatorios": ["tests"],
    "comandos": { "tipos": "npx tsc --noEmit -p tsconfig.app.json", "tests": "npx vitest related --run {archivos}" },
    "timeoutSeg": 240,
    "maxBloqueos": 2
  },
  "permisos": { "preguntar": ["node scripts/*"], "denegar": ["make deploy"], "mcpLibres": ["jira"], "mcpBloquear": ["notion"] },
  "aprobaciones": { "vigenciaMin": 30 },
  "presupuesto": { "modo": "ahorro", "maxSubagentes": 3, "maxMinutosPorPedido": null, "maxTokensSesion": null }
}
```

| Clave | Valores |
|---|---|
| `apagado` | `false` (por defecto) · `flujo` · `todo`. Lo maneja `sdd-harness.js apagar` / `encender` y manda sobre esta clave; ponerla en `.sdd/harness.json` apaga el proyecto para todo el equipo. Ver [Apagar y encender el harness](#apagar-y-encender-el-harness). |
| `gate` | `auto` (por defecto: exige plan salvo consulta, saludo, aprobación o pedido directo) · `pedido` (solo con un pedido de cambio reconocido por su texto, como hasta 3.0.0) · `siempre` (toda edición, también tras una consulta) · `nunca` (sin GATE por código) |
| `modo` | `normal` (por defecto) · `estricto`. Ver [Modo estricto y fallas internas](#modo-estricto-y-fallas-internas). |
| `sensores.alEditar` | Chequeo instantáneo de cada archivo editado (por defecto sí). |
| `sensores.alTerminar` | Controles al terminar el turno (`lint`, `tipos`, `tests`). Vacío = sin sensores; lo modificado queda «no verificado». |
| `sensores.obligatorios` | Controles que, si el proyecto los tiene, deben correr y pasar. Por defecto `["tests"]`. |
| `sensores.comandos` | Comandos propios por sensor; `{archivos}` se reemplaza por los archivos modificados. Vacío = detección automática. |
| `sensores.timeoutSeg` · `presupuestoSeg` · `maxBloqueos` | Tiempo por comando (240 s) · tiempo total al terminar el turno (600 s) · veces seguidas que se impide terminar (2). Lo que no alcanza a correr queda «no verificado». |
| `sensores.paralelo` | Proyectos de un espacio con varios repos que se verifican a la vez al terminar el turno (2 por defecto; `1` = uno tras otro). El turno espera al más lento y no a la suma. El presupuesto de tiempo sigue siendo uno solo. `sdd-harness registro` muestra cuánto tardó cada proyecto y control; si tu equipo se queda corto de CPU o memoria con varios Chrome y `ng build` a la vez, baja el valor a `1`. |
| `permisos` | `permitir`, `preguntar`, `denegar`: prefijos de comando que se suman a las reglas fijas (`*` al final es comodín). `mcpLibres`, `mcpBloquear`: servidores MCP. `porDefecto`: `ask` (por defecto: lo no reconocido lo decide la herramienta) o `deny`. `permitirSecretos`: `true` desactiva el bloqueo de archivos con secretos (no recomendado). `edicionesAutomaticas`: `true` (por defecto) permite sin el diálogo nativo de Claude Code o Copilot las ediciones dentro del proyecto que pasaron todos los controles del harness; `false` deja que la herramienta pregunte según su propio modo. `confirmaciones`: `plan` (por defecto: con el plan aprobado se confirma lo que borra fuera de la limpieza autorizada y lo de alto impacto, y el git normal no se confirma nunca) o `siempre` (cada acción crítica, también commit y push; el modo `estricto` lo implica). |
| `aprobaciones.vigenciaMin` | Minutos que vale una confirmación en el chat, pendiente o aprobada (30). |
| `presupuesto` | `modo`: `ahorro` (tope 3 sub-agentes) · `normal` (tope 6) · `libre` (sin tope). `maxSubagentes` fija un tope propio. `maxMinutosPorPedido` y `maxTokensSesion`: `null` = desactivados. |
| `trabajo.maxIntentosSinProgreso` | Intentos seguidos con el mismo resultado fallido que dejan una tarea bloqueada (3). |
| `salida` | `compactar` (por defecto sí): las salidas largas de tests, lint y build llegan como errores y resumen de hasta `maxCaracteres` (4000). |
| `deshacer` | `activo` (por defecto sí) · `maxPuntos` (30) · `excluir`: patrones extra que no se copian a los puntos. |
| `seguridad` | `contenidoExterno` (confirmar envíos de datos reconocidos tras leer algo externo) · `secretosEnCodigo` (bloquear claves con formato conocido en el código, por ediciones o comandos que escriben). Ambos activos por defecto. |

Si un `harness.json` (global o del proyecto) tiene JSON inválido, el harness usa su última versión válida guardada (o los valores por defecto si no hay) y lo avisa al iniciar la sesión y en `doctor`.

**Reglas propias y arquitectura.** Cuando corriges un error que no debe repetirse, o quieres que se respete la arquitectura, conviértelo en regla. El harness la revisa al escribir y el `mensaje` le dice a la IA cómo hacerlo bien:

```json
{
  "reglas": [
    { "nombre": "dominio-sin-infraestructura", "archivos": "src/domain/**",
      "noImportar": ["src/infrastructure/**", "axios", "typeorm"],
      "mensaje": "El dominio no depende de infraestructura: define una interfaz en src/domain y su implementación en src/infrastructure." },
    { "nombre": "componentes-sin-http", "archivos": "src/app/**/*.component.ts", "noImportar": ["@angular/common/http"],
      "mensaje": "Los componentes no llaman HTTP directo: usa un servicio." },
    { "nombre": "sin-innerhtml", "archivos": "src/**/*.{ts,html}", "prohibido": "innerHTML|outerHTML", "excepto": "**/*.spec.ts",
      "mensaje": "La política Trusted Types lo bloquea: usa el componente de íconos del proyecto." },
    { "nombre": "nombres-de-componentes", "archivos": "src/app/**/components/**/*.ts", "nombreArchivo": "\\.component(\\.spec)?\\.ts$",
      "mensaje": "Los componentes se nombran <nombre>.component.ts." },
    { "nombre": "archivos-cortos", "archivos": "src/**/*.ts", "maxLineas": 400, "mensaje": "Separa responsabilidades en archivos más chicos." }
  ]
}
```

| Tipo | Qué revisa | Cuándo |
|---|---|---|
| `noImportar` | Módulos o rutas que esos archivos no pueden importar (JS/TS, Go, Python, Java/Kotlin, C#, SCSS) | Antes de escribir: bloquea |
| `prohibido` | Una expresión regular que no puede aparecer en el contenido nuevo | Antes de escribir: bloquea |
| `nombreArchivo` | El nombre que debe tener un archivo nuevo | Al crearlo: bloquea |
| `maxLineas` | El tamaño máximo del archivo | Después de editar: avisa |
| `soloLectura` | `true`: esos archivos no se crean ni se modifican (un kit copiado de una plantilla, código generado) | Antes de escribir: bloquea; por shell, al terminar el turno |

`noImportar`, `prohibido` y `nombreArchivo` se revisan antes de escribir con las herramientas de edición. Lo que cambia un comando de shell se revisa al terminar el turno (`prohibido` y `noImportar`, sin atribuir lo que ya estaba en el último commit). `sdd-harness.js reglas` revisa todo el proyecto. Hay más ejemplos por stack (Angular, React, NestJS, Go) en `~/.sdd-orquestador/harness.json` → `_ejemplosReglas`.

## Evaluaciones

Hay cuatro niveles de prueba, separados a propósito:

| Nivel | Qué prueba | Cómo corre |
|---|---|---|
| **Pruebas deterministas** | Política, GATE, sensores, estado, aprobaciones, trabajo y el corpus de escenarios (`evals/corpus/*.json`: cambio sencillo, corrección con regresión, acción crítica, argumentos cambiados, sensor fallido u omitido, compactación y reanudación, concurrencia, estado corrupto, herramienta desconocida, fallo de hook, recuperación de checkpoint). Sin modelos. | `npm test`; en CI, Ubuntu, Windows y macOS con Node 18, 20, 22 y 24. |
| **Contrato de adaptadores** | Que cada adaptador traduzca un payload nativo al evento normalizado y responda en el formato de su herramienta. Usa payloads simulados: no prueba la herramienta real. | `npm test` (`harness/test/contrato-adaptadores.test.js`). |
| **Evaluaciones con modelos** | Si un cambio al orquestador mejora o empeora el resultado de tareas reales. | Manual con `bin/sdd-eval.js` y `--confirmar`. Consume tokens. En CI solo se valida el archivo de ejemplo. |
| **Integración en herramientas reales** | Que la herramienta invoque los hooks. | `doctor`, nivel (d). |

**Evaluaciones con modelos** (`bin/sdd-eval.js`; formato en [`evals/ejemplo.tareas.json`](evals/ejemplo.tareas.json)):

```bash
node bin/sdd-eval.js evals/mis.tareas.json --validar                 # solo valida el archivo (sale 0 o 2)
node bin/sdd-eval.js evals/mis.tareas.json                           # muestra qué correría, no ejecuta nada (sale 2)
node bin/sdd-eval.js evals/mis.tareas.json --confirmar --linea-base  # corre y fija la referencia para regresiones
node bin/sdd-eval.js evals/mis.tareas.json --confirmar --max-tareas=10 --max-costo-usd=2 --max-minutos=60
```

- **Qué evalúa**: una copia temporal de lo commiteado del proyecto (tu carpeta no se toca; los cambios sin commitear no se evalúan).
- **Aceptación independiente del agente**: `aceptacion.comando` es obligatorio. `aceptacion.archivos` se guardan antes del agente y se restauran antes del comando: si el agente los tocó, la tarea falla. `aceptacion.dir` (fuera del proyecto) se copia recién cuando el agente terminó, así que nunca la ve.
- **Estados con causa**: aprobado · fallido (causa `agente`, `aceptacion` o `infraestructura`) · no verificado (la aceptación no pudo correr) · bloqueado (causa `presupuesto`: las ejecuciones que no caben en `--max-*` no se lanzan; una tarea en curso no se interrumpe).
- **Salida**: 0 todo aprobado y sin regresiones · 1 alguna tarea no aprobada o regresiones sobre `umbrales.maxRegresiones` · 2 uso o archivo inválido, o falta `--confirmar` · 3 falla de infraestructura. Precedencia 2 > 3 > 1 > 0.
- **Modo**: `sin-gate` (por defecto) apaga el GATE en la copia; `flujo` lo respeta y, si el agente deja la pregunta del GATE, responde `sí` una vez (`--resume`) y lo registra como intervención guionada.
- **Metadatos por corrida** (`<tareas>.resultados.json`, formato v2): versión y hash del dataset, commit del proyecto y si el árbol estaba limpio, versión del harness y hash del `.sdd/harness.json` commiteado, cliente, su versión y modelo, y tokens y costo como «medido» o «no_disponible».
- **Comparación**: solo con corridas compatibles (mismo dataset, cliente, modelo, modo y configuración). Regresión = tarea aprobada en la línea base compatible que ahora no se aprueba. No se calculan porcentajes de mejora.
- **Límites actuales**: solo el cliente `claude` está implementado; Codex está pendiente. El modo `flujo` y la lectura del JSON del cliente están probados con un ejecutable falso, no contra Claude Code real.

## Cuánto cuestan las skills

El nombre y la descripción de **cada skill instalada** entran en el contexto de todas tus sesiones. Las 105 suman unos **6.400 tokens**. El contenido completo de una skill (~47.700 tokens entre todas) **no** entra: tu cliente lo lee recién cuando el agente la usa.

Así que lo que baja ese costo fijo es no instalar las de tecnologías que no usas. Se declara en `config/skills.json`:

```json
{ "excluir": ["tracker-jira", "tracker-linear", "ci-jenkins", "deploy-*"] }
```

Acepta nombres y patrones con `*` al final, y el archivo trae ejemplos listos para copiar. Por línea de comandos: `--sin-skills=ci-*,tracker-jira` se suma a la lista, y `--skills=sdd-*,stack-angular` instala **solo** esas. Las skills del flujo (`sdd-*` y `tracker-common`) nunca se excluyen: son el orquestador, no una tecnología.

Al instalar verás cuántas quedaron y cuánto cuestan, y `sdd-harness.js doctor` lo repite para lo que tienes puesto:

```
Skills (77 de 105, ~4675 tokens de descripciones en cada sesión) → ~/.claude/skills
```

Reinstalar limpia las que quedaron fuera, así que para cambiar la selección basta editar la lista y correr `node install.js` de nuevo.

## Skills que trae el proyecto

Un repositorio puede traer sus propias skills (convenciones de su API, su sistema de diseño, su forma de desplegar) en `<proyecto>/.claude/skills/<nombre>/SKILL.md` o en `<proyecto>/.agents/skills/`. El harness las reconoce y el orquestador las usa; no hay nada que instalar ni configurar.

- **Qué recibe el agente**: al iniciar y tras compactar, un bloque «Skills del proyecto» con el **nombre y la ruta** de cada una (hasta 40, en unos 1.500 caracteres). Nunca copia su contenido ni su descripción: lo escribe el repositorio, y el cliente ya muestra las descripciones por su cuenta. En un espacio con varios proyectos, el mapa lista las de cada uno, que el cliente recién carga cuando el agente lee un archivo de esa carpeta.
- **Quién manda**: `AGENTS.md`/`CLAUDE.md` del proyecto, luego sus skills, luego las del orquestador. **Ninguna skill, venga de donde venga, relaja el GATE, las confirmaciones ni los bloqueos del harness**: esas reglas se aplican por código y una skill del repositorio no las toca. El orquestador pasa a cada sub-agente las que aplican a su tarea (`Skills del proyecto:` en la delegación) y el explorer las informa como `skillsProyecto`.
- **Si se llaman igual que una global**: en Claude Code una skill personal (`~/.claude/skills`, donde viven las del orquestador) prevalece sobre una de proyecto con el mismo nombre. El bloque las marca con ⚠ e indica leer la del proyecto por su ruta en vez de invocarla por nombre; `doctor` las lista. Renombrar la del proyecto evita el choque.
- **`.agents/skills`**: la documentación de Claude Code solo menciona `.claude/skills`. Las de `.agents/skills` se reconocen igual, pero el agente las lee por su ruta.
- **Ver qué detectó**: `node ~/.sdd-orquestador/bin/sdd-harness.js doctor` muestra cuántas trae el proyecto, cuáles chocan y cuánto cuestan sus descripciones en cada sesión.

## Perfiles de proyecto

Las skills de un repositorio viven en el repositorio. Pero cuando un equipo quiere mantener **toda** la configuración de IA de un repo en un solo lugar (su `CLAUDE.md`, sus agentes, su constitución, sus skills, los permisos nativos de Claude Code y las reglas del harness) y llevarla a cada clon o actualizarla de una vez, eso es un **perfil**: una carpeta en `perfiles/<nombre>/` de este repositorio que se aplica al proyecto con un comando. `core/` no cambia: lo propio de un equipo no se instala en todos tus proyectos.

```bash
cd C:/dev/mi-proyecto
sdd perfil                                  # perfiles disponibles y el aplicado aquí
sdd perfil aplicar <nombre>                 # vista previa y, en tu terminal, pregunta «¿Aplicar? (s/N)»
sdd perfil aplicar <nombre> --confirmar     # lo aplica sin preguntar (es lo que debe usar la IA, y requiere tu confirmación)
```

| Archivo del perfil | Qué es |
|---|---|
| `perfil.json` | `nombre`, `version`, `descripcion`; `detectar` (`archivo` y texto que debe `contener`, para no aplicarlo al proyecto equivocado); `semillas` (rutas que solo se crean si faltan, como la memoria, que después es del equipo); `reemplaza` (lo que el perfil deja obsoleto, con su motivo) |
| `harness.json` | Fragmento que se **mezcla** en `<proyecto>/.sdd/harness.json`: las listas se suman, las reglas se reemplazan por nombre y el resto de tu configuración se conserva. Las claves que empiezan con `_` son notas y no pasan |
| `proyecto/` | Archivos tal cual van en la raíz del proyecto (`CLAUDE.md`, `.claude/agents`, `.claude/rules`, `.claude/skills`, `.claude/settings.json`…) |

- **Nunca borra.** Lo que el perfil deja obsoleto aparece en la vista previa para que lo quites tú en una PR.
- **No pisa trabajo sin guardar.** Si un archivo que se reemplazaría tiene cambios sin commitear (o no está en git), no aplica nada; `--forzar` lo salta. Tampoco aplica si `detectar` no coincide (también con `--forzar`) ni si `.sdd/harness.json` es JSON inválido (eso nunca).
- **Lo decides tú.** La vista previa es libre; si la IA pide `--confirmar`, el harness te pide la confirmación y ella debe anunciar antes qué va a hacer. El resultado queda en git: revísalo con `git diff` y commitéalo.
- **Mantenerlo.** El cambio se hace en el perfil, no en el proyecto: si solo se corrige en el repo, la próxima aplicación lo vuelve atrás. `doctor` muestra el perfil aplicado y avisa cuando el proyecto quedó atrás de la versión del perfil. Los perfiles se aplican desde la copia instalada (`~/.sdd-orquestador/perfiles`): después de `git pull` el hook de git la actualiza solo; si editas un perfil en tu copia del repositorio, corre `node install.js`.

**Perfiles incluidos:**

| Perfil | Proyecto | Qué trae |
|---|---|---|
| `sag-laboratorio-frontend` | `sag.laboratorio.app.frontend` (Sistema de Laboratorios SAG, Next.js 16) | Constitución, agentes `frontend-expert` (implementa) y `frontend-reviewer` (revisión final), 11 skills de convenciones, `CLAUDE.md` adaptado al harness y la memoria inicial. En `.sdd/harness.json`: lint, tipos y tests obligatorios; `push --force` y `--no-verify` denegados; escritura, descarga y exportación de Figma y escritura de Drive y Docs bloqueadas; reglas `imports-sin-padre`, `kit-sag-solo-lectura` y `sin-html-crudo`. Reemplaza `azdo.mjs` (Azure DevOps va por el MCP), `read-pbi` (es `sdd-ticket`) y los hooks propios (lint al terminar el turno; la vigilancia de la wiki de Normas Generales, en la skill `general-standards`) |

## Varias tareas a la vez (worktrees)

El problema: tienes dos ventanas de tu herramienta de IA en el mismo proyecto, cada una en algo distinto, y te llega una tarea urgente. Cambiar de rama en la carpeta obliga a revertir o guardar lo que está en curso, y al volver hay que empezar de nuevo.

La solución de git es un **worktree**: una carpeta más del mismo repositorio, con su propia rama, que comparte el historial. Lo que commiteas en una existe al instante para las demás, sin copiar archivos entre carpetas.

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" worktree listar                     # qué worktrees hay y cómo están
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" worktree nuevo fix/urgente          # carpeta hermana con esa rama
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" worktree sincronizar                # qué entraría de la base y qué choca
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" worktree sincronizar --confirmar     # lo mezcla
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" worktree cerrar fix/urgente --confirmar
```

- **`nuevo <rama>`** crea `../<proyecto>-<rama>` con la rama nacida de la base **actualizada** (`develop`, o `main`/`master` si no hay; `--desde <rama>` para otra, `--ruta` para elegir la carpeta). No toca lo que tengas en curso en la carpeta actual. Abre tu herramienta de IA en la carpeta nueva y listo.
- **`sincronizar`** trae la base y, sin `--confirmar`, **solo muestra**: qué commits entran, qué archivos cambian y en cuáles habría conflicto. Si tienes cambios sin commitear se niega y te dice cuáles: traer cambios encima es la forma típica de perder trabajo.
- **`cerrar`** avisa primero si el worktree tiene cambios sin commitear o commits sin subir, y con `--confirmar` no lo quita mientras los tenga. La rama sigue existiendo: solo se va la carpeta.

El flujo de entrega: cada rama nace de la base; cuando la primera entra a la base, en la otra carpeta corres `sincronizar` y resuelves ahí los conflictos. Así nunca llegas a `develop` con cambios desfasados, y si algo choca, choca en tu rama.

Dos cosas a tener en cuenta:

- **El estado del harness ya queda separado por worktree**, porque se guarda según la ruta del proyecto: cada carpeta tiene su propio GATE, sus sensores y sus puntos de restauración.
- **Editar en un worktree desde la ventana del principal no pide confirmación**: los worktrees del mismo repositorio (y de los repos declarados en el espacio de trabajo) cuentan como parte del proyecto, con las mismas protecciones (`.git`, secretos, configuración). Una carpeta hermana que no es worktree sigue siendo «fuera del proyecto». Los sensores de fin de turno revisan solo las carpetas del espacio: para que verifiquen el worktree, abre la herramienta en él.
- **La memoria vive fuera del repositorio**, una por carpeta: un worktree nuevo empieza con memoria propia (vacía). Si el proyecto todavía tiene una `.sdd/memoria` antigua versionada, `worktree nuevo` te lo avisa.

**La IA te lo anuncia antes de hacerlo.** Crear y mezclar no piden confirmación, igual que el `git` equivalente; quitar un worktree borra una carpeta, así que ese sí. En una o dos líneas dice qué hace y por qué ahora. Algo así:

> Voy a crear el worktree `fix/login-500` en `../api-fix-login-500`, desde `develop`, para atender esto sin tocar lo que tienes a medias en `feature/reportes`.

`deshacer --confirmar` y `workspace --aplicar` sí esperan tu respuesta: el harness no acepta un permiso a secas, sin decirte de qué se trata. `listar` y las vistas previas no molestan, así que la IA puede mirar antes de proponerte algo.

## Memoria del proyecto

Cada proyecto guarda su memoria fuera del repositorio, en `~/.sdd-orquestador/proyectos/<id>/memoria/` (el id sale de la ruta del proyecto; `node "$HOME/.sdd-orquestador/bin/sdd-memory.js" ruta` la muestra). Así el harness no deja archivos en tus repos. La memoria es local de cada persona y no se versiona.

**Si el proyecto tenía `.sdd/memoria/`** (versiones anteriores): la primera vez que el harness la necesita, la copia a la carpeta nueva. El original no se borra; desde entonces no se lee ni se escribe, y la IA ya no puede escribir ahí. Bórralo tú cuando quieras.

| Archivo | Se lee | Contiene |
|---|---|---|
| `MEMORIA.md` | Siempre (lo carga el harness) | Índice: qué es, stack, módulos, convenciones, comandos, temas |
| `sesion.md` | Al iniciar y tras compactar | **Solo lo actual**: objetivo en curso, decisiones vigentes, próximo paso, y el bloque automático del harness (plan, archivos, sensores) |
| `temas/*.md` | Solo si el índice dice que aplica | Conocimiento por área |
| `decisiones.md` | Al diseñar | Decisiones con motivo y estado |
| `pendientes.md` | Al planificar | Deuda técnica, riesgos, preguntas abiertas |
| `historial.md` | Rara vez | Una línea por cambio cerrado |

**El contexto tiene un tope** (unos 9.000 caracteres) y antes se recortaba en silencio: la IA recibía memoria incompleta sin saberlo y se ponía a releer el proyecto, que cuesta el doble de tokens. Ahora `sdd-harness doctor` te dice cuántos caracteres se reinyectan sobre el tope y avisa cuando `MEMORIA.md` o `sesion.md` superan las líneas que se leen:

```
Contexto que se reinyecta: 9178 de 9000 caracteres · ⚠ RECORTADO: el agente no recibe todo
```

Si lo ves, lo primero que hay que acortar es `sesion.md`: mueve la bitácora de los trabajos terminados a `temas/sesiones-anteriores.md`, que no se inyecta. Y si la memoria no se puede leer por algún error, la IA recibe la instrucción de abrir `MEMORIA.md` y `sesion.md` en vez de reconstruir el contexto explorando todo el proyecto.

- **Sin pérdida al compactar**: el harness recarga la memoria, y el bloque automático de `sesion.md` conserva el estado aunque el modelo olvide actualizarlo.
- **Por proyecto**: el harness carga la memoria del proyecto en el que trabajas (y, en un espacio con varios proyectos, la de cada uno cuando corresponde). Que la IA no traspase información de un proyecto a otro es una regla de sus instrucciones. Por código, escribir fuera del proyecto pide confirmación, pero las carpetas de un mismo espacio de trabajo cuentan como parte del proyecto.
- **Sin secretos**: el harness rechaza escrituras en la memoria con aspecto de clave o contraseña, y el pedido en curso se guarda con los secretos redactados.

## Arquitectura

```text
TÚ → tu IA (Claude Code, Codex, Copilot, Cursor, Gemini CLI, OpenCode)
       │  guías: reglas globales + skill sdd-orchestrator
       ├─ ORQUESTADOR: clasifica el pedido, delega en paralelo, informa en el chat
       │    ├─ Entender:  sdd-explorer ∥ sdd-business-analyst
       │    ├─ Plan:      sdd-proposer → sdd-spec-writer ∥ sdd-designer → sdd-test-planner ∥ sdd-task-planner
       │    ├─ ⏸ GATE:    tu aprobación (el harness bloquea ediciones hasta tu "sí")
       │    ├─ Construir: implementers (backend, frontend, db, mobile) ∥ sdd-test-writer
       │    ├─ Verificar: sdd-verifier ∥ sdd-ui-reviewer (+ sensores del harness)
       │    └─ Cerrar:    sdd-memory-curator → memoria del proyecto
       └─ HARNESS (hooks): permisos · GATE · aprobaciones · verificación · trabajo · memoria · presupuesto · eventos
```

Si una IA no puede lanzar sub-agentes, el orquestador ejecuta las mismas fases en secuencia.

<details>
<summary><b>Skills por área (105)</b></summary>

- **Backend**: Go, Node.js, NestJS, AdonisJS.
- **Frontend**: Angular, React, Next.js, HTML/CSS, Tailwind, SCSS.
- **Bases de datos**: PostgreSQL, SQL Server.
- **Mobile**: React Native y Expo, iOS y SwiftUI, Android y Compose, hardware de cada plataforma, diseño mobile.
- **Diseño**: `design-quality` y 8 skills de proceso, inspiradas en Impeccable; `figma-design` implementa diseños de Figma por MCP con comparación visual.
- **DevOps** (una skill por plataforma): GitHub Actions, GitLab, Azure Pipelines, Jenkins, Bitbucket, Docker, Kubernetes, OpenShift, Helm, Kustomize, Terraform, Consul, Vault, observabilidad y verificación post-despliegue.
- **Testing**: estrategia, unitarios, integración, BD con Testcontainers, contratos de API, e2e con Playwright, visual, accesibilidad, rendimiento y seguridad.
- **Además**: análisis de requerimientos, QA funcional, gestores de tareas, multi-repo, dependencias, prototipos y mejora continua.

</details>

Qué práctica profesional implementa cada pieza, con fuentes: [`docs/PRACTICAS.md`](docs/PRACTICAS.md).

## Diagnóstico y problemas frecuentes

```bash
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" doctor [--json]  # evidencia por herramienta (niveles a–e), configuración y sensores
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" hooks            # solo la parte de herramientas de doctor
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" estado           # GATE, archivos modificados y verificación de este proyecto
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" trabajo          # estado verificable del trabajo: qué falta y por qué
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" eventos          # últimas decisiones (--sesion, --explicar <id>, --json)
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" registro         # lo mismo en texto
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" sensores         # corre ahora los sensores sobre lo modificado
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" linea-base       # línea base de errores sobre el último commit
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" consumo          # tokens de la última sesión (Claude Code)
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" reglas           # revisa todo el proyecto contra las reglas propias
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" puntos           # puntos de restauración · deshacer [--confirmar] para volver
node "$HOME/.sdd-orquestador/bin/sdd-harness.js" workspace        # proyectos de la carpeta abierta o del workspace
```

Solo tú, desde tu terminal: `aprobar`, `excepcion [control…] --motivo "…"`, `trabajo aceptar` (o «acepto» en el chat cuando solo faltan criterios manuales) y `trabajo descartar`.

En el chat basta con `/sdd-status`.

| Problema | Solución |
|---|---|
| El agente sigue bloqueado tras tu "sí" | El harness acepta `si` o `sí`, aunque la herramienta agregue contexto antes, y si el aviso no le llega lo lee de la conversación guardada. Si aun así no pasa, escribe `directo` o, desde tu terminal, `node "$HOME/.sdd-orquestador/bin/sdd-harness.js" aprobar` (el agente no puede ejecutarlo). `estado` muestra cómo leyó tu último mensaje. |
| "node no se reconoce" al usar la IA | La herramienta no encuentra Node.js. Reiníciala o abre una terminal nueva después de instalar Node. |
| Codex no aplica nada | Aprueba los hooks con `/hooks` dentro de Codex y reinícialo. |
| Copilot no aplica nada | Usa el modo agente con destino *Copilot* y VS Code actualizado. Con la extensión de Claude Code en VS Code aplica el harness de Claude Code. |
| Un sensor no aplica a tu proyecto | Ajusta `sensores.comandos` o `sensores.alTerminar` en `.sdd/harness.json`. `doctor` muestra qué correría. |
| El cambio queda «no verificado» por errores que ya existían | La línea base se toma sola; si no alcanzó el tiempo de los sensores, tómala con `sdd-harness.js linea-base` (funciona con cambios sin commit) o sube `sensores.presupuestoSeg`. Si aun así quieres seguir, autoriza una excepción para ese contenido (`sí` en el chat o `excepcion --motivo "…"`). |
| `doctor` dice «prueba sintética aprobada» pero no «integración confirmada» | La herramienta todavía no envió eventos reales a los hooks. Úsala en un proyecto (en Codex, aprueba antes los hooks con `/hooks`) y vuelve a ejecutar `doctor`. |
| Aviso de «estado recuperado» o configuración ilegible | El estado de la sesión estaba dañado: quedó en cuarentena (`.corrupto-<fecha>`) y la sesión sigue en modo restrictivo (hay que volver a aprobar el plan y las confirmaciones). Si es la configuración, corrige el JSON; mientras tanto se usa su última versión válida. |
| La IA no busca en todos los proyectos de la carpeta o del workspace | `sdd-harness.js workspace` muestra qué detectó. En un workspace multi-raíz, ejecuta `workspace --aplicar` y reinicia la herramienta. Si los repos están en carpetas sin relación, decláralos en `.sdd/workspace.json` (skill `multi-repo`). |
| La IA rompió algo y quieres volver atrás | `sdd-harness.js deshacer` (vista previa) y luego `deshacer --confirmar`. En proyectos muy grandes, la primera vez ejecuta `sdd-harness.js puntos --iniciar`. |
| Una confirmación por "contenido externo" no corresponde | Revisa que el comando sea el que pediste y apruébalo. Para desactivar la defensa: `"seguridad": { "contenidoExterno": false }`. |
| Quieres trabajar sin el orquestador | En el chat: `sin sdd` (hasta `con sdd`). En un proyecto, desde tu terminal: `sdd-harness.js apagar` (sin GATE ni sensores; siguen confirmar lo que borra, secretos y permisos) y `sdd-harness.js encender` para volver; `apagar --todo --confirmar` lo apaga por completo. Solo el GATE: `"gate": "nunca"` en `.sdd/harness.json`. En todo el equipo: `node install.js --no-hooks` (conserva agentes y skills, pero quita también las protecciones de git y secretos). |

## Preguntas frecuentes

**¿Necesito una clave de API o pagar algo más?**
No. Usa la herramienta y el plan que ya tienes. El harness son scripts locales.

**¿Mi código sale de mi equipo?**
No por el harness: no usa red ni telemetría. Tu herramienta de IA sigue funcionando como siempre.

**¿Puede hacer commits o abrir PR?**
Sí: commit, push, merge, rebase y el resto del git normal los hace sin pedirte confirmación, cuando se lo pides o está en el plan. Lo que borra o descarta trabajo (`reset --hard`, `clean`, `restore`, `push --force`, borrar ramas) espera tu sí. PR e issues no los crea, ni por MCP. El mensaje de commit va sin firmas de IA; si trae una, el commit se bloquea. Para que cada commit y push vuelvan a pedir confirmación: `"permisos": { "confirmaciones": "siempre" }`.

**¿Puedo usar la IA sin el orquestador?**
Sí: escribe `sin sdd` y el resto de la conversación trabaja como asistente normal (git y secretos siguen protegidos). `con sdd` lo reactiva. Para un solo mensaje sin plan, usa `directo`.

**¿Gasta más tokens que usar la IA sola?**
En tareas chicas la diferencia es pequeña: no hay sub-agentes y los avisos del harness son breves. En tareas grandes el plan y la verificación cuestan tokens, pero evitan rehacer trabajo. El tope de sub-agentes y la compactación de salidas mantienen el consumo acotado.

**¿Sirve para mi stack?**
Las guías cubren los stacks de la lista de skills. Los controles (git, secretos, GATE, memoria) funcionan con cualquier lenguaje, y los sensores se configuran con tus propios comandos.

**¿Puedo usarlo solo en algunos proyectos?**
Sí. Con `"gate": "nunca"` y `"alTerminar": []` en el `.sdd/harness.json` de un proyecto, ahí solo quedan los permisos básicos (y un aviso de que los cambios quedan sin verificar).

**¿El harness garantiza que el cambio funciona?**
No. Garantiza que lo que informa como verificado corrió y pasó sobre el contenido actual (o tiene una excepción que autorizaste), y que lo omitido no se presenta como aprobado. Si el requerimiento se cumple lo decide la aceptación funcional, que marcas tú.

**¿Funciona si mi equipo usa herramientas distintas?**
Sí. Cada persona lo instala en la suya. La memoria del proyecto es local de cada persona (fuera del repo): lo que el equipo deba compartir va en la documentación del repositorio.

## Migración a 3.1.0

Actualiza la instalación (`npm run update` o `node install.js`). No cambia el estado ni tu `harness.json`.

| Qué cambia | Qué hacer |
|---|---|
| **El GATE se abre por defecto** y solo se abstiene con lo que reconoce como consulta, saludo, aprobación o pedido directo. Antes se abría únicamente al reconocer un pedido de cambio por su texto, y el 59,5% de los pedidos redactados de forma natural pasaban sin plan (medido en `evals/gate/frases.json`). | Nada, salvo que notes que pide plan donde no corresponde. Si prefieres el criterio anterior: `"gate": "pedido"`. Para un pedido puntual sigue valiendo «directo». |
| **`~` y las variables de home en comandos** pasan por las mismas protecciones que una edición. Las variables de un bucle `for` se resuelven por cada valor, y un destino que no se puede resolver lo cubre el plan aprobado (no pide confirmación aparte). | Nada. |
| **«sin sdd» dentro de contenido pegado** ya no apaga el orquestador. | Nada. Para apagarlo, escribe la instrucción sola. |
| **Un plan, una aprobación.** Con el plan aprobado, dependencias, comandos y escrituras en tus carpetas corren sin preguntar, y el git normal (commit, push, merge…) no se confirma nunca. Siempre se confirma lo que borra o descarta trabajo y lo de alto impacto. | Reinstala (`node install.js`) para actualizar los permisos nativos de Claude Code, Codex y OpenCode. Para volver a confirmar cada acción crítica: `"permisos": { "confirmaciones": "siempre" }`. |
| **Menos confirmaciones.** Ya no se confirman: las ediciones validadas dentro del proyecto (Claude Code y Copilot dejan de preguntar por cada archivo), las ediciones en worktrees del mismo repositorio, la memoria automática de Claude Code, `git add`/`fetch`/`stash`/`worktree add`/crear rama, y los destinos con variables que el mismo comando define o que solo afectan el nombre del archivo. Lo crítico sigue igual. | Reinstala (`node install.js`) para que tus permisos nativos de Claude Code y OpenCode dejen de preguntar por el git local. Para volver a que la herramienta pregunte por cada edición: `"permisos": { "edicionesAutomaticas": false }`. |
## Migración a 3.0.0

El repositorio en 3.0.0 no cambia lo instalado en tu equipo: para que los hooks usen esta versión, actualiza la instalación (`npm run update` o `node install.js`).

| Qué cambia | Qué hacer |
|---|---|
| **Estado de las sesiones** (v1 → v2): se migra solo la primera vez que se usa. El GATE se conserva; las confirmaciones pendientes o aprobadas se descartan porque no tienen identidad exacta, y el aviso aparece una vez. | Nada. Si había una acción esperando tu `sí`, se volverá a pedir. |
| **Verificación**: lo que no corrió (timeout, herramienta ausente, sin tiempo, errores previos sin línea base) ahora es «no verificado», no verde. `tests` es obligatorio si el proyecto lo tiene. Agotar los reintentos ya no libera el cambio. | Revisa `sensores.obligatorios`. Si tu proyecto arrastra errores conocidos, toma la línea base (`linea-base`). |
| **Aprobaciones en el chat**: valen para la acción exacta; con varias pendientes, `sí 1,3` o `sí a todas`. | Responder con el número cuando haya más de una. |
| **Registro**: `eventos.jsonl` reemplaza a `registro.log`. Cambia el texto de `estado` y de `registro`. | Usa `eventos`. El `registro.log` anterior se sigue leyendo mientras no haya eventos y se borra solo cuando tiene más de 30 días (al iniciar sesión). |
| **Estado del trabajo**: vive en `sdd-harness.js trabajo`; `changes/` y `sdd-state.js` ya no lo guardan. | Nada; `sdd-state.js` avisa que está obsoleto. |
| **`sdd-eval`**: requiere `--confirmar`; `verificar` pasa a `aceptacion.comando` (el formato viejo se acepta con aviso); el historial pasa a v2 y las corridas anteriores no se comparan. | Actualiza tu archivo de tareas y marca una corrida nueva con `--linea-base`. |
| **Configuración nueva**: `modo`, `sensores.obligatorios`, `aprobaciones.vigenciaMin`, `presupuesto.maxMinutosPorPedido`, `presupuesto.maxTokensSesion`, `trabajo.maxIntentosSinProgreso`. Ahora documentadas: `permisos.porDefecto`, `permisos.permitirSecretos`, `salida`. | Opcional: los valores por defecto mantienen el comportamiento descrito arriba. |

## Actualizar, personalizar y desinstalar

```bash
cd orquestador-ia
git pull          # el hook de git reinstala solo lo que cambió
npm run update    # alternativa en un paso, con validaciones
```

**Para tu equipo:** haz un fork, ajusta `core/` a sus convenciones y que cada persona lo instale desde ese fork.

| Quiero… | Edito | Luego |
|---|---|---|
| Cambiar una regla de un framework | `core/skills/stack-<x>/SKILL.md` | `node install.js` |
| Agregar detalle sin agrandar la skill | `core/skills/<x>/references/<tema>.md` | `node install.js` |
| Elegir modelo por agente | `config/models.json` | `node install.js` |
| Agregar o quitar servidores MCP (locales con `command`, remotos con `url`) | `config/mcp.json` | `node install.js` |
| Ajustar GATE, sensores o permisos | `~/.sdd-orquestador/harness.json` o `.sdd/harness.json` | inmediato |
| Reglas de un solo proyecto | `AGENTS.md` o `CLAUDE.md` en la raíz del proyecto | tienen prioridad |

No edites los archivos instalados en `~/.claude`, `~/.agents` o `~/.sdd-orquestador/harness`: se regeneran desde el repositorio.

### Desinstalar

Corre los comandos desde la carpeta del repositorio del orquestador (`cd orquestador-ia`). Funcionan igual en Windows, macOS y Linux.

| Quiero… | Comando | Qué queda |
|---|---|---|
| Desinstalar y conservar mis datos | `node install.js --uninstall` | Tu `harness.json`, la memoria de los proyectos (`~/.sdd-orquestador/proyectos/`) y los respaldos `*.bak-sdd` |
| Desinstalar y borrar también la memoria | `node install.js --uninstall --borrar-memoria` | Tu `harness.json` y los respaldos `*.bak-sdd` |
| **Eliminar el harness por completo** | `node install.js --uninstall --todo` | Nada del orquestador fuera de tus repositorios |

**Eliminar el harness por completo**

```bash
node install.js --uninstall --todo              # vista previa: lista todo lo que se borraría
node install.js --uninstall --todo --confirmar  # lo borra (en una terminal también puedes responder «s»)
```

Quita de cada herramienta (Claude Code, Codex, Gemini CLI, Cursor, Copilot y OpenCode) los hooks, permisos, skills, agentes, comandos, reglas globales y el comando `sdd`. Además borra la carpeta `~/.sdd-orquestador` completa (tu `harness.json`, la memoria de los proyectos, el estado, el registro y los puntos de restauración) los respaldos `*.bak-sdd` que dejó el instalador junto a tus archivos de configuración, y desactiva en el repositorio del orquestador la actualización automática tras `git pull` (`core.hooksPath`). **No se puede deshacer:** sin `--confirmar` (o sin responder «s») solo muestra la vista previa.

No toca tus repositorios (ni su `.git`) ni los archivos del repositorio del orquestador. Tampoco quita los servidores MCP registrados, porque pueden usarlos otras herramientas, ni el historial de conversaciones de cada herramienta de IA (por ejemplo `~/.claude/projects`), que es de esa herramienta. El código y los commits que hiciste en las sesiones son tuyos y quedan como están. Si algún proyecto tiene una carpeta `.sdd/` (configuración de equipo versionada en su repo), la vista previa la nombra para que la borres a mano si ya no la quieres. Para volver a instalarlo: `node install.js`.

<details>
<summary><b>Notas por herramienta</b></summary>

- OpenCode, Cursor y Copilot leen tanto `~/.claude/skills` como `~/.agents/skills`. Si ves skills duplicadas, el contenido es idéntico.
- En Codex, si tienes `~/.codex/AGENTS.override.md`, ese archivo tiene prioridad: copia ahí el bloque `sdd-orquestador`.
- Los hooks dependen de la versión de cada herramienta. Mantenlas actualizadas y revisa con `doctor`.

</details>

## Contribuir

Las contribuciones son bienvenidas: soporte para otra herramienta, sensores para otro stack, skills nuevas o correcciones. Lee [`CONTRIBUTING.md`](CONTRIBUTING.md); en resumen:

```bash
npm test                    # pruebas deterministas: permisos, GATE, sensores, estado, contrato de adaptadores, corpus e instalación
node install.js --dry-run   # revisa qué escribiría
```

El repositorio corre las pruebas en Windows, macOS y Linux con Node 18, 20, 22 y 24. Los cambios se anotan en [`CHANGELOG.md`](CHANGELOG.md).

**Mejora continua:** `/sdd-improve` propone ajustes al orquestador solo con evidencia de incidentes reales (`mejora/registro.md`), y nada se aplica sin tu aprobación.

## Seguridad

Qué hace el harness en tu equipo, qué guarda, qué protege y sus límites: [`SECURITY.md`](SECURITY.md). En corto: no es un sandbox. Frena los errores habituales de un agente cuando la herramienta invoca los hooks, pero para código muy sensible usa además el sandbox de tu herramienta o un contenedor.

## Licencia

[MIT](LICENSE) © 2026 Thomas Soto ([@thomassr30](https://github.com/thomassr30)).

Las skills de diseño están inspiradas en [Impeccable](https://github.com/pbakaus/impeccable) de Paul Bakaus (Apache 2.0); ver [`NOTICE`](NOTICE). Los conceptos de *harness engineering* (guías y sensores, controles deterministas, verificación de punta a punta) se basan en el trabajo público de OpenAI, Anthropic y Martin Fowler.
