const LIVE_PG_BOSS_JOB_STATES = new Set(['created', 'retry', 'active']);

export function isLivePgBossJob(job: { readonly state: string }): boolean {
  return LIVE_PG_BOSS_JOB_STATES.has(job.state);
}
