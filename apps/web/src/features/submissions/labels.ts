import type { SubmissionSummary } from '@tide/shared';
import { formatPeriodCode } from '../../i18n';

type Translate = (key: string, options?: Record<string, unknown>) => string;

export function submissionEntityLabel(
  submission: Pick<SubmissionSummary, 'entityCode' | 'entityName'>,
  t: Translate,
): string {
  return t('queue.entityValue', { name: submission.entityName, code: submission.entityCode });
}

export function submissionPeriodLabel(
  submission: Pick<SubmissionSummary, 'periodCode'>,
  t: Translate,
): string {
  return t('queue.periodValue', { value: formatPeriodCode(submission.periodCode) });
}

export function submissionKindLabel(
  submission: Pick<SubmissionSummary, 'kind'>,
  t: Translate,
): string {
  return t(`queue.kindValues.${submission.kind}`);
}

export function submissionTemplateLabel(
  submission: Pick<SubmissionSummary, 'templateCode' | 'templateName'>,
  t: Translate,
): string {
  return t('queue.templateValue', { name: submission.templateName, code: submission.templateCode });
}

export function submissionAccessibleLabel(submission: SubmissionSummary, t: Translate): string {
  return t('queue.openDetail', {
    entity: submissionEntityLabel(submission, t),
    period: submissionPeriodLabel(submission, t),
    kind: submissionKindLabel(submission, t),
    template: submissionTemplateLabel(submission, t),
  });
}
