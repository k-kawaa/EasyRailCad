import { createHash } from 'node:crypto'
import { readFileSync } from 'node:fs'

export default {
  base: './',
  server: { watch: { ignored: ['**/.check/**'] } },
  plugins: [{
    name: 'offline-assets',
    apply: 'build',
    generateBundle: {
      order: 'post',
      handler(_, bundle) {
        const worker = readFileSync(new URL('./service-worker.js', import.meta.url), 'utf8')
        const files = [...new Set([...Object.keys(bundle), 'index.html', 'app.webmanifest', 'cad-icon.svg'])].sort()
        const hash = createHash('sha256').update(worker).update(JSON.stringify(files))
        for (const name of files) {
          const asset = bundle[name]
          if (asset) hash.update(asset.type === 'asset' ? asset.source : asset.code)
          else if (name !== 'index.html') hash.update(readFileSync(new URL('./public/' + name, import.meta.url)))
        }
        this.emitFile({ type: 'asset', fileName: 'sw.js', source: worker
          .replace('__BUILD_CACHE__', hash.digest('hex').slice(0, 16))
          .replace('__APP_FILES__', JSON.stringify(files)) })
      },
    },
  }],
}
