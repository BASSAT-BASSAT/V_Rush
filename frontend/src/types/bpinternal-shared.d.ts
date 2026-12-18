// shortcut: @botpress/webchat's typings import raw .ts sources from @bpinternal/shared, which fail
// our strict tsc settings (skipLibCheck only skips .d.ts). tsconfig "paths" points type resolution
// here instead; drop this file and the paths entry once the package ships compiled typings.
export type LatestWebchatConfig = {
  botName?: string
  botAvatar?: string
  botDescription?: string
  composerPlaceholder?: string
  color?: string
  themeMode?: 'light' | 'dark'
  [key: string]: unknown
}
export type LatestWebchatTheme = Record<string, unknown>
export type ConversationStarter = Record<string, unknown>
export type ConversationStarterDisplayStyle = string
export type EventEmitter<T = unknown> = { on: (...args: unknown[]) => unknown; emit: (...args: unknown[]) => unknown; _t?: T }
export declare function createEventEmitter<T = unknown>(): EventEmitter<T>
