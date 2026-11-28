import react from '@vitejs/plugin-react'
import { defineConfig } from 'vite'

// https://vite.dev/config/
export default defineConfig({
  plugins: [react()],
  build: {
    // Le code de l'application va dans dist/app/ : dist/assets/ ne contient alors que les
    // assets du jeu copiés depuis public/, ce que `npm run build:app` supprime.
    assetsDir: 'app',
  },
})
