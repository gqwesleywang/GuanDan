import react from '@vitejs/plugin-react';
import { defineConfig } from 'vite';
import { lanServerPlugin } from './src/server/viteLanPlugin.ts';

export default defineConfig({
  base: './',
  plugins: [react(), lanServerPlugin()],
  server: {
    host: true,
    port: 5175,
  },
  preview: {
    host: true,
    port: 4175,
  },
});
