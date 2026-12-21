import { loadEnv } from 'vite'
import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
import { buildConfigError } from './src/lib/config'

// BASE_PATH lets the same build run at a domain root ("/") or under a sub-path such as GitHub Pages ("/dayflow/").
// DAYFLOW_REQUIRE_CLOUD=1 (set by the deploy workflow) refuses to build the public site without a valid
// Supabase configuration. A secret Supabase key is always refused.
export default defineConfig(({ command, mode }) => {
  if (command === 'build') {
    const env = { ...loadEnv(mode, process.cwd(), 'VITE_'), ...process.env }
    const err = buildConfigError(env, process.env.DAYFLOW_REQUIRE_CLOUD === '1')
    if (err) throw new Error(err)
  }
  return {
    base: process.env.BASE_PATH || '/',
    plugins: [react()],
    test: { environment: 'node' },
  }
})
