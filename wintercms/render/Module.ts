import { defineAsyncComponent } from 'vue'
import type { AppModuleItem } from '@/core/type'

export default {
  moduleType: 'site',
  typeFlag: 'wintercms',
  label: 'Winter CMS',
  icon: import('./wintercms.svg?raw'),
  index: defineAsyncComponent(() => import('./Index.vue')),
  aside: defineAsyncComponent(() => import('./aside.vue')),
  asideIndex: 90,
  isService: false,
  isTray: false,
  platform: ['macOS']
} as unknown as AppModuleItem
