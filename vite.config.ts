import { defineConfig } from 'vitest/config'
import react from '@vitejs/plugin-react'
// BASE_PATH lets the same build run at a domain root ("/") or under a sub-path such as GitHub Pages ("/dayflow/").
export default defineConfig({ base: process.env.BASE_PATH || '/', plugins: [react()], test: { environment: 'node' } })
