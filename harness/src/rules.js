'use strict';
// Fuente ÚNICA de las reglas de comandos. La usan el harness (policy.js) y el instalador
// (permisos de Claude Code y OpenCode), así ambos aplican exactamente lo mismo.

// Git: lectura libre.
const GIT_READ = ['status', 'diff', 'log', 'show', 'blame', 'ls-files', 'ls-tree', 'grep', 'rev-parse', 'describe', 'shortlog',
  'cat-file', 'merge-base', 'for-each-ref', 'name-rev', 'remote -v', 'remote show', 'branch --list', 'branch -a', 'branch -r',
  'branch -v', 'branch -vv', 'branch --show-current', 'stash list', 'stash show', 'worktree list', 'config --get', 'config --list', 'reflog show',
  'config --get-all', 'config --get-regexp', 'config -l', 'ls-remote', 'rev-list', 'show-ref', 'check-ignore', 'check-attr', 'diff-tree',
  'diff-index', 'diff-files', 'range-diff', 'cherry', 'count-objects', 'help'];

// Git local y recuperable: sin confirmación (no descarta trabajo, no toca el remoto ni crea commits; se deshace con git).
// add (se quita con «restore --staged»), fetch (solo actualiza las referencias remotas), stash push/save (se recupera
// con «stash pop») y worktree add (carpeta nueva con su rama). Lo demás de GIT_WRITE sigue con confirmación.
const GIT_LOCAL = ['add', 'fetch', 'stash push', 'stash save', 'worktree add'];

// Git: crear commits, solo con confirmación del usuario (decisión crítica; el agente muestra antes el mensaje y el efecto).
const GIT_COMMIT = ['commit', 'commit-tree'];

// Herramientas que crean commits por su cuenta (versionado y releases): también con confirmación del usuario.
const COMMIT_TOOLS = ['npm version', 'yarn version', 'pnpm version', 'bun pm version', 'lerna version', 'lerna publish', 'npx lerna version', 'npx lerna publish',
  'npx standard-version', 'standard-version', 'npx release-it', 'release-it', 'npx semantic-release', 'semantic-release', 'npx commitizen', 'npx cz', 'cz commit', 'npx git-cz', 'git-cz',
  'npx changeset publish', 'mvn release:prepare', 'cargo release'];

// Git: el resto de la escritura, solo con confirmación del usuario (decisión crítica).
const GIT_WRITE = ['push', 'pull', 'merge', 'rebase', 'reset', 'checkout', 'switch', 'restore', 'rm', 'mv',
  'cherry-pick', 'revert', 'clean', 'am', 'apply', 'commit-tree', 'update-ref', 'update-index', 'filter-branch', 'filter-repo',
  'gc', 'prune', 'init', 'submodule add', 'submodule update', 'submodule deinit', 'worktree remove', 'worktree prune',
  'remote add', 'remote remove', 'remote rm', 'remote rename', 'remote set-url', 'remote prune', 'notes add', 'notes remove', 'replace',
  'reflog expire', 'reflog delete', 'stash pop', 'stash apply', 'stash drop', 'stash clear', 'stash create', 'stash store',
  'tag -a', 'tag -s', 'tag -d', 'tag -f', 'tag --delete', 'tag --force', 'branch -d', 'branch -D', 'branch -m', 'branch -M', 'branch -c', 'branch -C',
  'branch --delete', 'branch --move', 'branch --copy', 'branch -f', 'branch --force', 'branch -u', 'branch --set-upstream-to', 'branch --unset-upstream'];

// GitHub / GitLab CLI.
const FORGE_READ = ['gh pr view', 'gh pr list', 'gh pr diff', 'gh pr checks', 'gh pr status', 'gh issue view', 'gh issue list', 'gh issue status',
  'gh repo view', 'gh run list', 'gh run view', 'gh release list', 'gh release view', 'gh search', 'glab mr view', 'glab mr list', 'glab mr diff',
  'glab issue view', 'glab issue list', 'glab repo view', 'glab ci list', 'glab ci view'];
const FORGE_WRITE = ['gh pr create', 'gh pr merge', 'gh pr close', 'gh pr reopen', 'gh pr edit', 'gh pr comment', 'gh pr review', 'gh pr checkout', 'gh pr ready',
  'gh issue create', 'gh issue close', 'gh issue reopen', 'gh issue edit', 'gh issue comment', 'gh issue delete', 'gh issue transfer', 'gh issue lock',
  'gh release create', 'gh release delete', 'gh release edit', 'gh release upload', 'gh repo create', 'gh repo delete', 'gh repo fork', 'gh repo edit',
  'gh repo rename', 'gh repo archive', 'gh workflow run', 'gh run rerun', 'gh run cancel', 'gh secret set', 'gh variable set',
  'glab mr create', 'glab mr merge', 'glab mr close', 'glab mr approve', 'glab mr note', 'glab mr update', 'glab issue create', 'glab issue close',
  'glab issue note', 'glab issue update', 'glab release create', 'glab ci run'];

// Git que descarta trabajo o reescribe el remoto: se confirma con una advertencia explícita.
const GIT_DESTRUCTIVE = [/^git (?:-\S+ )*push\b.*\s(?:-f|--force|--force-with-lease|--mirror|--delete|-d)(?:[\s=]|$)/i, /^git (?:-\S+ )*push\b.*\s\+\S/i,
  /^git (?:-\S+ )*reset\b.*--hard/i, /^git (?:-\S+ )*clean\b/i, /^git (?:-\S+ )*checkout\b.*\s(?:--\s+)?\.(?:\s|$)/i, /^git (?:-\S+ )*restore\b/i,
  /^git (?:-\S+ )*stash (?:drop|clear)\b/i, /^git (?:-\S+ )*commit\b.*\s--amend\b/i, /^git (?:-\S+ )*branch\b.*\s-D\b/, /^git (?:-\S+ )*(?:filter-branch|filter-repo|reflog (?:expire|delete)|gc|prune)\b/i];

// Gestión de servidores MCP desde la terminal: listar es libre; agregar, quitar o autenticar pide confirmación.
const MCP_READ = /^(?:npx\s+(?:-y\s+)?@?[\w/.-]+\s+)?(?:claude|codex|gemini|opencode|cursor-agent|copilot)\s+mcp\s+(?:list|get|ls|show|status)\b/i;
const MCP_MANAGE = /^(?:(?:claude|codex|gemini|opencode|cursor-agent|copilot)\s+mcp\s+(?:add|add-json|add-from-claude-desktop|remove|rm|login|logout|auth|enable|disable|reset-project-choices)\b|code(?:-insiders)?\s+--add-mcp\b)/i;

// Infraestructura, bases de datos y entornos reales: siempre con aprobación (decisión crítica).
const INFRA_ASK = ['kubectl', 'oc', 'helm', 'terraform', 'tofu', 'docker push', 'docker login', 'npm publish', 'yarn publish', 'pnpm publish', 'twine upload', 'cargo publish', 'gem push', 'dotnet nuget push', 'consul', 'vault', 'az', 'aws', 'gcloud', 'psql', 'sqlcmd', 'mysql', 'mongosh', 'redis-cli',
  'mongo', 'mariadb', 'sqlite3', 'cqlsh', 'clickhouse-client', 'dropdb', 'dropuser', 'pg_restore'];

// Borrar o reiniciar una base de datos con un ORM, una herramienta de migraciones, Docker o un script del proyecto:
// decisión crítica, como un cliente de base de datos. Se revisa sobre el comando normalizado (en minúsculas).
const DB_DESTRUCTIVE = [
  /\bprisma\s+migrate\s+reset\b/, /\bprisma\s+db\s+push\b.*\s--(force-reset|accept-data-loss)\b/,
  /\bace\s+(migration:(fresh|reset|rollback|refresh)|db:(wipe|seed))\b/,
  /\btypeorm(?:-ts-node-\w+)?\s+(schema:(drop|sync)|migration:revert)\b/,
  /\bsequelize(?:-cli)?\s+db:(drop|migrate:undo(?::all)?|seed:undo(?::all)?)\b/,
  /\bknex\s+migrate:(rollback|down)\b/,
  /\bdotnet\s+ef\s+(database\s+drop|migrations\s+remove)\b/,
  /\b(rails|rake)\s+db:(drop|reset|purge|schema:load)\b/, /\bartisan\s+(migrate:(fresh|reset|rollback|refresh)|db:wipe)\b/,
  /\bdocker(?:-compose|\s+compose)\s+down\b.*\s(-v|--volumes)\b/, /\bdocker\s+(volume\s+(rm|prune)|system\s+prune)\b/,
  // Scripts del proyecto con nombre de reinicio de datos (npm run db:reset, pnpm db:drop, yarn seed…). Heurística por el nombre.
  /^(?:npm|pnpm|yarn|bun)\s+(?:run(?:-script)?\s+)?(?:-\S+\s+)*[\w:./-]*(?:drop|reset|wipe|fresh|purge|truncate|seed)[\w:./-]*(?:\s|$)/,
];

// Borrar archivos o datos: decisión crítica.
const DELETE_ASK = ['rm', 'rmdir', 'del', 'erase', 'rd', 'unlink', 'shred', 'remove-item', 'ri'];

// Instalar/agregar dependencias: decisión crítica.
const DEPS_ASK = ['npm install', 'npm i', 'npm add', 'npm uninstall', 'pnpm add', 'pnpm install', 'pnpm remove', 'yarn add', 'yarn remove',
  'go get', 'go install', 'pip install', 'composer require', 'dotnet add', 'npx expo install', 'pod install', 'pod update'];

// Sensores y lectura: permitidos sin preguntar (tests, lint, build, inspección).
const SAFE_COMMANDS = [
  // Node / JS / TS
  'npm test', 'npm run test', 'npm run lint', 'npm run build', 'npm run typecheck', 'npm run type-check', 'npm audit', 'npm ls', 'npm outdated', 'npm view',
  'pnpm test', 'pnpm run test', 'pnpm run lint', 'pnpm run build', 'pnpm lint', 'pnpm exec vitest', 'pnpm exec jest', 'pnpm exec playwright test', 'pnpm exec tsc --noemit', 'pnpm exec eslint',
  'yarn test', 'yarn lint', 'yarn build', 'yarn vitest', 'yarn jest', 'yarn tsc --noemit', 'yarn eslint',
  'bun test', 'bun run test', 'bun run lint', 'bun run build',
  'npx vitest', 'npx jest', 'npx playwright test', 'npx tsc --noEmit', 'npx eslint', 'npx stylelint', 'npx prettier --check', 'node --test',
  'ng test', 'ng lint', 'ng build', 'ng version', 'npx ng test', 'npx ng lint', 'npx ng build', 'npx ng version', 'node ace test',
  // Go
  'go test', 'go vet', 'go build', 'go list', 'go version', 'go env', 'golangci-lint run', 'govulncheck', 'gosec',
  // Android / iOS
  'gradlew test', './gradlew test', 'gradlew.bat test', 'gradlew lint', './gradlew lint', 'gradlew.bat lint', './gradlew assembledebug', 'gradlew assembledebug', 'gradlew.bat assembledebug',
  'xcodebuild -list', 'xcodebuild test', 'swift test', 'swift build',
  // Seguridad, contenedores e inspección
  'semgrep scan', 'docker ps', 'docker images', 'node --version', 'npm --version', 'node -v', 'npm -v', 'git --version', 'git version',
  // Lectura y navegación (sed y find se evalúan aparte: solo sus formas de lectura)
  'cd', 'pushd', 'popd', 'set-location', 'ls', 'dir', 'pwd', 'cat', 'type', 'head', 'tail', 'wc', 'echo', 'rg', 'grep', 'findstr', 'tree', 'which', 'where', 'uname',
  'nl', 'cut', 'sort', 'uniq', 'diff', 'stat', 'file', 'du', 'get-childitem', 'get-content', 'select-string', 'get-location',
];

// Patrones destructivos que se bloquean siempre.
const DANGEROUS = [
  /\brm\s+(-[a-z]*r[a-z]*f|-[a-z]*f[a-z]*r)[a-z]*\s+(\/|~|\$home|\*)(\s|$)/i,
  /\bremove-item\b.*-recurse.*\s([a-z]:\\?|\\)(\s|$)/i,
  /\bformat\s+[a-z]:/i, /\bmkfs(\.\w+)?\b/i, /\bdd\s+if=/i, /\b(shutdown|reboot|halt|poweroff)\b/i,
  /:\(\)\s*\{\s*:\|:&\s*\};:/, /\bchmod\s+-r\s+777\s+\//i,
  /\b(curl|wget|iwr|invoke-webrequest)\b[^|]*\|\s*(sh|bash|zsh|pwsh|powershell|iex|invoke-expression)\b/i,
  />\s*\/dev\/sd[a-z]/i,
];

// Archivos con secretos: no se leen ni se escriben (salvo configuración explícita).
const SECRET_FILES = [/(^|[\\/])\.env(\.[^\\/]*)?$/i, /\.pem$/i, /\.key$/i, /\.pfx$/i, /\.p12$/i, /(^|[\\/])id_(rsa|ed25519|ecdsa)(\.pub)?$/i, /(^|[\\/])\.npmrc$/i, /[\\/]credentials$/i, /(^|[\\/])credentials\.json$/i, /[\\/]\.sdd-orquestador[\\/](credenciales[\\/]|clave-aprobaciones$)/i];
// Permitidos aunque parezcan secretos: plantillas sin valores.
const SECRET_EXCEPTIONS = [/\.env\.(example|sample|template)$/i];

// Scripts propios del orquestador (estado, memoria, diagnóstico, registro del trabajo): el permiso nativo de cada
// asistente los deja correr sin preguntar. Se escriben con la ruta real (`node "<SDD_HOME>/bin/<script>"`), nunca con
// $HOME: los permisos nativos comparan el texto del comando y $HOME no existe en cmd.exe.
const OWN_SCRIPTS = ['sdd-harness.js', 'sdd-state.js', 'sdd-status.js', 'sdd-memory.js', 'sdd-context.js', 'sdd-workspace.js', 'sdd-improve.js', 'to-md.js', 'new-change.js'];
// Subcomandos de sdd-harness que decide solo el usuario: ningún permiso nativo los preaprueba (y el harness los bloquea
// si los intenta el agente). Lo que cambia el proyecto con una bandera (deshacer --confirmar, perfil … --confirmar,
// workspace --aplicar, worktree) lo confirma el propio harness en todos los clientes.
const HARNESS_USER_ONLY = ['aprobar', 'directo', 'liberar', 'excepcion', 'excepción', 'apagar', 'encender', 'trabajo aceptar', 'trabajo descartar'];

module.exports = { GIT_READ, GIT_LOCAL, GIT_COMMIT, COMMIT_TOOLS, GIT_WRITE, GIT_DESTRUCTIVE, MCP_READ, MCP_MANAGE, FORGE_READ, FORGE_WRITE, INFRA_ASK, DB_DESTRUCTIVE, DELETE_ASK, DEPS_ASK, SAFE_COMMANDS, DANGEROUS, SECRET_FILES, SECRET_EXCEPTIONS, OWN_SCRIPTS, HARNESS_USER_ONLY };
