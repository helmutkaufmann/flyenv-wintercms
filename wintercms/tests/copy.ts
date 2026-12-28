// Manual check of "copy from project" (needs PHP):
//   npx tsx plugins/wintercms/tests/copy.ts <source-project> <target-project> <backup-dir>
// Use throwaway projects: both are changed.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { cp, mkdir, writeFile } from 'node:fs/promises'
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
