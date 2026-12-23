import react from '@vitejs/plugin-react'
import type { UserConfig } from 'vite'

/** The renderer's part of the build. The interface tests serve the page with it too. */
export default { plugins: [react()] } satisfies UserConfig
