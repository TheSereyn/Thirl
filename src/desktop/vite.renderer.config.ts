import react from '@vitejs/plugin-react'
import type { Plugin, UserConfig } from 'vite'

/** Vite's development server injects <style> elements, which the policy of a build forbids. */
const relaxPolicyInDevelopment: Plugin = {
  name: 'relax-policy-in-development',
  apply: 'serve',
  transformIndexHtml: (html) => html.replace("style-src 'self'", "style-src 'self' 'unsafe-inline'")
}

/** The renderer's part of the build. The interface tests serve the page with it too. */
export default { plugins: [react(), relaxPolicyInDevelopment] } satisfies UserConfig
