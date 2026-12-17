Proyecto: C:/dev/orquestador-ia
<!-- harness:inicio (bloque automático del harness; no editar) -->
Última actividad: 2026-12-17 10:46 (claude) · Plan: aprobado
Pedido en curso: pero en caso de por ejemplo quiera eliminar la bd no lo va a dejar?
Archivos modificados en la sesión: harness/src/worktree.js, install.js, harness/test/apagado.test.js, harness/test/espacio.test.js, harness/test/hook.e2e.test.js, harness/test/git-sdd.test.js, harness/test/perfiles.test.js, harness/test/rules.test.js, harness/test/policy.test.js, harness/test/ediciones-automaticas.test.js, harness/test/install.test.js, core/rules/global.md, README.md, CHANGELOG.md, SECURITY.md (+5 más)
Sensores: aprobado — ✓ tests
<!-- harness:fin -->

Objetivo actual (2026-12-17): confirmaciones solo para lo crítico. El usuario tenía >100 confirmaciones por edición en otro proyecto (SAG multi-repo con worktrees); los eventos mostraban ~390 por git local, ~280 por ediciones en worktrees hermanos («fuera del proyecto»), ~160 por destinos con variables, más la memoria de Claude y el diálogo nativo de Claude en cada edición.

Hecho (sin commit ni instalar): core devuelve `allow` en ediciones validadas con diálogo nativo (permisos.edicionesAutomaticas, default true); policy: worktrees del repo y de los proyectos del espacio = dentro (worktree.family, sin procesos), memoria ~/.claude/projects/*/memory libre sin secretos, resolveTarget/assignments para variables; rules.GIT_LOCAL (add, fetch, stash push/save, worktree add) + crear rama libres, también en permisos nativos de install.js. Docs: global.md, README, SECURITY, CHANGELOG «Sin publicar», config/harness.json. Test nuevo ediciones-automaticas.test.js. npm test 319/319. T-01..T-04 verificadas; T-05 solo falta CA-06 (manual).

Instalado con `node install.js` el 2026-12-17 (git add/fetch/stash en allow de ~/.claude/settings.json; stash pop sigue en ask). Después (2026-12-17, sin instalar): `DB_DESTRUCTIVE` en rules.js (prisma migrate reset, ace migration:fresh/db:wipe, typeorm schema:drop, sequelize db:drop, knex rollback, dotnet ef database drop, rails/artisan, docker compose down -v, volume rm, scripts npm con drop/reset/wipe/fresh/purge/truncate/seed) + más clientes en INFRA_ASK; crítico en policy. npm test 320/320. Instalado de nuevo el 2026-12-17. Trabajo aceptado por el usuario (CA-06 en el chat) y T-01..T-05 verificadas. Único pendiente: commit (sin hacer). Nota: `checkout -b`/`switch -c` quedaron con confirmación (la regla nativa `Bash(git checkout:*)` de Claude preguntaría igual). Pendiente aparte: credencial Azure de JUNJI (ver sesiones-anteriores).

Decisiones vigentes: git local recuperable sin confirmación (decisión del usuario 2026-12-17); commit, push y lo destructivo siguen críticos. El GATE se deja como está; el harness no publica en Azure.

Dónde está lo demás: CHANGELOG.md · decisiones.md · pendientes.md · temas/sesiones-anteriores.md.
