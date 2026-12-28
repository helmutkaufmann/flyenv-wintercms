// Manual check of "copy from project" (needs PHP):
//   npx tsx plugins/wintercms/tests/copy.ts <source-project> <target-project> <backup-dir>
// Use throwaway projects: both are changed.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { cp, mkdir, readFile, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { projectContents, runAction, type Context } from '../fork/winter'

const [source, target, backups] = process.argv.slice(2)
const php = execFileSync('/usr/bin/which', ['php']).toString().trim()
let log = ''
const ctx: Context = { env: process.env, log: (line) => (log += line) }

await cp(join(source, 'themes/demo'), join(source, 'themes/mine'), { recursive: true })
await writeFile(join(source, 'themes/mine/layouts/extra.htm'), 'description = "x"\n==\nx')
await mkdir(join(source, 'storage/app/media'), { recursive: true })
await writeFile(join(source, 'storage/app/media/pic.txt'), 'x')
assert.ok((await projectContents(source)).themes.includes('mine'))

const request = { source, themes: ['mine', 'demo'], plugins: [], media: true, activate: 'mine' }
await runAction(ctx, 'copy', php, target, backups, JSON.stringify(request))
assert.ok(existsSync(join(target, 'themes/mine/layouts/extra.htm')))
assert.ok(existsSync(join(target, 'storage/app/media/pic.txt')))
assert.match(log, /themes\/demo: previous version kept/)
console.log('themes and media ok')

const bad = { ...request, themes: ['../x'], activate: undefined }
await assert.rejects(
  runAction(ctx, 'copy', php, target, backups, JSON.stringify(bad)),
  /unknownItem/
)
console.log('validation ok')

await mkdir(join(source, 'themes/mine/content'), { recursive: true })
await writeFile(join(source, 'themes/mine/content/secret.htm'), 'source text')
await mkdir(join(target, 'themes/mine/content'), { recursive: true })
await writeFile(join(target, 'themes/mine/content/own.htm'), 'target text')
const only = { ...request, themes: ['mine'], media: false, themeOnly: true }
await runAction(ctx, 'copy', php, target, backups, JSON.stringify(only))
assert.ok(!existsSync(join(target, 'themes/mine/content/secret.htm')))
assert.ok(existsSync(join(target, 'themes/mine/content/own.htm')))
assert.ok(existsSync(join(target, 'themes/mine/layouts/extra.htm')))
console.log('theme only ok')

assert.equal((await projectContents(source, ctx, php)).activeTheme, 'demo')
await runAction(
  ctx,
  'copy',
  php,
  source,
  backups,
  JSON.stringify({ ...only, source: target })
).then(async () => assert.equal((await projectContents(source, ctx, php)).activeTheme, 'mine'))
console.log('active theme ok')

// A plugin from Composer is required, a local one is copied together with its library.
execFileSync('composer', ['require', '--no-interaction', 'winter/wn-sitemap-plugin'], {
  cwd: source,
  stdio: 'ignore'
})
const own = join(source, 'plugins/acme/own')
await mkdir(own, { recursive: true })
await writeFile(
  join(own, 'Plugin.php'),
  '<?php namespace Acme\\Own; class Plugin extends \\System\\Classes\\PluginBase {}'
)
await writeFile(
  join(own, 'plugin.yaml'),
  'plugin:\n  name: Own\n  description: Test\n  author: Acme\n'
)
await writeFile(
  join(own, 'composer.json'),
  JSON.stringify({ name: 'acme/own', require: { 'mexitek/phpcolors': '^1.0' } })
)
log = ''
const both = { source, themes: [], plugins: ['winter/sitemap', 'acme/own'], media: false }
await runAction(ctx, 'copy', php, target, backups, JSON.stringify(both))
assert.ok(existsSync(join(target, 'plugins/acme/own/Plugin.php')))
assert.ok(existsSync(join(target, 'vendor/mexitek/phpcolors')))
const required = JSON.parse(await readFile(join(target, 'composer.json'), 'utf8')).require
assert.ok(required['winter/wn-sitemap-plugin'])
assert.doesNotMatch(log, /copied plugins\/winter\/pages/)
console.log('composer and local plugins ok')
