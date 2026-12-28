import { AppI18n } from '@lang/index'
import { createWinterT } from '../lang'

export const WinterT = createWinterT(() => `${AppI18n().global.locale ?? 'en'}`)
