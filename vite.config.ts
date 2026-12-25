import { fileURLToPath } from 'node:url'
import { defineConfig } from 'vite'

export default defineConfig({
  clearScreen: false,
  server: { port: 1420, strictPort: true, watch: { ignored: ['**/src-tauri/**'] } },
  build: { target: 'safari16', outDir: 'dist', emptyOutDir: true, chunkSizeWarningLimit: 900 },
  test: { environment: 'node', include: ['tests/**/*.test.ts'] },
  plugins: [
    {
      // Markdown must not pull in the HTML, CSS and JavaScript parsers (a third of the startup code).
      name: 'markdown-without-html',
      enforce: 'pre',
      resolveId(source, importer) {
        if (source === '@codemirror/lang-html' && importer?.includes('lang-markdown')) {
          return fileURLToPath(new URL('./src/editor/noHtml.ts', import.meta.url))
        }
      },
    },
  ],
})
