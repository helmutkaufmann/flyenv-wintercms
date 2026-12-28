// Manual end-to-end check (needs PHP, Composer and network):
//   npx tsx plugins/wintercms/tests/live.ts <empty-dir> <backup-dir>
import { execFileSync } from 'node:child_process'
import assert from 'node:assert/strict'
import { backup, createProject, instanceInfo, runAction, type Context } from '../fork/winter'

const [dir, backups] = process.argv.slice(2)
const php = execFileSync('/usr/bin/which', ['php']).toString().trim()
const ctx: Context = { env: process.env, log: () => {} }

await createProject(ctx, {
  path: dir,
  phpBin: php,
  url: 'http://wcms-test.test',
  adminLogin: 'admin',
  adminEmail: 'admin@wcms-test.test',
  adminPassword: process.env.TEST_PW!
})
console.log('created')
console.log(await instanceInfo(ctx, php, dir))
await runAction(ctx, 'migrate', php, dir, backups)
await runAction(ctx, 'cacheClear', php, dir, backups)
console.log(await backup(ctx, php, dir, backups))
await assert.rejects(runAction(ctx, 'require', php, dir, backups, '--evil'), /invalidPackage/)
console.log('ok')
