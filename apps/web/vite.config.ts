import { existsSync } from 'node:fs';
import path from 'node:path';
import react from '@vitejs/plugin-react';
import { defineConfig, type Plugin } from 'vite';
import { DEFAULT_KEYCLOAK_ISSUER_URL } from './src/runtime-config';

// `/config.json` is written by the web container at start-up (D54), so it does
// not exist on a dev server and the SPA refuses to boot without it. It is
// served from `configureServer` rather than from `public/`, because anything in
// `public/` is copied into `dist/` and would ship a laptop's configuration
// inside the image, overriding the one generated at run time.
function serveDevelopmentRuntimeConfig(): Plugin {
  return {
    name: 'tide-development-runtime-config',
    apply: 'serve',
    configureServer(server) {
      server.middlewares.use('/config.json', (_request, response) => {
        response.setHeader('Content-Type', 'application/json');
        response.end(JSON.stringify({
          apiBaseUrl: '/api',
          keycloak: {
            issuerUrl: process.env.VITE_KEYCLOAK_ISSUER_URL ?? DEFAULT_KEYCLOAK_ISSUER_URL,
            clientId: process.env.VITE_KEYCLOAK_CLIENT_ID ?? 'tide-web',
          },
        }));
      });
    },
  };
}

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
  plugins: [
    serveDevelopmentRuntimeConfig(),
    resolveWorkspaceTypeScriptExtensions(),
    stripUnusedHyphenationLocales(),
    react(),
  ],
  resolve: {
    alias: {
      '@tide/grid': path.resolve(__dirname, '../../packages/grid/src/index.ts'),
      '@tide/shared': path.resolve(__dirname, '../../packages/shared/src/index.ts'),
    },
  },
  server: {
    // 8080, because that is the only origin the seeded Keycloak realm accepts
    // as a redirect target. On 5173 the login ends at "Invalid parameter:
    // redirect_uri" and no amount of fixing the PKCE exchange can help. The
    // alternative — widening `redirectUris` in `deploy/keycloak/tide-realm.json`
    // — was rejected: that file also configures the delivery test's realm, and
    // an auth allowlist is not the place to absorb a dev-server default.
    port: 8080,
    proxy: {
      '/api': {
        target: process.env.VITE_API_PROXY_TARGET ?? 'http://localhost:3000',
        rewrite: (requestPath) => requestPath.replace(/^\/api/, ''),
      },
    },
  },
});
