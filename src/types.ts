export interface FontCfg {
  text: string
  code: string
  size: number
  line_height: number
  column_width: number
}

export type ColorMode = 'system' | 'light' | 'dark'

export interface Config {
  font: FontCfg
  app: { autosave: boolean; remote_images: boolean; line_numbers: boolean; mode: ColorMode }
  keys: Record<string, string>
  theme: Record<string, string>
}

export interface Theme {
  source: string
  dark: boolean
  bg: string
  fg: string
  cursor: string
  muted: string
  accent: string
  heading: string
  colors: string[]
}

export interface OpenedFile {
  path: string
  name: string
  dir: string
  content: string
  readonly: boolean
  exists: boolean
  bom: boolean
}

/** What happened to the open file on disk. "same": it is back to what it was. */
export type FileChange = 'changed' | 'gone' | 'same'

export type SaveError = { kind: 'conflict'; message: FileChange } | { kind: 'error'; message: string }

export type Mode = 'markdown' | 'text' | 'code'
