import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

// relative asset paths so the build also loads from file:// inside the desktop app
export default defineConfig({ base: './', plugins: [react()] })
