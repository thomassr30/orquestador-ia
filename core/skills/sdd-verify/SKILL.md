---
name: sdd-verify
description: Verifica el cambio contra spec, diseño y quality gates ejecutando tests, lint, seguridad y accesibilidad. Usar en la fase verify del flujo SDD.
---
# Verificar

ENTRADA: plan aprobado, requisitos y tareas (en el mensaje). SALIDA: informe en tu respuesta (no crees archivo salvo que el usuario lo pida).

## Ejecutar (comandos desde el stack detectado; si no existen, los scripts del proyecto)
1. Tests de todo el proyecto (unit + integración) y los del plan (e2e, a11y, etc.). Mobile: ver `test-mobile` (iOS requiere macOS/Xcode; si no está disponible → "no medido" con motivo).
2. Lint / type-check / build.
3. Seguridad según skill `test-security` (dependencias + SAST rápido).
3a. **Revisión de seguridad del desarrollo** con la skill `security-audit` (Cloudflare) en **modo guía**, acotada a lo
   modificado (`git diff` contra la base, solo lectura): por cada archivo tocado, qué fronteras de confianza cruza
   (entrada del usuario, autenticación y permisos, datos de otros usuarios o inquilinos, secretos, llamadas a otros
   servicios, archivos, IA/LLM) y si el cambio abre una vulnerabilidad real, con evidencia archivo:línea. Carga solo
   las guías de la skill que correspondan a lo tocado (p. ej. `WEB-PROTOCOL-AND-AUTH.md` para un endpoint,
   `CLIENT-SIDE.md` para UI, `AI-AND-LLM.md` si hay un modelo). **No** corras la auditoría completa de seis fases, no
   escribas archivos ni ejecutes código del proyecto para esto: eso solo cuando el usuario pide una auditoría.
   Clasifica cada hallazgo como confirmado (evidencia en el código) o por validar (falta ejecutar o un dato), con
   severidad. Sin hallazgos, dilo así («sin hallazgos en lo modificado»), con la lista de fronteras revisadas.
3b. Si hubo cambios de UI web y la app corre en local: verificación visual con `browser-automation` (`references/visual-check.md`); incluye lo observado en las capturas. Si no se puede levantar la app, "no medido" con motivo.
3c. En tareas de interfaz comprueba los controles `visual`, `a11y` y `e2e`. Se pueden declarar como scripts npm `test:visual`, `test:a11y` y `test:e2e`. Incluye estados vacío, error y carga, navegación por teclado y tamaños móvil y escritorio. Corrige y vuelve a verificar. Si falta un control, informa qué falta y avanza en tareas independientes.
4. Cobertura del código modificado si el runner la soporta.

## Quality gates (todos deben cumplirse)
- [ ] Todos los tests en verde
- [ ] Cobertura ≥ 80% en código modificado (si es medible)
- [ ] 0 errores de lint / type-check; build OK
- [ ] 0 vulnerabilidades altas/críticas nuevas (dependencias, SAST y hallazgos confirmados de `security-audit`)
- [ ] 0 violaciones graves de accesibilidad (si hubo UI)
- [ ] Cada REQ de los requisitos trazado a ≥1 test que pasa
- [ ] Los archivos modificados son los del plan (revísalo con `git status`/`git diff --stat`, solo lectura)

```
Verificación — APROBADO | RECHAZADO
## Gates (gate | resultado | evidencia)
## Seguridad (security-audit, modo guía): fronteras revisadas · hallazgos (severidad, confirmado/por validar, archivo:línea, corrección)
## Trazabilidad REQ → test → estado
## Fallos (archivo:línea, mensaje, causa probable, tarea responsable)
## Observaciones (no bloqueantes)
```
Gates "no medidos": intenta SIEMPRE build, audit y cobertura con los comandos del proyecto antes de marcarlos "no medido"; si no se pueden, indica el motivo exacto (comando inexistente, herramienta no instalada, error).
NO corrijas código: solo reportas. Entrega veredicto, gates con evidencia, fallos y tareas a corregir, con lo necesario para actuar.
