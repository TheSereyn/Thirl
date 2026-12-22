import { createServer } from 'vite'
import type { TestProject } from 'vitest/node'
import renderer from '../vite.renderer.config'

declare module 'vitest' {
  interface ProvidedContext {
    pageUrl: string
  }
}

/** Serves the interface to the tests, as electron-vite does during development. */
export default async function servePage(project: TestProject): Promise<() => Promise<void>> {
  const server = await createServer({
    ...renderer,
    configFile: false,
    root: 'src/renderer',
    logLevel: 'error',
    server: { host: '127.0.0.1' }
  })
  await server.listen()
  const url = server.resolvedUrls?.local[0]
  if (!url) throw new Error('The page is not being served')
  project.provide('pageUrl', url)
  return () => server.close()
}
