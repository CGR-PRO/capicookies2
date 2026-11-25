import { defineConfig } from 'vite';
import react from '@vitejs/plugin-react';
import { dataFilePlugin } from './server/dataPlugin.ts';

export default defineConfig({
  // dataFilePlugin: grava os dados em dados/agenda-financeira.json (não depende do cache do navegador).
  plugins: [react(), dataFilePlugin()],
  base: './',
  test: {
    environment: 'node',
    include: ['src/**/*.test.ts', 'server/**/*.test.ts'],
  },
} as any);
