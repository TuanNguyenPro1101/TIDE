#!/usr/bin/env node
/**
 * F70 — which HTTP routes has the delivery test ever executed?
 *
 * The answer used to be a grep, and a grep found two endpoints with zero
 * references: the whole administration tab and the audit timeline. Both had
 * run only on a laptop. `AGENTS.md` says a guard that reads a hand-written
 * list tests the list, so this enumerates the routes **from the controllers**
 * and compares them with the URLs the delivery script actually builds.
 *
 * Anything deliberately not exercised there is named in
 * `tools/route-coverage-exemptions.json` with a reason. A route that is
 * neither covered nor exempted fails, which is the point: adding a path
 * without adding its proof is now a red diff rather than a thing somebody
 * notices four rounds later.
 *
 * What this does **not** prove: that the leg exercising a route asserts
 * anything useful about it. It proves the route has run in a cluster. The two
 * legs F70 added assert bodies rather than status codes for exactly that
 * reason, and no tool can enforce it.
 */
import { readFileSync, readdirSync, statSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const repositoryRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const controllerRoot = process.env.TIDE_ROUTE_CONTROLLER_ROOT
  ?? path.join(repositoryRoot, 'apps/api/src');
const deliveryScript = process.env.TIDE_ROUTE_DELIVERY_SCRIPT
  ?? path.join(repositoryRoot, 'deploy/delivery-test.sh');
const exemptionsPath = process.env.TIDE_ROUTE_EXEMPTIONS
  ?? path.join(repositoryRoot, 'tools/route-coverage-exemptions.json');

const METHOD_DECORATOR = /^\s*@(Get|Post|Put|Patch|Delete)\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/u;
const CONTROLLER_DECORATOR = /^\s*@Controller\(\s*(?:'([^']*)'|"([^"]*)")?\s*\)/u;

function controllerFiles(directory) {
  const found = [];
  for (const entry of readdirSync(directory)) {
    const full = path.join(directory, entry);
    if (statSync(full).isDirectory()) {
      found.push(...controllerFiles(full));
    } else if (entry.endsWith('.controller.ts')) {
      found.push(full);
    }
  }
  return found.sort();
}

const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/iu;

/**
 * `/submissions/:submissionId/events` with every parameter flattened to `:p`.
 *
 * A script URL may carry the parameter as a shell interpolation *or* as a
 * literal seeded UUID — `prove_export` hardcodes unit C's submission id — and
 * treating the literal as a path segment is how this guard first reported a
 * covered route as missing.
 */
function normalise(routePath) {
  const withoutQuery = routePath.split('?')[0];
  const segments = withoutQuery
    .replace(/^\/?api\//u, '/')
    .split('/')
    .filter((segment) => segment !== '')
    .map((segment) => (
      segment.startsWith(':') || segment.startsWith('${') || UUID.test(segment) ? ':p' : segment
    ));
  return `/${segments.join('/')}`;
}

function declaredRoutes() {
  const routes = new Map();
  for (const file of controllerFiles(controllerRoot)) {
    const lines = readFileSync(file, 'utf8').split('\n');
    let prefix = '';
    for (const line of lines) {
      const controller = CONTROLLER_DECORATOR.exec(line);
      if (controller) {
        prefix = controller[1] ?? controller[2] ?? '';
        continue;
      }
      const method = METHOD_DECORATOR.exec(line);
      if (!method) continue;
      const suffix = method[2] ?? method[3] ?? '';
      const route = normalise(`/${[prefix, suffix].filter((part) => part !== '').join('/')}`);
      const key = `${method[1].toUpperCase()} ${route}`;
      if (!routes.has(key)) routes.set(key, path.relative(repositoryRoot, file));
    }
  }
  return routes;
}

/**
 * Every `/api/...` URL the delivery script builds, flattened the same way.
 * Shell interpolations become `:p`, which is what makes a script URL
 * comparable with a controller's path parameter.
 */
function exercisedPaths() {
  const script = readFileSync(deliveryScript, 'utf8');
  const paths = new Set();
  for (const match of script.matchAll(/\/api(\/[^"'\s\\)]*)/gu)) {
    paths.add(normalise(match[1]));
  }
  // `/readyz` and `/healthz` are also probed through the ingress without the
  // `/api` prefix in some legs; take those too rather than exempting them.
  for (const match of script.matchAll(/["'/](healthz|readyz)\b/gu)) {
    paths.add(`/${match[1]}`);
  }
  return paths;
}

const exemptions = JSON.parse(readFileSync(exemptionsPath, 'utf8'));
const routes = declaredRoutes();
const exercised = exercisedPaths();
const missing = [];

for (const [key, file] of routes) {
  const route = key.slice(key.indexOf(' ') + 1);
  if (exercised.has(route)) continue;
  const reason = exemptions[key];
  if (typeof reason === 'string' && reason.trim() !== '') continue;
  missing.push(`${key}  (${file})`);
}

const stale = Object.keys(exemptions).filter((key) => !routes.has(key));

if (missing.length > 0 || stale.length > 0) {
  if (missing.length > 0) {
    console.error('Routes the delivery test never executes, and which are not exempted:');
    for (const line of missing) console.error(`  ${line}`);
    console.error('Add a leg to deploy/delivery-test.sh, or name the route in');
    console.error('tools/route-coverage-exemptions.json with the reason it cannot run there.');
  }
  if (stale.length > 0) {
    console.error('Exemptions for routes that no longer exist:');
    for (const key of stale) console.error(`  ${key}`);
  }
  process.exit(1);
}

console.log(
  `Route coverage passed: ${routes.size} routes declared, `
  + `${routes.size - Object.keys(exemptions).length} exercised by the delivery test, `
  + `${Object.keys(exemptions).length} exempted with a reason.`,
);
