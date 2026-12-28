// Manual end-to-end check of composer.json import and restore (needs PHP, Composer, git):
//   npx tsx plugins/wintercms/tests/import.ts <existing-test-project> <empty-dir>
// Use a throwaway project: the script changes it.
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { existsSync } from 'node:fs'
import { mkdir, readFile, stat, writeFile } from 'node:fs/promises'
import { join } from 'node:path'
import { listBackups, runAction, type Context } from '../fork/winter'

const [project, work] = process.argv.slice(2)
const php = execFileSync('/usr/bin/which', ['php']).toString().trim()
const ctx: Context = { env: process.env, log: () => {} }
const backups = join(work, 'backups')
const git = (cwd: string, ...args: string[]) =>
  execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@example.test', ...args], { cwd })
const pkg = async (dir: string, name: string) => {
  await mkdir(dir, { recursive: true })
  await writeFile(join(dir, 'composer.json'), JSON.stringify({ name, version: '1.0.0' }))
}

await pkg(join(work, 'source', 'local-pkg'), 'acme/local-pkg')
await pkg(join(work, 'private'), 'acme/private-pkg')
git(join(work, 'private'), 'init', '-q')
git(join(work, 'private'), 'add', '.')
git(join(work, 'private'), 'commit', '-qm', 'init')
git(join(work, 'private'), 'tag', '1.0.0')
const source = join(work, 'source', 'composer.json')
const write = (require: Record<string, string>) =>
  writeFile(
    source,
    JSON.stringify({
      require,
      repositories: [
        { type: 'path', url: './local-pkg' },
        { type: 'vcs', url: `file://${join(work, 'private')}` }
      ],
      scripts: { 'post-update-cmd': 'false' }
    })
  )
await writeFile(
  join(work, 'source', 'auth.json'),
  JSON.stringify({ 'http-basic': { 'repo.example.test': { username: 'u', password: 'p' } } })
)
await write({ php: '^7.0', 'winter/storm': '1.0', 'acme/local-pkg': '*', 'acme/private-pkg': '*' })

await runAction(ctx, 'import', php, project, backups, source)
for (const name of ['local-pkg', 'private-pkg']) {
  assert.ok(existsSync(join(project, 'vendor', 'acme', name, 'composer.json')), name)
}
const json = JSON.parse(await readFile(join(project, 'composer.json'), 'utf8'))
assert.equal(json.require['winter/storm'], 'dev-wip/1.3 as dev-develop')
assert.equal((await stat(join(project, 'auth.json'))).mode & 0o777, 0o600)
console.log('import ok')

// A failing import must leave composer.json and composer.lock as they were.
const read = () =>
  Promise.all(['composer.json', 'composer.lock'].map((f) => readFile(join(project, f), 'utf8')))
const before = await read()
await write({ 'acme/does-not-exist': '*' })
await assert.rejects(runAction(ctx, 'import', php, project, backups, source))
assert.deepEqual(await read(), before)
console.log('rollback ok')

// Restore the oldest backup: the state before the import.
const names = await listBackups(backups, project)
await runAction(ctx, 'restore', php, project, backups, names.at(-1))
assert.ok(!existsSync(join(project, 'vendor', 'acme', 'private-pkg')))
assert.ok(!(await readFile(join(project, 'composer.json'), 'utf8')).includes('acme/'))
await assert.rejects(runAction(ctx, 'restore', php, project, backups, '../x'), /unknownBackup/)
console.log('restore ok')
