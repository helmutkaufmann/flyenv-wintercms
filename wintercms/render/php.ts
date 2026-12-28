import { computed } from 'vue'
import { BrewStore } from '@/store/brew'

export interface PhpChoice {
  bin: string
  num?: number
  label: string
}

export function usePhpList() {
  const php = BrewStore().module('php')
  if (!php.installedFetched) php.fetchInstalled().catch(() => {})
  return computed<PhpChoice[]>(() =>
    (php.installed ?? [])
      .filter((p: any) => p.enable && p.version)
      .map((p: any) => ({
        bin: p.phpBin ?? `${p.path}/bin/php`,
        num: p.num ?? undefined,
        label: `PHP ${p.version} · ${p.path}`
      }))
  )
}
