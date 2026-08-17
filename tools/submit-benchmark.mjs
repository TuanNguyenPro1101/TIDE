#!/usr/bin/env node

/**
 * D1 measurement only. This drives the public HTTP publish, issuance, draft
 * patch and submit paths; it does not call an application service or seed a
 * submission by hand. The result is a size/cost measurement, not an
 * optimisation target. Run it against a production-shaped database/API and
 * keep the conditions beside the numbers.
 */

import { execFileSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { createRequire } from 'node:module';
import { hostname, arch, cpus, platform, release } from 'node:os';
import { writeFile } from 'node:fs/promises';
import { performance } from 'node:perf_hooks';
import { parseArgs } from 'node:util';

const DEFAULT_API_URL = process.env.D1_BENCHMARK_API_URL ?? 'http://127.0.0.1:3117';
const DEFAULT_TENANT_ID = process.env.D1_BENCHMARK_TENANT_ID
  ?? '00000000-0000-4000-8000-000000000001';
const DEFAULT_ENTITY_ID = process.env.D1_BENCHMARK_ENTITY_ID
  ?? '00000000-0000-4000-8000-000000000102';
const DEFAULT_HIERARCHY_ID = process.env.D1_BENCHMARK_HIERARCHY_ID
  ?? '00000000-0000-4000-8000-000000000201';
const DEFAULT_PERIOD_CODE = process.env.D1_BENCHMARK_PERIOD_CODE ?? '2026-03';
const DEFAULT_DATABASE_URL = process.env.D1_BENCHMARK_DATABASE_URL
  ?? process.env.DATABASE_URL
  ?? 'postgresql://tide:tide_dev_password@127.0.0.1:5432/tide';
const DEFAULT_OUTPUT = process.env.D1_BENCHMARK_OUTPUT
  ?? 'tools/submit-benchmark-result.json';
const SIZES = [101, 300, 600, 1_000];

function options() {
  return parseArgs({
    options: {
      'api-url': { type: 'string', default: DEFAULT_API_URL },
      'entity-id': { type: 'string', default: DEFAULT_ENTITY_ID },
      'hierarchy-id': { type: 'string', default: DEFAULT_HIERARCHY_ID },
      'period-code': { type: 'string', default: DEFAULT_PERIOD_CODE },
      'database-url': { type: 'string', default: DEFAULT_DATABASE_URL },
      runs: { type: 'string', default: process.env.D1_BENCHMARK_RUNS ?? '5' },
      output: { type: 'string', default: DEFAULT_OUTPUT },
      'postgres-runtime': {
        type: 'string',
        default: process.env.D1_BENCHMARK_POSTGRES_RUNTIME ?? 'docker',
      },
      'source-commit': {
        type: 'string',
        default: process.env.D1_BENCHMARK_SOURCE_COMMIT,
      },
      'source-tree-dirty': {
        type: 'string',
        default: process.env.D1_BENCHMARK_SOURCE_TREE_DIRTY,
      },
      help: { type: 'boolean', default: false },
    },
    allowPositionals: false,
  }).values;
}

function usage() {
  process.stdout.write(
    'Usage: node tools/submit-benchmark.mjs [--runs 5] [--api-url URL] '
      + '[--period-code YYYY-MM] [--output FILE]\n',
  );
}

function uuid(value, name) {
  if (!/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/iu.test(value)) {
    throw new Error(`${name} must be a UUID.`);
  }
  return value;
}

function cellRef(row, column = 0) {
  let value = column + 1;
  let letters = '';
  while (value > 0) {
    const remainder = (value - 1) % 26;
    letters = String.fromCharCode(65 + remainder) + letters;
    value = Math.floor((value - 1) / 26);
  }
  return `${letters}${row + 1}`;
}

function benchmarkDocument(size, indicatorId, dimTupleId) {
  const cells = Array.from({ length: size }, (_, row) => ({
    addr: { sheet: 'BENCH', row, col: 0 },
  }));
  return {
    sheets: [{ name: 'BENCH', cells }],
    // A band is still expanded by the real publish path. Repeating the
    // indicator UUID is intentional: the axis is a compact way to describe
    // one input binding at each contiguous cell without hitting HTTP's body
    // limit before the requested 1,000-binding form can be published.
    bands: [{
      sheetName: 'BENCH',
      anchorCellRef: 'A1',
      direction: 'WRITE',
      indicatorId,
      dimTupleId,
      periodOffset: 0,
      entityScope: 'SELF',
      inputMode: 'INPUT_ONLY',
      sourceType: 'INPUT',
      componentKey: 'receipts',
      currencyCode: 'VND',
      axes: [{
        direction: 'ROW',
        field: 'indicatorId',
        values: Array.from({ length: size }, () => indicatorId),
      }],
    }],
  };
}

function gitValue(args) {
  try {
    return execFileSync('git', args, { encoding: 'utf8' }).trim();
  } catch {
    return 'unknown';
  }
}

function percentile(values, percentileValue) {
  const sorted = [...values].sort((left, right) => left - right);
  const index = Math.max(0, Math.ceil(sorted.length * percentileValue) - 1);
  return sorted[index] ?? null;
}

function statistics(samples) {
  const durations = samples.map((sample) => sample.durationMs);
  const total = durations.reduce((sum, duration) => sum + duration, 0);
  const mean = total / durations.length;
  const variance = durations.reduce((sum, duration) => sum + ((duration - mean) ** 2), 0) / durations.length;
  return {
    runs: samples.length,
    minMs: Math.min(...durations),
    medianMs: percentile(durations, 0.5),
    p95Ms: percentile(durations, 0.95),
    maxMs: Math.max(...durations),
    meanMs: mean,
    standardDeviationMs: Math.sqrt(variance),
    samples: durations,
  };
}

function requestHeaders(tenantId, entityId) {
  return {
    accept: 'application/json',
    'content-type': 'application/json',
    'x-tide-dev-tenant': tenantId,
    'x-tide-dev-user': 'd1-benchmark',
    'x-tide-dev-entity': entityId,
    'x-tide-dev-role': 'PARENT_APPROVER',
  };
}

async function main() {
  const parsed = options();
  if (parsed.help) {
    usage();
    return;
  }

  const runs = Number(parsed.runs);
  if (!Number.isInteger(runs) || runs < 3 || runs > 20) {
    throw new Error('--runs must be an integer between 3 and 20.');
  }

  const apiUrl = String(parsed['api-url']).replace(/\/$/u, '');
  const tenantId = uuid(DEFAULT_TENANT_ID, 'tenant id');
  const entityId = uuid(String(parsed['entity-id']), 'entity id');
  const hierarchyId = uuid(String(parsed['hierarchy-id']), 'hierarchy id');
  const output = String(parsed.output);
  const headers = requestHeaders(tenantId, entityId);
  const pgBase = process.env.D1_BENCHMARK_PG_BASE ?? '../packages/db/package.json';
  const { Pool } = createRequire(new URL(pgBase, import.meta.url))('pg');
  const database = new Pool({ connectionString: String(parsed['database-url']) });

  async function ensureWorkflowRoute(tvId) {
    // The authoring API intentionally publishes template vocabulary only. The
    // issuance API requires a workflow route, so this benchmark owns the
    // smallest route fixture in its isolated database; template creation,
    // publication, issuance, draft fill and submit remain HTTP calls.
    await database.query(
      `INSERT INTO workflow_route (
         route_id, tenant_id, tv_id, step_no, role_code, sla_hours, is_final
       ) VALUES (gen_random_uuid(), $1::uuid, $2::uuid, 1, 'PARENT_APPROVER', 24, TRUE)
       ON CONFLICT (tv_id, step_no) DO NOTHING`,
      [tenantId, tvId],
    );
  }

  async function request(path, init = {}) {
    const response = await fetch(`${apiUrl}${path}`, {
      ...init,
      headers: { ...headers, ...(init.headers ?? {}) },
    });
    const text = await response.text();
    let body;
    try {
      body = text.length === 0 ? null : JSON.parse(text);
    } catch {
      body = text;
    }
    if (!response.ok) {
      throw new Error(`${init.method ?? 'GET'} ${path} returned HTTP ${response.status}: ${JSON.stringify(body)}`);
    }
    return body;
  }

  await request('/healthz');
  const catalogue = await request('/catalogue');
  const indicator = catalogue.indicators.find((candidate) => (
    candidate.code === 'CASH_RECEIPTS'
    && candidate.inputMode === 'INPUT_ONLY'
    && candidate.components.some((component) => component.componentKey === 'receipts')
  ));
  if (!indicator) throw new Error('The seeded CASH_RECEIPTS input indicator was not found.');
  const tuple = catalogue.dimensionTuples.find((candidate) => candidate.signature === '');
  if (!tuple) throw new Error('The seeded empty dimension tuple was not found.');

  const periodOptions = await request('/issuances/periods');
  const period = periodOptions.periods.find((candidate) => candidate.code === parsed['period-code']);
  if (!period) {
    throw new Error(`The issued benchmark period ${parsed['period-code']} was not found.`);
  }

  async function benchmarkOne(size, run) {
    const code = `D1_BENCH_${size}_${run}_${Date.now()}`;
    const created = await request('/templates', {
      method: 'POST',
      body: JSON.stringify({ code, name: `D1 submit benchmark ${size}` }),
    });
    const document = benchmarkDocument(size, indicator.indicatorId, tuple.tupleId);
    const published = await request(`/template-versions/${created.tvId}/publish`, {
      method: 'POST',
      body: JSON.stringify(document),
    });
    if (published.status !== 'PUBLISHED' || published.bindingCount !== size) {
      throw new Error(`Published ${code} with unexpected binding count: ${JSON.stringify(published)}`);
    }
    await ensureWorkflowRoute(created.tvId);

    const issuance = await request('/issuances', {
      method: 'POST',
      body: JSON.stringify({
        tvId: created.tvId,
        periodId: period.periodId,
        scenarioId: period.scenarioId,
        hvId: hierarchyId,
      }),
    });
    const submission = issuance.issued.find((candidate) => (
      candidate.kind === 'UNIT' && candidate.entityId === entityId
    ));
    if (!submission) {
      throw new Error(`No benchmark UNIT submission was issued: ${JSON.stringify(issuance)}`);
    }

    await request(`/submissions/${submission.submissionId}/cells`, {
      method: 'PATCH',
      body: JSON.stringify({
        submissionId: submission.submissionId,
        cells: Array.from({ length: size }, (_, row) => ({
          sheetName: 'BENCH',
          cellRef: cellRef(row),
          rawValue: '1',
          valueType: 'NUMBER',
        })),
      }),
    });

    const started = performance.now();
    const result = await request(`/submissions/${submission.submissionId}/submit`, {
      method: 'POST',
      body: JSON.stringify({
        submissionId: submission.submissionId,
        idempotencyKey: randomUUID(),
      }),
    });
    const durationMs = performance.now() - started;
    if (result.submission?.state !== 'SUBMITTED') {
      throw new Error(`Submit did not return SUBMITTED: ${JSON.stringify(result)}`);
    }
    return { bindings: size, cells: size, run, durationMs };
  }

  const samples = [];
  try {
    for (const size of SIZES) {
      for (let run = 1; run <= runs; run += 1) {
        const sample = await benchmarkOne(size, run);
        samples.push(sample);
        process.stdout.write(`bindings=${size} cells=${size} run=${run}/${runs} submit=${sample.durationMs.toFixed(1)}ms\n`);
      }
    }
  } finally {
    await database.end();
  }

  const bySize = SIZES.map((bindings) => {
    const sizeSamples = samples.filter((sample) => sample.bindings === bindings);
    const row = statistics(sizeSamples);
    return {
      bindings,
      cells: bindings,
      cellsPerBinding: 1,
      ...row,
      medianMsPerBinding: row.medianMs / bindings,
      p95MsPerCell: row.p95Ms / bindings,
    };
  });
  const costPerBinding = bySize.map((row) => row.medianMsPerBinding);
  const firstCost = costPerBinding[0];
  const lastCost = costPerBinding.at(-1);
  const shapeFinding = `Cost per binding varies from ${costPerBinding.map((value) => value.toFixed(2)).join(', ')} ms; `
    + `the 1,000-binding point is ${(lastCost / firstCost).toFixed(2)}x the 101-binding point. `
    + 'Four points do not establish an exponent; behavior beyond 1,000 bindings is unknown.';
  const result = {
    schemaVersion: 1,
    measuredAt: new Date().toISOString(),
    sourceCommit: parsed['source-commit'] ?? gitValue(['rev-parse', 'HEAD']),
    sourceTreeDirty: parsed['source-tree-dirty'] === undefined
      ? gitValue(['status', '--short']) !== ''
      : parsed['source-tree-dirty'] !== 'false',
    conditions: {
      machine: process.env.D1_BENCHMARK_MACHINE ?? hostname(),
      platform: `${platform()} ${release()}`,
      architecture: arch(),
      cpu: process.env.D1_BENCHMARK_CPU ?? cpus()[0]?.model ?? 'unknown',
      node: process.version,
      postgresRuntime: String(parsed['postgres-runtime']),
      apiSubmitTimeoutMs: process.env.D1_BENCHMARK_API_SUBMIT_TIMEOUT_MS ?? 'unknown',
      databaseSetup: 'benchmark-owned workflow_route rows only; all template and submit operations use HTTP',
      apiUrl,
      tenantId,
      entityId,
      hierarchyId,
      periodCode: period.code,
      periodId: period.periodId,
      scenarioId: period.scenarioId,
      indicatorCode: indicator.code,
      bindingComponent: 'receipts',
    },
    budget: {
      hardLimitMs: 3_000,
      p95TargetMs: 2_000,
    },
    runsPerSize: runs,
    results: bySize,
    shapeFinding,
    threshold: {
      firstMedianAtOrAbove3s: bySize.find((row) => row.medianMs >= 3_000)?.bindings ?? null,
      firstP95Above2s: bySize.find((row) => row.p95Ms > 2_000)?.bindings ?? null,
      anySampleAtOrAbove3s: samples.some((sample) => sample.durationMs >= 3_000),
    },
  };

  await writeFile(output, `${JSON.stringify(result, null, 2)}\n`, 'utf8');
  process.stdout.write(`Wrote ${output}\n`);
  process.stdout.write(`${shapeFinding}\n`);
}

main().catch((error) => {
  process.stderr.write(`${error instanceof Error ? error.message : String(error)}\n`);
  process.exitCode = 1;
});
