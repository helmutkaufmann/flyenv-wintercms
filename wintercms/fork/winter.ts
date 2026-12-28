// Winter CMS operations. Only Node built-ins, so it can be tested without FlyEnv.
// Every command is spawned with an argument array; no shell is involved.
import { spawn } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync } from 'node:fs'
import { copyFile, cp, mkdir, mkdtemp, readdir, readFile, rm, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { basename, delimiter, dirname, isAbsolute, join, resolve } from 'node:path'
import {
  type CopyRequest,
  type CreateRequest,
  type ProjectContents,
  type InstanceAction,
  type InstanceInfo,
  LOGIN_PATTERN,
  PACKAGE_PATTERN
} from '../shared'

// Winter 1.2 (stable) requires composer/installers 1.11, which Composer blocks because of a
// security advisory (PKSA-34nn-8jjm-w4x3). 1.3 is the development branch and resolves cleanly.
const WINTER_VERSION = 'dev-wip/1.3'

export interface Context {
  env: NodeJS.ProcessEnv
  log: (line: string) => void
}

export function run(
  ctx: Context,
  file: string,
  args: string[],
  cwd: string,
  extraEnv: NodeJS.ProcessEnv = {}
): Promise<string> {
  return new Promise((done, fail) => {
    const child = spawn(file, args, {
      cwd,
      env: { ...ctx.env, ...extraEnv, COMPOSER_NO_INTERACTION: '1', GIT_TERMINAL_PROMPT: '0' },
      stdio: ['ignore', 'pipe', 'pipe']
    })
    let output = ''
    const collect = (data: Buffer) => {
      const text = data.toString()
      output = (output + text).slice(-100_000)
      ctx.log(text)
    }
    child.stdout.on('data', collect)
    child.stderr.on('data', collect)
    child.once('error', fail)
    child.once('close', (code) => {
      if (code === 0) done(output)
      else
        fail(
          new Error(
            `${basename(file)} ${args.slice(0, 3).join(' ')} (exit ${code})\n${output.slice(-2000)}`
          )
        )
    })
  })
}

export function findComposer(env: NodeJS.ProcessEnv): string {
  for (const dir of (env.PATH ?? '').split(delimiter).filter(Boolean)) {
    for (const name of ['composer', 'composer.phar']) {
      const file = join(dir, name)
      if (existsSync(file)) return file
    }
  }
  throw new Error('composerMissing')
}

export const isWinterProject = (path: string) =>
  existsSync(join(path, 'artisan')) && existsSync(join(path, 'modules', 'system'))

function assertProject(path: string) {
  if (!isAbsolute(path) || !isWinterProject(path)) throw new Error('notWinterProject')
}

const artisan = (ctx: Context, php: string, path: string, ...args: string[]) =>
  run(ctx, php, ['artisan', ...args, '--no-interaction'], path)

const composer = (ctx: Context, php: string, cwd: string, ...args: string[]) =>
  run(ctx, php, [findComposer(ctx.env), ...args, '--no-interaction'], cwd)

async function runPhpScript(
  ctx: Context,
  php: string,
  path: string,
  code: string,
  env: NodeJS.ProcessEnv = {}
): Promise<string> {
  // The script lives outside the web root and receives secrets only via the environment.
  const dir = await mkdtemp(join(tmpdir(), 'flyenv-winter-'))
  try {
    const file = join(dir, 'script.php')
    await writeFile(
      file,
      `<?php
require getcwd() . '/bootstrap/autoload.php';
$app = require getcwd() . '/bootstrap/app.php';
$app->make(Illuminate\\Contracts\\Console\\Kernel::class)->bootstrap();
${code}
`,
      { mode: 0o600 }
    )
    return await run(ctx, php, [file], path, env)
  } finally {
    await rm(dir, { recursive: true, force: true })
  }
}

// Winter seeds an "admin" account with a random password, so update it instead of skipping.
const ADMIN_SCRIPT = `
$login = getenv('WINTER_ADMIN_LOGIN');
$user = Backend\\Models\\User::where('login', $login)->first()
    ?: Backend\\Models\\User::where('login', 'admin')->first()
    ?: new Backend\\Models\\User(['first_name' => 'Admin', 'last_name' => 'User']);
$user->login = $login;
$user->email = getenv('WINTER_ADMIN_EMAIL');
$user->password = getenv('WINTER_ADMIN_PASSWORD');
$user->password_confirmation = getenv('WINTER_ADMIN_PASSWORD');
$user->is_superuser = true;
$user->is_activated = true;
$user->forceSave();
`

async function aliasWinterModules(path: string) {
  const file = join(path, 'composer.json')
  const json = JSON.parse(await readFile(file, 'utf8'))
  for (const name of ['storm', 'wn-system-module', 'wn-backend-module', 'wn-cms-module']) {
    json.require[`winter/${name}`] = `${WINTER_VERSION} as dev-develop`
  }
  await writeFile(file, JSON.stringify(json, null, 4) + '\n')
}

const readJson = async (file: string) => JSON.parse(await readFile(file, 'utf8'))

// Winter itself and the platform stay as the target project defines them.
const KEPT_PACKAGES =
  /^(php|ext-.+|lib-.+|composer-.+|laravel\/framework|winter\/(storm|wn-(system|backend|cms)-module))$/

async function sourceComposer(file: string) {
  if (!isAbsolute(file) || !existsSync(file)) throw new Error('invalidComposerFile')
  try {
    const json = await readJson(file)
    if (!json || typeof json !== 'object' || Array.isArray(json)) throw new Error()
    return json
  } catch {
    throw new Error('invalidComposerFile')
  }
}

/**
 * Copies requirements, repositories, allowed Composer plugins and auth.json from another
 * project. Scripts, audit and TLS settings are deliberately not copied.
 */
export async function mergeComposer(ctx: Context, path: string, sourceFile: string) {
  const source = await sourceComposer(sourceFile)
  const sourceDir = dirname(sourceFile)
  const file = join(path, 'composer.json')
  const target = await readJson(file)

  for (const key of ['require', 'require-dev']) {
    for (const [name, version] of Object.entries(source[key] ?? {})) {
      if (KEPT_PACKAGES.test(name) || typeof version !== 'string') continue
      target[key] = { ...target[key], [name]: version }
      ctx.log(`${key}: ${name} ${version}\n`)
    }
  }

  mergeRepositories(source, sourceDir, target)

  const allow = source.config?.['allow-plugins']
  if (allow && typeof allow === 'object') {
    target.config = { ...target.config }
    target.config['allow-plugins'] = { ...allow, ...target.config['allow-plugins'] }
  }
  if (source['minimum-stability']) {
    target['minimum-stability'] = source['minimum-stability']
    target['prefer-stable'] = true
  }
  await writeFile(file, JSON.stringify(target, null, 4) + '\n')

  await copyAuth(ctx, sourceDir, path)
}

function mergeRepositories(source: any, sourceDir: string, target: any) {
  const list = (value: any): any[] =>
    Array.isArray(value)
      ? value
      : Object.entries(value ?? {}).map(([name, repo]) =>
          repo === false ? { [name]: false } : { name, ...(repo as object) }
        )
  const repositories = list(target.repositories)
  const known = new Set(repositories.map((repo) => repo.url))
  for (const repo of list(source.repositories)) {
    if (typeof repo.url === 'string' && repo.type === 'path')
      repo.url = resolve(sourceDir, repo.url)
    if (repo.url && known.has(repo.url)) continue
    known.add(repo.url)
    repositories.push(repo)
  }
  if (repositories.length) target.repositories = repositories
}

/** Credentials for private repositories. Never logged. */
async function copyAuth(ctx: Context, sourceDir: string, path: string) {
  const auth = join(sourceDir, 'auth.json')
  if (!existsSync(auth)) return
  const targetAuth = join(path, 'auth.json')
  const merged = await readJson(auth)
  if (existsSync(targetAuth)) {
    for (const [key, value] of Object.entries(await readJson(targetAuth))) {
      merged[key] = { ...merged[key], ...(value as object) }
    }
  }
  await writeFile(targetAuth, JSON.stringify(merged, null, 4) + '\n', { mode: 0o600 })
  ctx.log('auth.json copied\n')
}

async function installedPackages(path: string): Promise<any[]> {
  const file = join(path, 'vendor/composer/installed.json')
  if (!existsSync(file)) return []
  const json = await readJson(file)
  return json.packages ?? json
}

/**
 * Plugins the source got through Composer are required with Composer in the target; returns
 * the others, which have to be copied. Libraries those declare are required as well.
 */
async function composerPlugins(
  ctx: Context,
  php: string,
  path: string,
  sourcePath: string,
  plugins: string[]
): Promise<string[]> {
  if (!plugins.length) return []
  const managed = new Map<string, any>()
  for (const pkg of await installedPackages(sourcePath)) {
    const dir = pkg['install-path']
    if (dir) managed.set(resolve(sourcePath, 'vendor/composer', dir), pkg)
  }
  const present = new Set<string>()
  for (const pkg of await installedPackages(path)) {
    present.add(pkg.name)
    for (const name of Object.keys(pkg.replace ?? {})) present.add(name)
  }
  const source = existsSync(join(sourcePath, 'composer.json'))
    ? await readJson(join(sourcePath, 'composer.json'))
    : {}

  const local: string[] = []
  const wanted: string[] = []
  for (const plugin of plugins) {
    const pkg = managed.get(resolve(sourcePath, 'plugins', plugin))
    if (!pkg) local.push(plugin)
    else if (present.has(pkg.name)) ctx.log(`${pkg.name}: already installed\n`)
    else wanted.push(`${pkg.name}:${source.require?.[pkg.name] ?? pkg.version}`)
  }

  // Names of the source's own plugins: these are copied, never fetched as libraries.
  const own = new Set<string>()
  const libraries = new Map<string, string>()
  for (const plugin of (await projectContents(sourcePath)).plugins) {
    const file = join(sourcePath, 'plugins', plugin, 'composer.json')
    if (managed.has(resolve(sourcePath, 'plugins', plugin)) || !existsSync(file)) continue
    const json = await readJson(file).catch(() => ({}))
    if (json.name) own.add(json.name)
    if (!local.includes(plugin)) continue
    for (const [name, version] of Object.entries(json.require ?? {})) {
      if (!name.includes('/') || KEPT_PACKAGES.test(name) || name === 'composer/installers')
        continue
      if (!present.has(name) && typeof version === 'string') libraries.set(name, version)
    }
  }
  const needed = [...libraries]
    .filter(([name]) => !own.has(name))
    .map(([name, version]) => `${name}:${version}`)

  if (wanted.length) {
    const file = join(path, 'composer.json')
    const target = await readJson(file)
    mergeRepositories(source, sourcePath, target)
    await writeFile(file, JSON.stringify(target, null, 4) + '\n')
    await copyAuth(ctx, sourcePath, path)
    await composer(ctx, php, path, 'require', '--with-all-dependencies', ...wanted)
  }
  if (needed.length) {
    const add = (...names: string[]) =>
      composer(ctx, php, path, 'require', '--with-all-dependencies', ...names)
    // One conflicting library must not keep the others out.
    await add(...needed).catch(async () => {
      for (const name of needed) {
        await add(name).catch(() => ctx.log(`WARNING: could not install ${name}\n`))
      }
    })
  }
  return local
}

async function snapshot(path: string, names: string[]) {
  const files = await Promise.all(
    names.map(async (name) => {
      const file = join(path, name)
      return { file, data: existsSync(file) ? await readFile(file) : undefined }
    })
  )
  return async () => {
    for (const { file, data } of files) {
      if (data) await writeFile(file, data)
      else await rm(file, { force: true })
    }
  }
}

// Mailpit's default SMTP listener. It needs no login and no encryption.
const MAILPIT_ENV: Record<string, string> = {
  MAIL_MAILER: 'smtp',
  MAIL_HOST: '127.0.0.1',
  MAIL_PORT: '1025',
  MAIL_USERNAME: 'null',
  MAIL_PASSWORD: 'null',
  MAIL_ENCRYPTION: 'null'
}

/** Points the project's .env at Mailpit and leaves every other line as it is. */
export async function useMailpit(path: string) {
  const file = join(path, '.env')
  if (!existsSync(file)) throw new Error('envMissing')
  let env = await readFile(file, 'utf8')
  const values = { ...MAILPIT_ENV }
  // Older projects select the transport with MAIL_DRIVER.
  if (/^MAIL_DRIVER=/m.test(env)) values.MAIL_DRIVER = 'smtp'
  for (const [key, value] of Object.entries(values)) {
    const line = new RegExp(`^${key}=.*$`, 'gm')
    if (line.test(env)) env = env.replace(line, `${key}=${value}`)
    else env = `${env.replace(/\n*$/, '\n')}${key}=${value}\n`
  }
  await writeFile(file, env)
}

/** Plugins that are disabled in the source are disabled in the target too. */
async function copyDisabledState(ctx: Context, php: string, path: string, sourcePath: string) {
  const list = async (dir: string) => {
    const output = await artisan({ ...ctx, log: () => {} }, php, dir, 'plugin:list')
    return output.split('\n').map((row) => row.split('|').map((cell) => cell.trim()))
  }
  // Needs the source's database; without it everything stays enabled.
  const source = await list(sourcePath).catch(() => [])
  const disabled = source.filter((cells) => cells[4] === 'No').map((cells) => cells[1])
  if (!disabled.length) return
  const present = new Set((await list(path)).map((cells) => cells[1]))
  for (const code of disabled.filter((name) => present.has(name))) {
    await artisan(ctx, php, path, 'plugin:disable', code)
    ctx.log(`${code}: disabled, as in the source project\n`)
  }
}

/** winter:up, disabling a plugin whose migration fails so that the others still get theirs. */
async function migrateSkippingBroken(ctx: Context, php: string, path: string) {
  const disabled = new Set<string>()
  for (;;) {
    let output = ''
    const log = (line: string) => {
      output += line
      ctx.log(line)
    }
    try {
      await artisan({ ...ctx, log }, php, path, 'winter:up')
      return
    } catch (error) {
      const code = [...output.matchAll(/Migrating [^\n]*\((\w+\.\w+)\) plugin/g)].at(-1)?.[1]
      if (!code || disabled.has(code)) throw error
      disabled.add(code)
      await artisan(ctx, php, path, 'plugin:disable', code)
      ctx.log(`WARNING: ${code} could not be migrated and was disabled\n`)
    }
  }
}

/**
 * Block plugins with an allow-list start with every block disabled, so pages using blocks fail.
 * Only the allow-list is taken over (no other settings), and only while the target allows none.
 */
async function copyAllowedBlocks(ctx: Context, php: string, path: string, sourcePath: string) {
  const silent = { ...ctx, log: () => {} }
  try {
    const output = await runPhpScript(
      silent,
      php,
      sourcePath,
      `$found = [];
foreach (DB::table('system_settings')->get(['item', 'value']) as $row) {
    $value = json_decode($row->value ?: '', true);
    if (!is_array($value)) continue;
    $keys = array_intersect_key($value, array_flip(['allow_all_blocks', 'enabled_blocks']));
    if ($keys) $found[$row->item] = $keys;
}
echo "\\nFLYENV_JSON" . json_encode((object) $found);`
    )
    // PHP errors can leave the exit code at 0, so look for the marker itself.
    if (!output.includes('FLYENV_JSON')) throw new Error('noResult')
    const found = output.slice(output.lastIndexOf('FLYENV_JSON') + 11).trim()
    if (found === '{}') return
    await runPhpScript(
      silent,
      php,
      path,
      `foreach (json_decode(getenv('WINTER_BLOCKS'), true) as $item => $keys) {
    $row = DB::table('system_settings')->where('item', $item)->first();
    $value = $row ? (json_decode($row->value ?: '', true) ?: []) : [];
    if (!empty($value['allow_all_blocks']) || !empty($value['enabled_blocks'])) continue;
    DB::table('system_settings')->updateOrInsert(['item' => $item], ['value' => json_encode($keys + $value)]);
}`,
      { WINTER_BLOCKS: found }
    )
    await artisan(ctx, php, path, 'cache:clear')
    ctx.log('allowed blocks copied\n')
  } catch {
    ctx.log('WARNING: the allowed blocks could not be copied\n')
  }
}

/**
 * Theme settings saved in the backend live in the database, and themes may fail without them.
 * Settings the target already has are kept. The values are never logged.
 */
async function copyThemeSettings(ctx: Context, php: string, path: string, sourcePath: string) {
  const silent = { ...ctx, log: () => {} }
  try {
    const output = await runPhpScript(
      silent,
      php,
      sourcePath,
      `echo "\\nFLYENV_JSON" . DB::table('cms_theme_data')->get(['theme', 'data'])->toJson();`
    )
    if (!output.includes('FLYENV_JSON')) throw new Error('noResult')
    const rows = output.slice(output.lastIndexOf('FLYENV_JSON') + 11)
    await runPhpScript(
      silent,
      php,
      path,
      `foreach (json_decode(getenv('WINTER_THEME_DATA')) as $row) {
    if (!DB::table('cms_theme_data')->where('theme', $row->theme)->exists()) {
        DB::table('cms_theme_data')->insert(['theme' => $row->theme, 'data' => $row->data]);
    }
}`,
      { WINTER_THEME_DATA: rows }
    )
    ctx.log('theme settings copied\n')
  } catch {
    ctx.log('WARNING: theme settings could not be copied\n')
  }
}

/**
 * Copies the source's themes without content/ and meta/ and activates the source's theme.
 * Files are laid over an existing theme, so the target keeps its own content; with `replaced`
 * the previous version is saved there first.
 */
async function copyThemes(
  ctx: Context,
  php: string,
  path: string,
  sourcePath: string,
  replaced?: string
) {
  const { themes, activeTheme } = await projectContents(sourcePath, ctx, php)
  for (const theme of themes) {
    const source = join(sourcePath, 'themes', theme)
    const target = join(path, 'themes', theme)
    if (replaced && existsSync(target)) {
      await cp(target, join(replaced, 'themes', theme), { recursive: true })
      ctx.log(`themes/${theme}: previous version kept in ${replaced}\n`)
    }
    const content = new Set([join(source, 'content'), join(source, 'meta')])
    await cp(source, target, {
      recursive: true,
      dereference: true,
      filter: (file) =>
        !['node_modules', '.git', '.DS_Store'].includes(basename(file)) && !content.has(file)
    })
    ctx.log(`copied themes/${theme}\n`)
  }
  if (themes.length) await copyThemeSettings(ctx, php, path, sourcePath)
  if (activeTheme) await artisan(ctx, php, path, 'theme:use', activeTheme, '--force')
  else if (themes.length) ctx.log('WARNING: the active theme of the source could not be read\n')
}

/**
 * composer.json does not know about themes and about plugins that were put into plugins/ by hand,
 * so copy those from the project it belongs to. Plugins already present are left alone.
 */
async function copyProjectFiles(
  ctx: Context,
  php: string,
  path: string,
  composerFile: string,
  replaced?: string
) {
  const sourcePath = dirname(composerFile)
  if (resolve(sourcePath) === resolve(path) || !isWinterProject(sourcePath)) return
  const missing = (await projectContents(sourcePath)).plugins.filter(
    (plugin) => !existsSync(join(path, 'plugins', plugin))
  )
  const local = await composerPlugins(ctx, php, path, sourcePath, missing)
  for (const plugin of local) {
    await cp(join(sourcePath, 'plugins', plugin), join(path, 'plugins', plugin), {
      recursive: true,
      dereference: true,
      filter: (file) => !['node_modules', '.git', '.DS_Store'].includes(basename(file))
    })
    ctx.log(`copied plugins/${plugin}\n`)
  }
  if (local.length) await migrateSkippingBroken(ctx, php, path)
  await copyDisabledState(ctx, php, path, sourcePath)
  await copyThemes(ctx, php, path, sourcePath, replaced)
  await copyAllowedBlocks(ctx, php, path, sourcePath)
}

export async function createProject(ctx: Context, request: CreateRequest): Promise<void> {
  const path = resolve(request.path)
  if (!isAbsolute(request.path)) throw new Error('invalidPath')
  if (!LOGIN_PATTERN.test(request.adminLogin)) throw new Error('invalidLogin')
  if (!request.adminPassword || request.adminPassword.length < 8) throw new Error('weakPassword')
  if (!/^[^\s@]+@[^\s@]+$/.test(request.adminEmail)) throw new Error('invalidEmail')
  if (/["\\\r\n$]/.test(request.url)) throw new Error('invalidUrl')
  if (request.composerFile) await sourceComposer(request.composerFile)

  await mkdir(path, { recursive: true })
  if ((await readdir(path)).some((name) => name !== '.DS_Store'))
    throw new Error('directoryNotEmpty')

  await composer(
    ctx,
    request.phpBin,
    path,
    'create-project',
    'wintercms/winter',
    '.',
    WINTER_VERSION,
    '--no-scripts',
    '--no-install'
  )
  // Winter's plugins require the "dev-develop" modules; alias 1.3 so they stay installable.
  await aliasWinterModules(path)
  if (request.composerFile) await mergeComposer(ctx, path, request.composerFile)
  await composer(ctx, request.phpBin, path, 'update', '--no-scripts')

  await mkdir(join(path, 'storage', 'database'), { recursive: true })
  await writeFile(join(path, 'storage', 'database', 'database.sqlite'), '', { flag: 'a' })
  await writeFile(
    join(path, '.env'),
    [
      'APP_ENV=local',
      'APP_DEBUG=true',
      'APP_KEY=',
      `APP_URL="${request.url}"`,
      'DB_CONNECTION=sqlite',
      'DB_DATABASE="storage/database/database.sqlite"',
      'CACHE_DRIVER=file',
      'SESSION_DRIVER=file',
      'QUEUE_CONNECTION=sync',
      'MAIL_MAILER=log',
      ''
    ].join('\n'),
    { mode: 0o600 }
  )

  if (request.mailpit) await useMailpit(path)
  await artisan(ctx, request.phpBin, path, 'package:discover')
  await artisan(ctx, request.phpBin, path, 'key:generate', '--force')
  await artisan(ctx, request.phpBin, path, 'winter:up')
  await artisan(ctx, request.phpBin, path, 'winter:mirror', 'public', '--relative')
  await runPhpScript(ctx, request.phpBin, path, ADMIN_SCRIPT, {
    WINTER_ADMIN_LOGIN: request.adminLogin,
    WINTER_ADMIN_EMAIL: request.adminEmail,
    WINTER_ADMIN_PASSWORD: request.adminPassword
  })
  if (request.composerFile) {
    // Last, so that the project is usable even if one of these plugins fails to migrate.
    await copyProjectFiles(ctx, request.phpBin, path, request.composerFile)
    await remirror(ctx, request.phpBin, path)
  }
}

const INFO_SCRIPT = `
$db = config('database.default');
echo "\\nFLYENV_JSON" . json_encode([
    'database' => (string) $db,
    'sqlite' => $db === 'sqlite' ? (string) DB::connection()->getDatabaseName() : '',
    'plugins' => array_keys(System\\Classes\\PluginManager::instance()->getPlugins()),
]);
`

async function probe(ctx: Context, php: string, path: string) {
  const output = await runPhpScript({ ...ctx, log: () => {} }, php, path, INFO_SCRIPT)
  return JSON.parse(output.slice(output.lastIndexOf('FLYENV_JSON') + 11)) as {
    database: string
    sqlite: string
    plugins: string[]
  }
}

async function installedVersion(path: string): Promise<string> {
  try {
    const lock = JSON.parse(await readFile(join(path, 'composer.lock'), 'utf8'))
    return lock.packages?.find((p: any) => p.name === 'winter/wn-system-module')?.version ?? '?'
  } catch {
    return '?'
  }
}

export async function instanceInfo(ctx: Context, php: string, path: string): Promise<InstanceInfo> {
  assertProject(path)
  const { database, plugins } = await probe(ctx, php, path)
  return { winterVersion: await installedVersion(path), database, plugins: plugins.sort() }
}

const BACKUP_FILES = ['.env', 'composer.json', 'composer.lock', 'auth.json']

// Two projects may share a folder name, so the full path is part of the backup folder.
const backupDir = (root: string, path: string) =>
  join(
    root,
    `${basename(path)}-${createHash('sha1').update(resolve(path)).digest('hex').slice(0, 8)}`
  )

export async function listBackups(root: string, path: string): Promise<string[]> {
  const dir = backupDir(root, path)
  if (!existsSync(dir)) return []
  return (await readdir(dir))
    .filter((name) => /^\d{4}-/.test(name))
    .sort()
    .reverse()
}

/** Puts a backup back. The current state is backed up first. */
export async function restore(ctx: Context, php: string, path: string, root: string, name: string) {
  assertProject(path)
  if (!(await listBackups(root, path)).includes(name)) throw new Error('unknownBackup')
  const source = join(backupDir(root, path), name)
  // Resolve the database file before anything changes.
  const sqlite = join(source, 'database.sqlite')
  const database = existsSync(sqlite) ? (await probe(ctx, php, path)).sqlite : ''
  await backup(ctx, php, path, root)
  for (const file of BACKUP_FILES) {
    if (existsSync(join(source, file))) await copyFile(join(source, file), join(path, file))
  }
  if (database) {
    const target = resolve(path, database)
    for (const suffix of ['-wal', '-shm', '-journal']) await rm(target + suffix, { force: true })
    await copyFile(sqlite, target)
  }
  await composer(ctx, php, path, 'install')
  await remirror(ctx, php, path)
  await artisan(ctx, php, path, 'cache:clear')
}

const subDirs = async (dir: string) =>
  existsSync(dir)
    ? (await readdir(dir, { withFileTypes: true }))
        .filter((e) => (e.isDirectory() || e.isSymbolicLink()) && /^[\w-]+$/.test(e.name))
        .map((e) => e.name)
        .sort()
    : []

export async function projectContents(
  path: string,
  ctx?: Context,
  php?: string
): Promise<ProjectContents> {
  assertProject(path)
  const plugins: string[] = []
  for (const author of await subDirs(join(path, 'plugins'))) {
    for (const name of await subDirs(join(path, 'plugins', author))) {
      plugins.push(`${author}/${name}`)
    }
  }
  const themes = await subDirs(join(path, 'themes'))
  let activeTheme: string | undefined
  if (ctx && php) {
    // Needs the project's database; without it the user picks the theme by hand.
    const list = await artisan(ctx, php, path, 'theme:list').catch(() => '')
    activeTheme = themes.find((theme) =>
      list.split('\n').some((row) => {
        const [, name, active] = row.split('|').map((cell) => cell.trim())
        return name === theme && active === 'Yes'
      })
    )
  }
  return {
    activeTheme,
    themes,
    plugins,
    media: existsSync(join(path, 'storage', 'app', 'media'))
  }
}

/**
 * Copies themes (layouts, pages, partials, content, assets), plugins and media from another
 * project. A theme or plugin that already exists is moved to the backup folder first.
 * Database content, such as theme settings saved in the backend, is not copied.
 */
export async function copyFromProject(
  ctx: Context,
  php: string,
  path: string,
  root: string,
  request: CopyRequest
) {
  assertProject(path)
  const available = await projectContents(request.source)
  if (resolve(request.source) === resolve(path)) throw new Error('sameProject')
  const { themes, plugins, media, activate } = request
  if (
    themes.some((t) => !available.themes.includes(t)) ||
    plugins.some((p) => !available.plugins.includes(p)) ||
    (activate && !themes.includes(activate))
  ) {
    throw new Error('unknownItem')
  }
  await backup(ctx, php, path, root)
  const local = await composerPlugins(ctx, php, path, request.source, plugins)
  const replaced = join(
    backupDir(root, path),
    'replaced',
    new Date().toISOString().replace(/[:.]/g, '-')
  )
  const filter = (file: string) => !['node_modules', '.git', '.DS_Store'].includes(basename(file))
  const copy = (from: string, to: string) =>
    cp(from, to, { recursive: true, dereference: true, filter })

  // With themeOnly, the source's content stays behind and the target keeps its own.
  const CONTENT_DIRS = ['content', 'meta']
  const items = [...themes.map((t) => join('themes', t)), ...local.map((p) => join('plugins', p))]
  for (const item of items) {
    const target = join(path, item)
    const themeOnly = !!request.themeOnly && themes.some((t) => item === join('themes', t))
    const previous = join(replaced, item)
    const existed = existsSync(target)
    if (existed) {
      await copy(target, previous)
      await rm(target, { recursive: true, force: true })
      ctx.log(`${item}: previous version kept in ${replaced}\n`)
    }
    const source = join(request.source, item)
    if (themeOnly) {
      const content = new Set(CONTENT_DIRS.map((dir) => join(source, dir)))
      await cp(source, target, {
        recursive: true,
        dereference: true,
        filter: (file) => filter(file) && !content.has(file)
      })
      for (const dir of CONTENT_DIRS) {
        if (existed && existsSync(join(previous, dir))) {
          await copy(join(previous, dir), join(target, dir))
        }
      }
    } else {
      await copy(source, target)
    }
    ctx.log(`copied ${item}\n`)
  }
  if (media && available.media) {
    // Merged into the existing library; files with the same name are kept, not overwritten.
    await cp(join(request.source, 'storage/app/media'), join(path, 'storage/app/media'), {
      recursive: true,
      force: false,
      filter
    })
    ctx.log('copied media\n')
  }
  if (plugins.length) {
    await migrateSkippingBroken(ctx, php, path)
    await copyDisabledState(ctx, php, path, request.source)
  }
  if (activate) await artisan(ctx, php, path, 'theme:use', activate, '--force')
  await remirror(ctx, php, path)
  await artisan(ctx, php, path, 'cache:clear')
}

export async function mirrorPublic(ctx: Context, php: string, path: string) {
  assertProject(path)
  await artisan(ctx, php, path, 'winter:mirror', 'public', '--relative')
}

/** Copies .env, composer files and a SQLite database. Other databases are not dumped. */
export async function backup(ctx: Context, php: string, path: string, root: string) {
  assertProject(path)
  const info = await probe(ctx, php, path)
  const target = join(backupDir(root, path), new Date().toISOString().replace(/[:.]/g, '-'))
  await mkdir(target, { recursive: true, mode: 0o700 })
  for (const name of BACKUP_FILES) {
    if (existsSync(join(path, name))) await copyFile(join(path, name), join(target, name))
  }
  const sqlite = info.sqlite ? resolve(path, info.sqlite) : ''
  if (sqlite && existsSync(sqlite)) {
    // VACUUM INTO gives a consistent copy even while the site is writing.
    await runPhpScript(
      ctx,
      php,
      path,
      `DB::statement('VACUUM INTO ' . DB::getPdo()->quote(getenv('WINTER_BACKUP')));`,
      { WINTER_BACKUP: join(target, 'database.sqlite') }
    )
  }
  ctx.log(`\nBackup: ${target}\n`)
  if (!sqlite) ctx.log(`Database "${info.database}" was NOT included in this backup.\n`)
  return { target, databaseIncluded: !!sqlite }
}

// New packages bring new assets, so refresh the public/ mirror if the project uses one.
async function remirror(ctx: Context, php: string, path: string) {
  if (existsSync(join(path, 'public'))) {
    await artisan(ctx, php, path, 'winter:mirror', 'public', '--relative')
  }
}

export async function runAction(
  ctx: Context,
  action: InstanceAction,
  php: string,
  path: string,
  backupRoot: string,
  arg?: string
): Promise<void> {
  assertProject(path)
  switch (action) {
    case 'migrate':
      await artisan(ctx, php, path, 'winter:up')
      break
    case 'cacheClear':
      await artisan(ctx, php, path, 'cache:clear')
      break
    case 'backup':
      await backup(ctx, php, path, backupRoot)
      break
    case 'update':
      await backup(ctx, php, path, backupRoot)
      await composer(ctx, php, path, 'update')
      await artisan(ctx, php, path, 'winter:up')
      await remirror(ctx, php, path)
      break
    case 'require':
      if (!arg || !PACKAGE_PATTERN.test(arg)) throw new Error('invalidPackage')
      await backup(ctx, php, path, backupRoot)
      await composer(ctx, php, path, 'require', arg)
      await artisan(ctx, php, path, 'winter:up')
      await remirror(ctx, php, path)
      break
    case 'restore':
      await restore(ctx, php, path, backupRoot, arg ?? '')
      break
    case 'mailpit':
      await backup(ctx, php, path, backupRoot)
      await useMailpit(path)
      ctx.log('.env now sends mail to Mailpit (127.0.0.1:1025)\n')
      break
    case 'copy':
      await copyFromProject(ctx, php, path, backupRoot, JSON.parse(arg ?? '{}'))
      break
    case 'import': {
      await sourceComposer(arg ?? '')
      await backup(ctx, php, path, backupRoot)
      const rollback = await snapshot(path, ['composer.json', 'composer.lock', 'auth.json'])
      try {
        await mergeComposer(ctx, path, arg!)
        await composer(ctx, php, path, 'update')
      } catch (error) {
        await rollback()
        throw error
      }
      await artisan(ctx, php, path, 'winter:up')
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const replaced = join(backupDir(backupRoot, path), 'replaced', stamp)
      await copyProjectFiles(ctx, php, path, arg!, replaced)
      await remirror(ctx, php, path)
      break
    }
    default:
      throw new Error('unknownAction')
  }
}
