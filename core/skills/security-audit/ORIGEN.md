# Origen de esta skill

- **Fuente**: https://github.com/cloudflare/security-audit-skill (carpeta `skills/security-audit/`).
- **Commit copiado**: `c1c8a8c1471069fb0e188eeaff69b8e8db6564a8`, el 2026-11-20.
- **Licencia**: MIT, © Cloudflare, Inc. (ver `LICENSE`, copiado de la raíz del repositorio original).
- **Cambios**: ninguno. Todos los archivos son copia exacta del commit indicado; solo se agregaron `LICENSE` y este
  archivo.
- **Revisión antes de incluirla**: se leyeron completos los 20 archivos. Los validadores (`validate-findings.cjs`,
  `validate-coverage-ledger.cjs`) solo usan `fs`, `path` y `util`: leen el JSON que reciben y no escriben, no usan la
  red ni ejecutan comandos. Sus tests crean y borran archivos solo en una carpeta temporal del sistema.

## Cómo la usa el orquestador
- **Al final de cada desarrollo**, en **modo guía** sobre lo modificado (`sdd-verify` paso 3a): sin archivos, sin
  ejecutar código del proyecto y sin la auditoría de seis fases.
- **Auditoría completa** solo cuando el usuario la pide. Antes de empezar, el orquestador confirma con el usuario la
  carpeta de salida (por defecto `~/security-audit-skill/<repo>/run-<N>`, fuera del repositorio). Las confirmaciones
  y bloqueos del harness mandan sobre la indicación de la skill de no detenerse a mitad de fase.

## Limitación conocida en Windows
Los validadores abren los archivos con `fs.constants.O_NOFOLLOW | O_NONBLOCK`, que no existen en Windows: allí
rechazan cualquier entrada y 7 de los 65 tests de la skill fallan. El modo guía no los usa, así que no le afecta.
La auditoría completa no puede llegar a su estado final («ambos validadores pasan») en Windows: córrela en WSL o Linux.

## Cómo actualizarla
1. Toma el commit nuevo de `skills/security-audit/` en el repositorio original y lee el diff completo (en especial
   los `.cjs` y cualquier instrucción nueva que mande a escribir, ejecutar o enviar datos).
2. Reemplaza los archivos de esta carpeta, conservando `LICENSE` (actualízalo si cambió) y este `ORIGEN.md` con el
   commit y la fecha nuevos.
3. En Linux o WSL: `node --test core/skills/security-audit/*.test.cjs`.
4. Reinstala: `node install.js`.
