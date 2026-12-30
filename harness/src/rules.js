'use strict';
// Fuente ÚNICA de las reglas de comandos. La usan el harness (policy.js) y el instalador
// (permisos de Claude Code y OpenCode), así ambos aplican exactamente lo mismo.

// Git: lectura libre.
const GIT_READ = ['status', 'diff', 'log', 'show', 'blame', 'ls-files', 'ls-tree', 'grep', 'rev-parse', 'describe', 'shortlog',
  'cat-file', 'merge-base', 'for-each-ref', 'name-rev', 'remote -v', 'remote show', 'branch --list', 'branch -a', 'branch -r',
  'branch -v', 'branch -vv', 'branch --show-current', 'branch --contains', 'branch --merged', 'branch --no-merged', 'tag -l', 'tag --list',
  'stash list', 'stash show', 'worktree list', 'config --get', 'config --list', 'reflog show', 'symbolic-ref --short',
  'config --get-all', 'config --get-regexp', 'config -l', 'ls-remote', 'rev-list', 'show-ref', 'check-ignore', 'check-attr', 'diff-tree',
  'diff-index', 'diff-files', 'range-diff', 'cherry', 'count-objects', 'help'];

// Git local y recuperable: sin confirmación en ningún modo (no descarta trabajo, no toca el remoto ni crea commits).
// add (se quita con «restore --staged»), fetch (solo actualiza las referencias remotas), stash push/save (se recupera
// con «stash pop») y worktree add (carpeta nueva con su rama).
const GIT_LOCAL = ['add', 'fetch', 'stash push', 'stash save', 'worktree add'];

// Git: crear commits. Sin confirmación, pero nunca con una línea de atribución de IA en el mensaje.
const GIT_COMMIT = ['commit', 'commit-tree'];

// Git de escritura normal: sin confirmación (con permisos.confirmaciones «siempre» o modo estricto, se confirma).
// Lo que borra o descarta trabajo no está aquí: ver GIT_DELETE y gitDeletes en policy.js.
const GIT_WRITE = ['push', 'pull', 'merge', 'rebase', 'reset', 'checkout', 'switch', 'mv', 'cherry-pick', 'revert', 'am', 'apply',
  'update-index', 'init', 'submodule add', 'submodule update', 'worktree prune', 'bisect', 'lfs', 'archive', 'format-patch',
  'remote add', 'remote remove', 'remote rm', 'remote rename', 'remote set-url', 'remote prune', 'notes add', 'replace',
  'stash pop', 'stash apply', 'stash create', 'stash store', 'tag', 'branch -m', 'branch -M', 'branch -c', 'branch -C',
  'branch --move', 'branch --copy', 'branch -u', 'branch --set-upstream-to', 'branch --unset-upstream'];

// Git que escribe en archivos un contenido que viene de afuera del repositorio (un parche): antes de aprobar el plan lo
// frena el GATE, igual que una edición.
const GIT_PATCH = ['apply', 'am'];

// Git que borra o descarta trabajo, por prefijo: siempre se confirma. Lo usan los permisos nativos de cada cliente, que
// solo comparan prefijos; el harness mira además las banderas en cualquier posición (gitDeletes en policy.js).
const GIT_DELETE = ['push --force', 'push -f', 'push --force-with-lease', 'push --mirror', 'push --delete', 'push -d', 'push --prune',
  'reset --hard', 'checkout --', 'checkout .', 'checkout -f', 'checkout --force', 'switch -f', 'switch --force', 'switch --discard-changes',
  'stash drop', 'stash clear', 'branch -d', 'branch -D', 'branch --delete', 'branch -f', 'branch --force', 'tag -d', 'tag --delete', 'tag -f', 'tag --force',
  'worktree remove', 'submodule deinit', 'notes remove', 'update-ref -d', 'filter-branch', 'filter-repo', 'reflog expire', 'reflog delete', 'gc', 'prune'];
// Borran según sus opciones («restore --staged» o «rm --cached» no tocan archivos): los permisos nativos no los listan,
// salvo estas variantes sin riesgo, y decide el harness.
const GIT_DELETE_OPTIONAL = ['restore', 'rm', 'clean'];
const GIT_SAFE_VARIANTS = ['restore --staged', 'restore -S', 'rm --cached', 'clean -n', 'clean --dry-run'];

// Herramientas de versionado que solo crean commits o tags locales: como git normal.
const COMMIT_TOOLS = ['npm version', 'yarn version', 'pnpm version', 'bun pm version', 'lerna version', 'npx lerna version',
  'npx standard-version', 'standard-version', 'npx commitizen', 'npx cz', 'cz commit', 'npx git-cz', 'git-cz'];
// Herramientas que además publican el paquete o la versión: siempre con confirmación, como «npm publish».
const RELEASE_TOOLS = ['lerna publish', 'npx lerna publish', 'npx release-it', 'release-it', 'npx semantic-release', 'semantic-release',
  'npx changeset publish', 'mvn release:prepare', 'mvn release:perform', 'cargo release'];

// GitHub / GitLab CLI.
const FORGE_READ = ['gh pr view', 'gh pr list', 'gh pr diff', 'gh pr checks', 'gh pr status', 'gh issue view', 'gh issue list', 'gh issue status',
  'gh repo view', 'gh run list', 'gh run view', 'gh run watch', 'gh release list', 'gh release view', 'gh search', 'glab mr view', 'glab mr list', 'glab mr diff',
  'glab issue view', 'glab issue list', 'glab repo view', 'glab ci list', 'glab ci view'];
const FORGE_WRITE = ['gh pr create', 'gh pr merge', 'gh pr close', 'gh pr reopen', 'gh pr edit', 'gh pr comment', 'gh pr review', 'gh pr checkout', 'gh pr ready',
  'gh issue create', 'gh issue close', 'gh issue reopen', 'gh issue edit', 'gh issue comment', 'gh issue delete', 'gh issue transfer', 'gh issue lock',
  'gh release create', 'gh release delete', 'gh release edit', 'gh release upload', 'gh repo create', 'gh repo delete', 'gh repo fork', 'gh repo edit',
  'gh repo rename', 'gh repo archive', 'gh workflow run', 'gh run rerun', 'gh run cancel', 'gh secret set', 'gh variable set',
  'glab mr create', 'glab mr merge', 'glab mr close', 'glab mr approve', 'glab mr note', 'glab mr update', 'glab issue create', 'glab issue close',
  'glab issue note', 'glab issue update', 'glab release create', 'glab ci run'];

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

// Borrar archivos o datos: siempre con confirmación, también con el plan aprobado.
const DELETE_ASK = ['rm', 'rmdir', 'del', 'erase', 'rd', 'unlink', 'shred', 'remove-item', 'ri', 'trash', 'rimraf', 'npx rimraf',
  'docker rm', 'docker rmi', 'docker container rm', 'docker container prune', 'docker image rm', 'docker image prune'];
// Lo mismo en el código que se pasa en línea a un intérprete (node -e, python3 - <<EOF): es el único que está a la vista.
const DELETE_CODE = /\bshutil\.rmtree\b|\bos\.(?:remove|unlink|rmdir|removedirs)\b|\.(?:unlink|rmdir)\s*\(|\b(?:rm|rmdir|unlink)Sync\s*\(|\b(?:fs|fsp|promises)\.rm\s*\(|\bFileUtils\.(?:rm|remove)|\bFile\.(?:delete|unlink)\b|\brimraf\b|\bsend2trash\b/;

// Instalar o quitar dependencias: lo cubre el plan aprobado; sin plan, se confirma.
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
const HARNESS_USER_ONLY = ['configurar', 'ejecutar', 'entregar', 'pausar', 'reanudar', 'aprobar', 'directo', 'liberar', 'excepcion', 'excepción', 'apagar', 'encender', 'trabajo aceptar', 'trabajo descartar'];

module.exports = { GIT_READ, GIT_LOCAL, GIT_COMMIT, GIT_WRITE, GIT_PATCH, GIT_DELETE, GIT_DELETE_OPTIONAL, GIT_SAFE_VARIANTS, COMMIT_TOOLS, RELEASE_TOOLS, MCP_READ, MCP_MANAGE, FORGE_READ, FORGE_WRITE, INFRA_ASK, DB_DESTRUCTIVE, DELETE_ASK, DELETE_CODE, DEPS_ASK, SAFE_COMMANDS, DANGEROUS, SECRET_FILES, SECRET_EXCEPTIONS, OWN_SCRIPTS, HARNESS_USER_ONLY };
