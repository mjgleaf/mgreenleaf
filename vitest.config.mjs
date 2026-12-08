// Two test projects, both run by `npm test`:
//   renderer — the existing setup from vite.config.js (root src/renderer)
//   main     — Electron main-process unit tests (src/main/**/*.test.js, plain Node)
import { defineConfig } from 'vitest/config';

export default defineConfig({
    test: {
        projects: [
            { extends: './vite.config.js', test: { name: 'renderer', root: './src/renderer' } },
            { test: { name: 'main', root: './src/main', include: ['**/*.test.js'], environment: 'node' } },
        ],
    },
});
