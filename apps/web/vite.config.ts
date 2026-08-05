import { existsSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';

function resolveWorkspaceTypeScriptExtensions(): Plugin {
  const workspaceSourceRoots = [
    path.resolve(__dirname, '../../packages/shared/src'),
    path.resolve(__dirname, '../../packages/calc-engine/src'),
  ];

  return {
    name: 'tide-workspace-typescript-extensions',
    enforce: 'pre',
    resolveId(source, importer) {
      if (!importer || !source.endsWith('.js')) {
        return null;
      }

      const sourcePath = source.startsWith('/')
        ? source
        : path.resolve(path.dirname(importer), source);
      const typescriptPath = `${sourcePath.slice(0, -3)}.ts`;
      if (workspaceSourceRoots.some((root) => typescriptPath.startsWith(`${root}${path.sep}`)) && existsSync(typescriptPath)) {
        return typescriptPath;
      }

      return null;
    },
  };
}

function stripUnusedHyphenationLocales(): Plugin {
  return {
    name: 'tide-strip-unused-hyphenation-locales',
    transform(code, id) {
      if (!id.split('?')[0]?.endsWith('/@univerjs/engine-render/lib/es/index.js')) {
        return null;
      }

      const loaderBlock = /const PATTERN_LOADERS = \{[\s\S]*?\n\};/;
      if (!loaderBlock.test(code)) {
        throw new Error('Expected Univer hyphenation loader block was not found');
      }
      return {
        code: code.replace(loaderBlock, 'const PATTERN_LOADERS = {};'),
        map: null,
      };
    },
  };
}

export default defineConfig({
  plugins: [resolveWorkspaceTypeScriptExtensions(), stripUnusedHyphenationLocales(), react()],
  resolve: {
    alias: {
      '@tide/grid': path.resolve(__dirname, '../../packages/grid/src/index.ts'),
      '@tide/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    port: 5173,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000',
        rewrite: (requestPath) => requestPath.replace(/^\/api/, ''),
      },
    },
  },
});
