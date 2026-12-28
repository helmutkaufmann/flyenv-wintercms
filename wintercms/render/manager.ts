import { reactive } from 'vue'
import IPC from '@/util/IPC'
import { StorageGetAsync, StorageSetAsync } from '@/util/Storage'
import { AppStore } from '@/store/app'
import { BrewStore } from '@/store/brew'
import type { WinterInstance } from '../shared'
import { WinterT } from './lang'

const storageKey = 'flyenv-plugin-wintercms-v1'

export const state = reactive({
  instances: [] as WinterInstance[],
  loaded: false,
  running: false,
  output: ''
})

export async function load() {
  if (state.loaded) return
  const saved: any = await StorageGetAsync(storageKey).catch(() => undefined)
  if (Array.isArray(saved?.instances)) state.instances = saved.instances
  state.loaded = true
}

export async function save() {
  await StorageSetAsync(storageKey, JSON.parse(JSON.stringify({ instances: state.instances })))
}

export const errorText = (error: unknown) => {
  const message = error instanceof Error ? error.message : String(error)
  return WinterT(message.replace(/^Error: /, ''))
}

/** Calls the plugin's fork process. Arguments are never logged (they may contain a password). */
export function call<T>(fn: string, ...args: unknown[]): Promise<T> {
  return new Promise((resolve, reject) => {
    IPC.sendSensitive('app-fork:wintercms', fn, ...JSON.parse(JSON.stringify(args))).then(
      (key: string, res: any) => {
        if (res?.code === 200) {
          if (res.msg?.log) state.output = (state.output + res.msg.log).slice(-30_000)
          return
        }
        IPC.off(key)
        if (res?.code === 0) resolve(res.data as T)
        else reject(new Error(res?.msg ?? 'failed'))
      }
    )
  })
}

const hostRequest = (fn: string, ...args: unknown[]) =>
  new Promise<any>((resolve, reject) => {
    IPC.send('app-fork:host', fn, ...args).then((key: string, res: any) => {
      if (res?.code === 200) return
      IPC.off(key)
      if (res?.code === 0) resolve(res.data)
      else reject(new Error(res?.msg ?? 'failed'))
    })
  })

export async function addFlyEnvSite(domain: string, root: string, phpVersion?: number) {
  const host = {
    id: Date.now(),
    type: 'php',
    name: domain.toLowerCase(),
    alias: '',
    useSSL: false,
    autoSSL: false,
    ssl: { cert: '', key: '' },
    port: {
      nginx: 80,
      nginx_ssl: 443,
      apache: 80,
      apache_ssl: 443,
      caddy: 80,
      caddy_ssl: 443,
      frankenphp: 80,
      frankenphp_ssl: 443,
      tomcat: 80,
      tomcat_ssl: 443
    },
    nginx: { rewrite: 'location / {\n  try_files $uri $uri/ /index.php?$query_string;\n}' },
    url: '',
    root,
    mark: 'Winter CMS',
    phpVersion,
    reverseProxy: []
  }
  const appStore = AppStore()
  if (appStore.hosts.some((h: any) => h.name === host.name)) throw new Error('siteExists')
  const data = await hostRequest('handleHost', host, 'add', {}, false)
  if (!data?.host) throw new Error('hostFileError')
  // Reloads the list and refreshes the Site page's cached copy of it.
  await appStore.initHost()
  const setup: any = appStore.config.setup
  await hostRequest('writeHosts', setup.hosts.write, setup.hosts?.ipv6 ?? true)
  restartWebServers()
}

/** Running web servers have to restart to pick up the new site. */
function restartWebServers() {
  const brew = BrewStore()
  for (const name of ['apache', 'nginx', 'caddy'] as const) {
    const installed = brew.module(name).installed
    if (installed.some((v: any) => v.run) && !installed.some((v: any) => v.running)) {
      brew
        .currentVersion(name)
        ?.restart?.()
        ?.catch?.(() => {})
    }
  }
}
