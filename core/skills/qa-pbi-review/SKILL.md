---
name: qa-pbi-review
description: QA review de un desarrollo terminado contra todo lo que lo especifica — PBI/HU, Tasks, comentarios, adjuntos y wiki leídos por MCP, más el diseño de Figma, que debe quedar idéntico (espaciado, tipografía, colores, tamaños, íconos, textos) — validado en el código, en la app corriendo (navegador por MCP) y en una comparación medida contra cada frame; entrega matriz y veredicto, y convierte cada brecha en una Task hija del PBI; las dudas se preguntan primero al usuario y las que quedan van a una Task de consultas redactada con humanizer en español latino; todas llevan imágenes de Figma y de la app, y se crean solo con confirmación del usuario. Usar al cerrar un desarrollo que viene de un PBI (sdd-ticket, feature o fix) o cuando el usuario pida «QA review del PBI 4521».
---
# QA review contra el PBI

El objetivo es responder, con evidencia, **qué de lo especificado quedó hecho y qué no**, y dejar lo que falta como
Tasks en el backlog para que no se pierda. La especificación no es solo el texto del PBI: es **todo** lo que lo define
(PBI, HU padre, Tasks, comentarios, adjuntos, wiki) **y el diseño de Figma, que debe quedar idéntico**. Lo ejecuta el
orquestador; no modifica código.

## 0. Cuándo corre
- **Al terminar un desarrollo con PBI**: después de que las tareas estén verificadas (`trabajo verificar`) y antes de
  cerrar (`sdd-ticket` §6–8, fase `qa*` de `feature`/`fix`). Si el desarrollo no viene de un PBI, no corre.
- **A pedido**: «haz QA review del PBI 4521», «valida lo terminado contra la HU 3310» (entra por `sdd-qa`).
- Gestor distinto de Azure Boards: el proceso es el mismo, pero las Tasks quedan como **texto propuesto** (§7).

## 1. Reunir TODA la especificación (tú mismo, por MCP)
Carga `tracker-common`, `tracker-azure-boards` y `figma-design`. Primero **una llamada barata** a cada MCP que vas a
usar (Azure DevOps: listar proyectos o leer el work item; Figma: `whoami` o abrir el archivo): si no responde, da
error o sus herramientas no aparecen, **díselo al usuario de inmediato** con el nombre del servidor y lo que
intentaste; no sigas como si lo hubieras leído. Sin MCP de Azure, pide que pegue el contenido.

Lee en el hilo principal (si ya lo leíste en esta conversación, por ejemplo en `sdd-ticket` §1–2, no lo releas: usa
lo que tienes). Todas estas fuentes son la especificación, no solo el campo de criterios:
- **El work item**: título, descripción, **criterios de aceptación** (`Microsoft.VSTS.Common.AcceptanceCriteria`),
  estado, area path e iteration path.
- **El padre** (HU, feature): el porqué y reglas que la Task o el PBI no repiten.
- **Los hijos** (Tasks y Bugs, con título, descripción y estado): lo que cada Task pedía también se valida, y sirven
  para no duplicar en §4.
- **Comentarios**: lo acordado después de escribir el ticket manda sobre la descripción.
- **Adjuntos** (capturas, documentos): por `sdd-ingest`.
- **Wiki**: cada página enlazada desde el ticket, sus padres o sus hijos (o la página de partida y su work item
  vinculado). Ahí suelen estar reglas, mensajes, validaciones y flujos completos.
- **Figma**: todos los enlaces que aparezcan en la descripción, los criterios, los comentarios, los hijos y la wiki.
  Arma la lista de frames que cubre el desarrollo.

Con eso arma la **lista de verificación**, cada ítem con su fuente:
- `CA-NN`: criterios del PBI/HU, en su orden.
- `RN-NN`: reglas, validaciones, mensajes y comportamientos que vienen de la descripción, las Tasks, los comentarios,
  los adjuntos o la wiki y no están en los criterios (cita la fuente: «wiki «Jardines» §Validaciones», «comentario de 12/11»).
- `DIS-<frame>`: un ítem por frame de Figma.

Si dos fuentes se contradicen (la wiki dice una cosa y el PBI otra, un campo está en el diseño y no en la HU), es una
pregunta (`trabajo preguntar`), no una decisión tuya: ese ítem queda **⚠ en duda** hasta la respuesta. Si no hay
criterios claros, dilo y deriva los casos de las demás fuentes **con confirmación del usuario** antes de validar.

### Inventario de diseño (antes de validar)
Por cada frame, el **inventario** de `figma-design` §1–3 (si ya existe de `sdd-ticket` §2, se reutiliza): cada elemento
con sus valores exactos de Figma — tipografía (familia, peso, tamaño, interlineado, espaciado de letras), colores
(texto, fondo, borde, con su variable), espaciado (padding, gap, márgenes), tamaños (ancho, alto, radio, borde),
íconos, textos literales, alineación y orden — y la lista de «sin dato». Un frame que no se puede leer (sin
`node-id`, sin acceso, sin cupo) queda **⚠ bloqueado** con el motivo: nunca se compara a ojo contra la captura.

## 2. Validar en paralelo (tres sub-agentes, un mismo turno)
Pasa a cada uno la lista de verificación con el texto completo y la fuente de cada ítem, el diff o los archivos del
cambio y las evidencias de `trabajo`; al de diseño, además, el **inventario completo** de cada frame y su enlace.

| Quién | Qué valida | Entrega |
|---|---|---|
| `sdd-reviewer` | Cada `CA` y `RN` contra el **código**: dónde está implementado, qué test lo cubre, qué falta o contradice. Sin modificar código. | Por ítem: cumple / parcial / no implementado, con archivo:línea y test |
| `sdd-qa-functional` | Cada `CA` y `RN` en la **app corriendo** con Playwright o Chrome DevTools MCP (`qa-web`), más negativos y bordes de `qa-acceptance`, con los textos y mensajes exactos de la fuente. | Por ítem: ✅ / ❌ / ⚠ bloqueado, con pasos y evidencia; bugs con severidad |
| `sdd-ui-reviewer` | Cada `DIS-<frame>`: comparación **medida** de `figma-design` §5 (navegador al ancho del frame, zoom 100 %, `getComputedStyle` de cada elemento del inventario) y **sobrantes** (lo que se ve y no está en el inventario). No vuelve a leer Figma salvo para la captura de comparación. | Tabla «elemento · propiedad · Figma · app · estado» por frame, y «sección · coincide / difiere» |

- **Criterio de diseño: idéntico.** Cada propiedad medida debe coincidir con el valor del inventario (o con el token
  del proyecto aprobado que lo expresa, dicho explícitamente). Cualquier diferencia en espaciado, tipografía, color,
  tamaño, radio, ícono, texto, orden o alineación es una brecha, por pequeña que sea; un sobrante también. No se
  aceptan «se ve parecido» ni «dentro de lo razonable».
- Confirma antes con el usuario el **entorno y la URL** (local, dev o QA) y el usuario de prueba; producción solo
  lectura y con autorización explícita. Si la app no corre, las columnas navegador y diseño quedan **⚠ bloqueado** con
  el motivo: nunca cuentan como aprobadas.
- Si en esta conversación ya se hizo la comparación de un frame (`sdd-ticket` §6.3) y sus archivos no cambiaron
  después, se reutiliza esa tabla en vez de medir de nuevo; si cambiaron, se vuelve a medir.
- Sin enlaces de Figma en ninguna fuente, no hay columna de diseño: dilo en el informe (no se inventa un diseño de
  referencia).
- App mobile: `sdd-qa-functional` usa `qa-mobile`, y la comparación de diseño se hace sobre capturas del emulador al
  tamaño del frame.

## 3. Matriz y veredicto (en el chat)
| Ítem (fuente) | Código | Navegador | Diseño | Estado |
|---|---|---|---|---|
| CA-01 «guardar borrador» (PBI) | ✅ `jardines.service.ts:42`, test `guarda borrador` | ✅ | — | cumple |
| RN-02 «fecha no futura» (wiki §Validaciones) | ⚠ parcial: falta validar fecha | ❌ BUG-01 | — | brecha |
| DIS-Formulario 1440 | — | — | ❌ 3 diferencias | brecha |

Debajo, por cada frame, la tabla de diferencias de diseño:

| Elemento | Propiedad | Figma | App | Estado |
|---|---|---|---|---|
| Título | font-size / peso | 24 px / 600 | 22 px / 700 | difiere |
| Botón Guardar | padding | 12 × 24 | 10 × 20 | difiere |
| Tarjeta | gap | 16 | 16 | coincide |

Veredicto según `qa-acceptance`: **ACEPTADO** (todo cumple, sin bugs críticos/altos y diseño idéntico),
**ACEPTADO CON OBSERVACIONES** (solo bugs medios/bajos; las diferencias de diseño no entran aquí salvo que el usuario
las acepte una por una) o **RECHAZADO**. Un ítem cumple solo si pasa en todas sus columnas (o la columna no aplica,
dicho explícitamente). El veredicto final lo confirma el usuario.

## 4. Brechas → Tasks propuestas
Cada fila que no cumple, cada bug, cada frame con diferencias y cada ítem bloqueado por algo del desarrollo se
convierte en **una Task** (un frame con varias diferencias es una sola Task con su tabla, no una por propiedad):
- **Título**: verbo + qué falta, corto y concreto (`Validar fecha futura al confirmar envío`).
- **Descripción**: ítem de referencia con su texto y su fuente (CA-NN del PBI, RN-NN con la página de wiki o el
  comentario), qué se observó (código: archivo:línea; navegador: pasos, esperado, obtenido; diseño: la tabla
  «elemento · propiedad · Figma · app» y el enlace al frame), severidad si es bug, y cómo comprobar que quedó resuelto.
- **Area path e iteration path**: los del PBI. Sin asignar, sin estimación y sin prioridad: eso lo decide el equipo.
- **Sin duplicar**: si un hijo existente del PBI ya cubre la brecha (mismo criterio o mismo síntoma), no se propone
  una nueva; se menciona la existente.
- **Imágenes** (§6): toda Task de diseño o de UI lleva la captura del frame de Figma y la de la app en la misma zona;
  un bug, la captura del momento en que falla.
- Lo bloqueado por falta de entorno o de datos **no** es una Task del desarrollo: va a pendientes manuales.
- Nada de datos personales, credenciales ni URLs internas con tokens en el texto.

### Hallazgos de seguridad
Los hallazgos de `security-audit` de la verificación final (`sdd-verify` 3a) entran como brechas con fuente
«seguridad»: uno por Task, con la frontera de confianza afectada, la evidencia archivo:línea, la severidad, si está
confirmado o por validar, y la corrección recomendada. **Sin pasos de explotación ni datos que permitan reproducir el
ataque** en el texto de la Task (el detalle queda en el chat). Los críticos o altos confirmados se ofrecen para
corregir ahora, además de quedar como Task.

## 5. Dudas → primero al usuario, después una Task de consultas
Son dudas los ítems **⚠ en duda** (fuentes que se contradicen), los «sin dato» del inventario que el desarrollo
necesitó, lo que el diseño no dibuja (estados vacíos, errores, carga, mobile) y cualquier regla que ninguna fuente
define. Nunca se resuelven suponiendo.
1. **Pregúntale al usuario en el chat**, numeradas y una por punto, antes de proponer Tasks. Puede que sepa la
   respuesta: la que conteste se aplica (cambia el estado de su ítem en la matriz) y no va a la Task.
2. Las que el usuario no puede responder (son del PO, del cliente, de diseño) van a **una sola Task de consultas**,
   hija del PBI: `Consultas: <título del PBI>`. Regístralas también con `trabajo preguntar … --para "<quién>"
   --donde "AB#<id de la Task>"` para que no se pierdan al compactar.
3. **Redacción**: carga la skill `humanizer` (si no está instalada, sigue sus mismas pautas) y escribe en **español
   latino** neutro, claro y cordial, sin relleno ni frases de plantilla. Quien lee no estuvo en la conversación: cada
   pregunta tiene que entenderse sola. Por cada pregunta:
   - **Contexto**: en qué pantalla o flujo aparece y qué se estaba haciendo.
   - **Qué dicen las fuentes**: cita breve de cada una con su origen (PBI, comentario con fecha, página de wiki,
     frame de Figma) y dónde chocan o qué falta.
   - **La pregunta**, concreta y que se pueda responder en una línea.
   - **Opciones** que se ven (si las hay) con su efecto, y cuál se usó provisoriamente en el desarrollo, si alguna.
   - **Qué queda bloqueado** mientras no haya respuesta.
   - **Imágenes** que muestran el punto (§6).
4. Se crea con el mismo «sí» que las demás Tasks (§7), en su propio número de la lista.

Ejemplo de una pregunta bien escrita:
> **1. ¿Qué pasa si el usuario deja la fecha de visita vacía?**
> En el formulario «Nueva visita», el PBI dice que la fecha es obligatoria, pero el frame «Formulario 1440» la muestra
> sin asterisco y la wiki «Visitas» §Campos no la menciona. Por ahora la dejamos obligatoria con el mensaje «Ingresa
> la fecha de visita». ¿La mantenemos así o puede guardarse sin fecha? Mientras tanto queda pendiente el mensaje de
> error final. Adjunto la captura del frame y la de la pantalla actual.

## 6. Imágenes
- **De Figma**: `get_screenshot` del frame o del nodo exacto del punto (no del archivo entero).
- **De la app**: captura del navegador (Playwright o Chrome DevTools) al ancho del frame y en la misma zona; para un
  bug, el paso donde falla.
- **De las fuentes**: si la evidencia es una imagen adjunta del ticket o de la wiki, se reutiliza.
- Se guardan en una carpeta temporal **fuera del proyecto** (nunca en el repo) con nombres que digan qué son
  (`T2-figma-boton-guardar.png`, `T2-app-boton-guardar.png`), y en el texto de la Task se nombran en el orden en que
  se mencionan. Recorta a la zona útil y no captures datos personales reales.
- **Subirlas**: si el MCP de Azure DevOps conectado tiene una operación para adjuntar archivos a un work item, úsala
  (es una escritura más: la confirma el usuario). Si no la tiene, no inventes otra vía: entrega al usuario la lista de
  rutas de las imágenes de cada Task para que las arrastre al work item, y deja el enlace al frame de Figma (con su
  `node-id`) en la descripción.

## 7. Crear las Tasks (solo con el «sí» del usuario)
Muestra las Tasks numeradas (brechas y consultas) con su texto exacto y las imágenes que lleva cada una, y pregunta:
«¿Creo estas Tasks como hijas del PBI <id>? (sí a todas / sí 1,3 / no)». Con el «sí»:
1. Crea cada Task con `wit_work_item_write` (tipo `Task`, título, descripción, area e iteration del PBI).
2. Vincúlala al PBI como hija (`wit_work_item_link_write`, relación Parent/Child), o crea la hija directamente si el MCP
   tiene esa operación.
3. Adjunta sus imágenes (§6).
4. El harness pide la confirmación de cada escritura: muestra la acción exacta y reintenta igual tras el «sí».

Nunca cambies el estado del PBI, sus asignaciones ni otros work items. Si el gestor no es Azure Boards o no hay MCP,
entrega las Tasks como texto listo para copiar, con las rutas de sus imágenes.

## 8. Cierre
Informa: fuentes leídas (work items, páginas de wiki, frames) y las que no se pudieron leer, veredicto, matriz,
tablas de diseño por frame, bugs con severidad, Tasks creadas (id y título) o propuestas, la Task de consultas con las preguntas abiertas,
imágenes adjuntadas o pendientes de adjuntar a mano, pendientes manuales y lo
que no se pudo verificar y por qué. Si hay bugs críticos o altos, ofrece corregirlos ahora (`sdd-fix`) además de
dejarlos como Task.
