import { readFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { dirname, join } from 'node:path'
import { cloudflare } from '@cloudflare/vite-plugin'
import react from '@vitejs/plugin-react'
import tailwindcss from '@tailwindcss/vite'
import { defineConfig } from 'vite'
import type { Plugin } from 'vite'

const require = createRequire(import.meta.url)

function ocrAssets(): Plugin {
  const tesseractDir = dirname(require.resolve('tesseract.js/package.json'))
  const coreDir = dirname(createRequire(join(tesseractDir, 'package.json')).resolve('tesseract.js-core/package.json'))
  const langDir = join(dirname(require.resolve('@tesseract.js-data/eng/package.json')), '4.0.0_best_int')
  const cores = ['tesseract-core-lstm', 'tesseract-core-simd-lstm', 'tesseract-core-relaxedsimd-lstm']
  const files = new Map<string, string>([
    ['worker.min.js', join(tesseractDir, 'dist', 'worker.min.js')],
    ['lang/eng.traineddata.gz', join(langDir, 'eng.traineddata.gz')],
    ...cores.map((name): [string, string] => [`${name}.wasm.js`, join(coreDir, `${name}.wasm.js`)]),
  ])
  const types: Record<string, string> = { js: 'text/javascript', gz: 'application/gzip' }

  return {
    name: 'racha-ocr-assets',
    configureServer(server) {
      server.middlewares.use('/ocr', (request, response, next) => {
        const name = decodeURIComponent((request.url ?? '').split('?')[0]!.replace(/^\//, ''))
        const source = files.get(name)
        if (!source) return next()
        response.setHeader('Content-Type', types[name.split('.').pop()!] ?? 'application/octet-stream')
        response.end(readFileSync(source))
      })
    },
    generateBundle() {
      if (this.environment.name !== 'client') return
      for (const [name, source] of files) {
        this.emitFile({ type: 'asset', fileName: `ocr/${name}`, source: readFileSync(source) })
      }
    },
  }
}

export default defineConfig({
  plugins: [react(), tailwindcss(), cloudflare(), ocrAssets()],
})
