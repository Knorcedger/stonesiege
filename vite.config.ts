import { defineConfig } from 'vite';
import { readFileSync } from 'node:fs';
import path from 'node:path';

const packageJson = JSON.parse(
  readFileSync(path.resolve(import.meta.dirname, 'package.json'), 'utf8'),
) as { version: string };

export default defineConfig({
  root: 'apps/web',
  base: './',
  // `root` is apps/web, so .env files would default to living there. Keep them
  // at the repository root instead, next to .env.example and the .gitignore
  // rules that cover them. Vercel/CI variables reach the build through
  // process.env either way.
  envDir: import.meta.dirname,
  define: {
    __APP_VERSION__: JSON.stringify(packageJson.version),
  },
  build: {
    outDir: path.resolve(import.meta.dirname, 'dist'),
    emptyOutDir: true,
    target: 'es2022',
    rolldownOptions: {
      output: {
        codeSplitting: {
          // Without this the group swallows shared modules, and the title page
          // would load every campaign before showing the menu.
          includeDependenciesRecursively: false,
          groups: [
            // The rules sit below everything else and import nothing from it. Without a
            // file of their own they can share one with code that imports the campaigns,
            // and the two files then import each other and may run in the wrong order.
            { name: 'rules', test: /packages[\\/](?:sim|data|ai)[\\/]/ },
            // Campaign scripts are mostly prose. In a file of their own they stay
            // cached when only the game code changes.
            { name: 'campaigns', test: /packages[\\/]scenarios[\\/]/ },
          ],
        },
      },
    },
  },
  server: {
    port: 5199,
    host: true,
  },
  resolve: {
    alias: [
      { find: /^@bf\/(\w+)$/, replacement: path.resolve(import.meta.dirname, 'packages') + '/$1/src/index.ts' },
      { find: /^@bf\/(\w+)\//, replacement: path.resolve(import.meta.dirname, 'packages') + '/$1/src/' },
    ],
  },
});
