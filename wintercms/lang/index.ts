import en from './en'
import de from './de'
import zh from './zh'

const messages: Record<string, Record<string, string>> = { en, de, zh }

export type WinterLangKey = keyof typeof en

export const createWinterT = (getLocale: () => string) => {
  return (key: string, args?: Record<string, string | number>): string => {
    const locale = `${getLocale() ?? 'en'}`.toLowerCase()
    const dict = messages[locale] ?? messages[locale.split('-')[0]] ?? messages.en
    let text = dict?.[key] ?? (messages.en as Record<string, string>)[key] ?? key
    Object.entries(args ?? {}).forEach(([name, value]) => {
      text = text.replaceAll(`{${name}}`, `${value}`)
    })
    return text
  }
}
