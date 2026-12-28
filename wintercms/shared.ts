export interface WinterInstance {
  id: string
  path: string
  phpBin: string
}

export interface CreateRequest {
  path: string
  phpBin: string
  url: string
  adminLogin: string
  adminEmail: string
  adminPassword: string
  composerFile?: string
  mailpit?: boolean
}

export interface InstanceInfo {
  winterVersion: string
  database: string
  plugins: string[]
}

export type InstanceAction =
  | 'migrate'
  | 'cacheClear'
  | 'update'
  | 'backup'
  | 'require'
  | 'restore'
  | 'import'
  | 'copy'
  | 'mailpit'

export const DOMAIN_PATTERN = /^[a-z0-9]([a-z0-9-]*[a-z0-9])?(\.[a-z0-9]([a-z0-9-]*[a-z0-9])?)+$/i
export const PACKAGE_PATTERN =
  /^[a-z0-9]([_.-]?[a-z0-9]+)*\/[a-z0-9](([_.]|-{1,2})?[a-z0-9]+)*(:[\w.^~*@-]+)?$/i
export const LOGIN_PATTERN = /^[a-zA-Z0-9_.-]{2,}$/

export interface ProjectContents {
  themes: string[]
  plugins: string[]
  media: boolean
  /** Theme the project currently uses, if it could be read. */
  activeTheme?: string
}

export interface CopyRequest {
  source: string
  themes: string[]
  plugins: string[]
  media: boolean
  activate?: string
  themeOnly?: boolean
}
