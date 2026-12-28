import { join } from 'node:path'
import { Base } from '@fork/module/Base'
import { ForkPromise } from '@shared/ForkPromise'
import EnvSync from '@shared/EnvSync'
import {
  createProject,
  instanceInfo,
  isWinterProject,
  listBackups,
  mirrorPublic,
  projectContents,
  runAction,
  type Context
} from './winter'
import type { CreateRequest, InstanceAction, InstanceInfo, ProjectContents } from '../shared'

class WinterCMS extends Base {
  private busy = new Set<string>()

  constructor() {
    super()
    this.type = 'wintercms'
  }

  private task<T>(path: string, work: (ctx: Context) => Promise<T>) {
    return new ForkPromise<T>(async (resolve, reject, on) => {
      if (this.busy.has(path)) return reject(new Error('busy'))
      this.busy.add(path)
      try {
        const env = await EnvSync.sync()
        resolve(await work({ env, log: (line) => on({ log: line }) }))
      } catch (error) {
        reject(error)
      } finally {
        this.busy.delete(path)
      }
    })
  }

  create(request: CreateRequest) {
    return this.task<boolean>(request.path, async (ctx) => {
      await createProject(ctx, request)
      return true
    })
  }

  check(path: string) {
    return new ForkPromise<boolean>((resolve) => resolve(isWinterProject(path)))
  }

  info(phpBin: string, path: string) {
    return this.task<InstanceInfo>(path, (ctx) => instanceInfo(ctx, phpBin, path))
  }

  private backupRoot() {
    return join(global.Server.BaseDir!, 'wintercms', 'backups')
  }

  backups(path: string) {
    return new ForkPromise<string[]>(async (resolve, reject) => {
      try {
        resolve(await listBackups(this.backupRoot(), path))
      } catch (error) {
        reject(error)
      }
    })
  }

  contents(path: string) {
    return new ForkPromise<ProjectContents>(async (resolve, reject) => {
      try {
        resolve(await projectContents(path))
      } catch (error) {
        reject(error)
      }
    })
  }

  mirror(phpBin: string, path: string) {
    return this.task<boolean>(path, async (ctx) => {
      await mirrorPublic(ctx, phpBin, path)
      return true
    })
  }

  action(action: InstanceAction, phpBin: string, path: string, arg?: string) {
    const backups = this.backupRoot()
    return this.task<boolean>(path, async (ctx) => {
      await runAction(ctx, action, phpBin, path, backups, arg)
      return true
    })
  }
}

export default new WinterCMS()
