// Stands in for @codemirror/lang-html inside the Markdown language (see vite.config.ts), which would otherwise load
// the HTML, CSS and JavaScript parsers for every note just to color inline tags. HTML files and ```html fences
// still load the real one, on demand.

import type { LanguageSupport } from '@codemirror/language'

/** Tags in a note are only muted, by a style rule in setup.ts, so nothing parses them. */
export const noHtml = { language: {}, support: [] } as unknown as LanguageSupport

export const html = () => noHtml
export const htmlCompletionSource = () => null
