import { defineConfig } from 'vite'
import react from '@vitejs/plugin-react'

export default defineConfig({
  plugins: [react()],
  // Le fichier .env partagé se trouve à la racine du projet.
  envDir: '..',
})

