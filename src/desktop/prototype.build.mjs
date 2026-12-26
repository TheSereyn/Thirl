// PROTOTYPE. Builds the prototype into one HTML file, with its styles, scripts and fonts inside.
import react from '@vitejs/plugin-react'
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { build } from 'vite'

const result = await build({
  root: 'src/renderer',
  configFile: false,
  logLevel: 'warn',
  plugins: [react()],
  build: { write: false, rollupOptions: { input: 'src/renderer/prototype.html' } }
})
const { output } = result
const of = (end) => output.find(({ fileName }) => fileName.endsWith(end))
const css = String(of('.css').source).replace(/url\(["']?(\/fonts\/[^"')]+)["']?\)/g, (_, path) => {
  const font = readFileSync(`src/renderer/public${decodeURIComponent(path)}`).toString('base64')
  return `url(data:font/woff2;base64,${font})`
})
const js = of('.js').code.replaceAll('</script', '<\\/script')
const html = String(of('.html').source)
  .replace(/<script[^>]*src=[^>]*><\/script>/, '')
  .replace(/<link[^>]*stylesheet[^>]*>/, () => `<style>${css}</style>`)
  .replace('</body>', () => `<script type="module">${js}</script></body>`)
mkdirSync('out/prototype', { recursive: true })
writeFileSync('out/prototype/index.html', html)
console.log(`out/prototype/index.html, ${Math.round(html.length / 1024)} KB`)
