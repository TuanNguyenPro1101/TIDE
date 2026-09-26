import { createRequire } from 'node:module';

// `minio` is declared by apps/api, not by the workspace root, and pnpm's
// isolated layout does not hoist it — mirrors tools/provision-pgboss.mjs's
// resolvePgBoss(), which hit the same problem for pg-boss. In the production
// image (a pnpm deploy of the API package) this file sits beside that
// package rather than above it, so try both boundaries.
function resolveMinio() {
  const candidates = [
    new URL('../apps/api/package.json', import.meta.url),
    import.meta.url,
  ];
  const failures = [];
  for (const from of candidates) {
    try {
      return createRequire(from)('minio');
    } catch (error) {
      failures.push(`${from}: ${error instanceof Error ? error.message : String(error)}`);
    }
  }
  throw new Error(`minio could not be resolved from any known boundary:\n  ${failures.join('\n  ')}`);
}

const { Client } = resolveMinio();

const host = process.env.EXPORT_S3_HOST ?? 'object-store';
const port = Number(process.env.EXPORT_S3_PORT ?? 9000);
const region = process.env.EXPORT_S3_REGION ?? 'us-east-1';
const accessKey = process.env.OBJECT_STORE_ACCESS_KEY ?? 'tide-object-store';
const secretKey = process.env.OBJECT_STORE_SECRET_KEY ?? 'tide_object_store_password';
const buckets = [
  process.env.WORKBOOK_S3_BUCKET ?? 'tide-workbooks',
  process.env.EXPORT_S3_BUCKET ?? 'tide-exports',
];

const client = new Client({ endPoint: host, port, useSSL: false, accessKey, secretKey, region });

async function ensureBucket(bucket) {
  const attempts = 60;
  for (let attempt = 1; attempt <= attempts; attempt += 1) {
    try {
      const exists = await client.bucketExists(bucket);
      if (!exists) await client.makeBucket(bucket, region);
      console.log(`object-store bucket ready: ${bucket}`);
      return;
    } catch (error) {
      if (attempt === attempts) {
        throw new Error(`could not create bucket ${bucket} after ${attempts} attempts: ${error instanceof Error ? error.message : String(error)}`);
      }
      await new Promise((resolve) => setTimeout(resolve, 2000));
    }
  }
}

for (const bucket of buckets) {
  await ensureBucket(bucket);
}
