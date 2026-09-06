import { readAuditChain, verifyAuditChain } from './audit-chain';

const connectionString = process.env.DATABASE_URL;

if (!connectionString) {
  throw new Error('DATABASE_URL is required to verify the audit chain.');
}

void readAuditChain(connectionString)
  .then((rows) => {
    const report = verifyAuditChain(rows);
    process.stdout.write(`${JSON.stringify({ event: 'audit_chain_verified', ...report })}\n`);
    // A disagreement between the link order and `seq` is not a broken chain,
    // and it still fails the command. Nothing in the product ever supplies
    // `seq` — the trigger and the sequence do — so any disagreement means a
    // value was written by hand, which in an append-only audit table is never
    // ordinary maintenance.
    if (!report.ok || report.sequenceDisagreements > 0) process.exitCode = 1;
  })
  .catch((error: unknown) => {
    process.stderr.write(`${JSON.stringify({ event: 'audit_chain_verify_failed', message: String(error) })}\n`);
    process.exitCode = 1;
  });
