import { lazy, Suspense, useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import {
  isNewVersionTransition,
  periodOffsetToYearMonth,
  transitionRequiresComment,
  type ExportFormat,
  type ExportState,
  type GetSubmissionResponse,
  type SubmissionEvent,
  type SubmissionState,
} from '@tide/shared';
import { formatDate, formatDateTime } from '../../i18n';
import { Icon } from '../../components/icons';
import { Badge, Button, InlineError, Modal, Select, Table, TextArea } from '../../components/ui';
import { submissionEntityLabel, submissionKindLabel, submissionPeriodLabel, submissionTemplateLabel } from './labels';

const LazyGridWorkspace = lazy(() => import('./GridWorkspace'));

const SPINE = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] as const;
const PROCESSING_SPINE = ['DRAFT', 'PROCESSING', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] as const;

/** Keep the visible workflow and the server state machine on the same path. */
export function workflowTrack(current: SubmissionState) {
  if (current === 'CANCELLED') {
    return [...SPINE.slice(0, 2), 'CANCELLED' as const].map((state, index, all) => ({
      state,
      isCurrent: index === all.length - 1,
      isPast: index < all.length - 1,
      isDone: true,
    }));
  }

  const states: SubmissionState[] = current === 'PROCESSING'
    ? [...PROCESSING_SPINE]
    : current === 'RETURNED'
    ? ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED']
    : [...SPINE];

  const currentIndex = states.indexOf(current);
  const terminal = current === 'APPROVED';
  return states.map((state, index) => ({
    state,
    isCurrent: index === currentIndex,
    isPast: index < currentIndex,
    isDone: index < currentIndex || (terminal && index === currentIndex),
  }));
}

/**
 * PROCESSING is an internal seam for the submit fallback, not a business
 * action. The API keeps both audit events, while the detail screen presents
 * the adjacent pair as the one user action it represents.
 */
export function collapseProcessingHistory(events: readonly SubmissionEvent[]): SubmissionEvent[] {
  const rows: SubmissionEvent[] = [];
  for (let index = 0; index < events.length; index += 1) {
    const current = events[index];
    const next = events[index + 1];
    if (!current || !next) {
      if (current) rows.push(current);
      continue;
    }

    const forwardPair = current.toState === 'PROCESSING'
      && current.fromState !== 'PROCESSING'
      && next.fromState === 'PROCESSING'
      && next.toState !== 'PROCESSING';
    const reversePair = current.fromState === 'PROCESSING'
      && current.toState !== 'PROCESSING'
      && next.toState === 'PROCESSING'
      && next.fromState !== 'PROCESSING';
    const failedPair = (current.fromState === 'PROCESSING' && current.toState === 'DRAFT' && current.failureCode !== null)
      || (next.fromState === 'PROCESSING' && next.toState === 'DRAFT' && next.failureCode !== null);

    if ((!forwardPair && !reversePair) || failedPair) {
      rows.push(current);
      continue;
    }

    const entry = forwardPair ? current : next;
    const exit = forwardPair ? next : current;
    rows.push({
      ...exit,
      fromState: entry.fromState,
      comment: exit.comment ?? entry.comment,
    });
    index += 1;
  }
  return rows;
}

export function stageKey(state: SubmissionState): string {
  return state === 'DRAFT'
    ? 'draft'
    : state === 'PROCESSING'
      ? 'processing'
    : state === 'SUBMITTED'
      ? 'submitted'
      : state === 'UNDER_REVIEW'
        ? 'underReview'
        : state === 'RETURNED'
          ? 'returned'
          : state === 'APPROVED'
            ? 'approved'
            : 'cancelled';
}

type DetailProps = {
  submission: GetSubmissionResponse;
  onBack: () => void;
  onExport: (format: ExportFormat) => Promise<void>;
  onHistoryOpen: () => void;
  onRefresh: () => Promise<void>;
  onRefreshConsolidation: () => Promise<void>;
  onTransition: (target: SubmissionState, comment: string) => Promise<void>;
  onRevise: (comment: string) => Promise<void>;
  onSaveDraft: () => Promise<void>;
  consolidationError: string | null;
  consolidationRefreshing: boolean;
  historyError: string | null;
  historyEvents: readonly SubmissionEvent[];
  historyLoading: boolean;
  returnComment: string | null;
  exportError: string | null;
  exportState: ExportState | null;
  processingPollExhausted?: boolean;
};

export function SubmissionDetail({
  submission,
  onBack,
  onExport,
  onHistoryOpen,
  onRefresh,
  onRefreshConsolidation,
  onTransition,
  onRevise,
  onSaveDraft,
  consolidationError,
  consolidationRefreshing,
  historyError,
  historyEvents,
  historyLoading,
  returnComment,
  exportError,
  exportState,
  processingPollExhausted = false,
}: DetailProps) {
  const { t } = useTranslation();
  const [pendingTarget, setPendingTarget] = useState<SubmissionState | null>(null);
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const [actionRailOpen, setActionRailOpen] = useState(true);
  const [activeTab, setActiveTab] = useState<'content' | 'history'>('content');
  const [exportFormat, setExportFormat] = useState<ExportFormat>('XLSX');
  const [missingCells, setMissingCells] = useState<readonly string[]>([]);
  const [shortfallOffsets, setShortfallOffsets] = useState<readonly number[]>([]);
  const [dismissedFailureEventIds, setDismissedFailureEventIds] = useState<ReadonlySet<string>>(() => new Set());
  const gridFlushRef = useRef<() => Promise<void>>(() => Promise.resolve());
  const currentState = submission.submission.state;
  const historyRows = collapseProcessingHistory(historyEvents);
  // The API already scopes legal transitions to the caller. `canEditCells`
  // only describes grid editing in the current state; reviewers may still
  // have a legal return/approve action while the grid is read-only.
  // PROCESSING is an internal submit seam. It is exposed in the contract so
  // a shed/timeout response can be rendered, but it is never a button the
  // user can invoke through the generic transition endpoint.
  const nextStates: SubmissionState[] = currentState === 'PROCESSING'
    ? []
    : submission.legalNextStates.flatMap((state) => state === 'PROCESSING' ? ['SUBMITTED'] : [state]);
  const shortfallPeriods = shortfallOffsets
    .map((offset) => {
      const { year, month } = periodOffsetToYearMonth(submission.submission.periodCode, offset);
      return t('common.monthLabel', {
        month: String(month).padStart(2, '0'),
        year,
      });
    })
    .join(t('common.separator'));
  const needsComment = pendingTarget
    ? transitionRequiresComment(currentState, pendingTarget)
      || (pendingTarget === 'SUBMITTED' && shortfallOffsets.length > 0)
    : false;
  const isRevisionPending = pendingTarget !== null
    && isNewVersionTransition(currentState, pendingTarget);
  const submitBlocked = nextStates.includes('SUBMITTED') && missingCells.length > 0;
  const consolidationSubmitBlocked = submission.consolidation !== null
    && submission.consolidation.readiness !== 'READY';
  const exportPending = exportState === 'QUEUED' || exportState === 'RUNNING';
  // A draft has no derivation snapshot, so an export of one can only fail with
  // SNAPSHOT_MISSING. A button that can only fail is worse than no button.
  const exportUnpinned = currentState === 'DRAFT' || currentState === 'PROCESSING';
  const persistedReturnComment = currentState === 'RETURNED' && submission.latestEvent?.toState === 'RETURNED'
    ? submission.latestEvent.comment
    : null;
  const visibleReturnComment = returnComment ?? persistedReturnComment;
  const revisionTarget = nextStates.find((target) => isNewVersionTransition(currentState, target));
  const workflowTargets = nextStates.filter((target) => (
    target !== 'CANCELLED' && !isNewVersionTransition(currentState, target)
  ));
  const primaryTarget = revisionTarget ?? workflowTargets.find((target) => (
    target !== 'RETURNED'
  ));
  const destructiveTargets = nextStates.filter((target) => target === 'CANCELLED');

  const isDisabledTarget = (target: SubmissionState): boolean => (
    target === 'SUBMITTED' && (submitBlocked || consolidationSubmitBlocked)
  );

  const consolidationStatus = submission.consolidation === null
    ? null
    : submission.consolidation.readiness === 'WAITING_FOR_UNIT_APPROVALS'
      ? t('detail.consolidationWaiting', {
        approved: submission.consolidation.approvedCount,
        eligible: submission.consolidation.eligibleCount,
      })
      : submission.consolidation.readiness === 'READY_TO_REFRESH'
        ? t('detail.consolidationNeedRefresh', { eligible: submission.consolidation.eligibleCount })
        : submission.consolidation.readiness === 'READY'
          ? t('detail.consolidationReady', {
            pinned: submission.consolidation.pinnedCount,
            eligible: submission.consolidation.eligibleCount,
          })
          : submission.consolidation.readiness === 'INVALID_HIERARCHY'
            ? t('detail.consolidationInvalid')
            : currentState === 'APPROVED'
              ? t('detail.consolidationStaleApprovedNotice')
              : t('detail.consolidationStaleReviewNotice');

  const eventComment = (event: SubmissionEvent): string => event.failureCode === null
    ? event.comment ?? t('common.notAvailable')
    : t(`detail.submitFailure.${event.failureCode}`, {
      defaultValue: t('detail.submitFailure.UNKNOWN'),
    });
  const recoveryEvent = currentState === 'DRAFT'
    && submission.latestEvent?.toState === 'DRAFT'
    && submission.latestEvent.failureCode !== null
    ? submission.latestEvent
    : null;
  const showRecoveryBanner = recoveryEvent !== null && !dismissedFailureEventIds.has(recoveryEvent.eventId);

  useEffect(() => {
    setActionRailOpen(true);
  }, [submission.submission.submissionId]);

  const registerGridFlush = useCallback((flush: () => Promise<void>) => {
    gridFlushRef.current = flush;
  }, []);

  const transition = async (target: SubmissionState, nextComment: string) => {
    // A submit must wait for the current debounced batch. Otherwise the
    // commit transaction can observe the old value while the screen shows a
    // new one, which is exactly the split R-4 forbids.
    if (target === 'SUBMITTED') {
      await gridFlushRef.current();
    }
    await onTransition(target, nextComment);
  };

  const saveDraft = async () => {
    await gridFlushRef.current();
    await onSaveDraft();
  };

  const beginTransition = (target: SubmissionState) => {
    if (isDisabledTarget(target)) return;
    if (target === 'CANCELLED') {
      setCancelOpen(true);
      return;
    }
    if (isNewVersionTransition(currentState, target)) {
      setPendingTarget(target);
      setComment('');
      setCommentError(false);
      return;
    }
    if (target === 'APPROVED') {
      setPendingTarget(target);
      setComment('');
      setCommentError(false);
      return;
    }
    if (transitionRequiresComment(currentState, target)
      || (target === 'SUBMITTED' && shortfallOffsets.length > 0)) {
      setPendingTarget(target);
      setCommentError(false);
      return;
    }
    void transition(target, '');
  };

  const confirmTransition = () => {
    if (!pendingTarget) return;
    if (needsComment && !comment.trim()) {
      setCommentError(true);
      return;
    }
    const target = pendingTarget;
    const nextComment = comment.trim();
    if (isNewVersionTransition(currentState, target)) {
      void onRevise(nextComment);
    } else {
      void transition(target, nextComment);
    }
    setPendingTarget(null);
    setComment('');
    setCommentError(false);
  };

  const cancelSubmission = () => {
    setCancelOpen(false);
    void transition('CANCELLED', '');
  };

  const selectTab = (tab: 'content' | 'history') => {
    setActiveTab(tab);
    if (tab === 'history') onHistoryOpen();
  };

  const unitLabel = submissionEntityLabel(submission.submission, t);
  const periodLabel = submissionPeriodLabel(submission.submission, t);
  const kindLabel = submissionKindLabel(submission.submission, t);
  const templateLabel = submissionTemplateLabel(submission.submission, t);

  return (
    <div className={`detail-layout ${actionRailOpen ? '' : 'is-actions-collapsed'}`}>
      <section className="workspace-panel detail-panel" aria-labelledby="detail-heading">
        <div className="detail-topbar">
          <Button icon="arrow-left" variant="ghost" onClick={onBack}>{t('common.back')}</Button>
          <button
            aria-controls="actions-panel"
            aria-expanded={actionRailOpen}
            className="action-rail-toggle"
            onClick={() => setActionRailOpen((open) => !open)}
            type="button"
          >
            {t(actionRailOpen ? 'detail.actionRailClose' : 'detail.actionRailOpen')}
          </button>
        </div>

        <div className="detail-heading">
          <div className="detail-heading__identity">
            <h1 id="detail-heading">{unitLabel}</h1>
            <p className="detail-heading__subject">
              {templateLabel}
              <span aria-hidden="true">{t('common.separator')}</span>
              <span className="numeric">{periodLabel}</span>
              <span aria-hidden="true">{t('common.separator')}</span>
              {kindLabel}
            </p>
          </div>
          <div className="detail-heading__state">
            <Badge state={currentState}>{t(`states.${currentState}`)}</Badge>
            <span className="detail-heading__version">{t('detail.version')} <strong className="numeric">{submission.submission.versionNo}</strong></span>
          </div>
        </div>

        <div className="detail-meta-grid">
          <div><span>{t('detail.dueDate')}</span><strong className="numeric">{formatDate(submission.submission.dueAt)}</strong></div>
          <div><span>{t('detail.revisionDate')}</span><strong className="numeric">
            {submission.submission.supersedesId === null
              ? t('common.notAvailable')
              : formatDateTime(submission.submission.createdAt)}
          </strong></div>
          <div><span>{t('detail.currentStage')}</span><strong>{t(`stages.${stageKey(currentState)}`)}</strong></div>
          <div><span>{t('detail.lockOwner')}</span><strong>{currentState === 'UNDER_REVIEW' || currentState === 'PROCESSING' ? t('detail.serverOwner') : t('detail.unlocked')}</strong></div>
        </div>

        {submission.submission.supersedesId !== null && (
          <div className="preview-alert" role="status">
            <span aria-hidden="true" className="preview-alert__dot" />
            <div>
              <strong>{t('detail.revisionNotice', {
                version: submission.submission.versionNo,
                predecessorVersion: submission.submission.versionNo - 1,
              })}</strong>
            </div>
          </div>
        )}

        {showRecoveryBanner && recoveryEvent && (
          <div className="preview-alert" role="alert">
            <span aria-hidden="true" className="preview-alert__dot" />
            <div>
              <strong>{t('detail.processingRecoveryTitle')}</strong>
              <p>{eventComment(recoveryEvent)}</p>
              <Button
                onClick={() => {
                  setDismissedFailureEventIds((current) => {
                    const next = new Set(current);
                    next.add(recoveryEvent.eventId);
                    return next;
                  });
                }}
                variant="ghost"
              >
                {t('detail.processingRecoveryDismiss')}
              </Button>
            </div>
          </div>
        )}

        {currentState === 'PROCESSING' && (
          <div className="detail-processing-note" role="status">
            <p>{t('detail.processingNotice')}</p>
            {processingPollExhausted && (
              <Button onClick={() => { void onRefresh(); }} variant="secondary">
                {t('common.refresh')}
              </Button>
            )}
          </div>
        )}

        {submission.consolidation && (
          <section className="content-card consolidation-card" aria-labelledby="consolidation-heading">
            <div className="content-card__heading">
              <div>
                <h2 id="consolidation-heading">{t('detail.consolidationTitle')}</h2>
                <p>{t('detail.consolidationDescription')}</p>
              </div>
              <strong>{consolidationStatus}</strong>
            </div>
            <div className="consolidation-card__lists">
              <div>
                <h3>{t('detail.consolidationIncluded')}</h3>
                {submission.consolidation.included.length === 0 ? (
                  <p>{t('detail.consolidationIncludedEmpty')}</p>
                ) : (
                  <ul>
                    {submission.consolidation.included.map((child) => (
                      <li key={child.childSubmissionId}>
                        {t(child.stale
                          ? 'detail.consolidationIncludedStaleRow'
                          : 'detail.consolidationIncludedRow', {
                          code: child.entityCode,
                          version: child.versionNo,
                        })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
              <div>
                <h3>{t('detail.consolidationMissing')}</h3>
                {submission.consolidation.missing.length === 0 ? (
                  <p>{t('detail.consolidationMissingEmpty')}</p>
                ) : (
                  <ul>
                    {submission.consolidation.missing.map((child) => (
                      <li key={child.entityId}>
                        {child.currentState
                          ? t('detail.consolidationMissingRow', {
                            code: child.entityCode,
                            state: t(`states.${child.currentState}`),
                          })
                          : t('detail.consolidationMissingNoSubmission', { code: child.entityCode })}
                      </li>
                    ))}
                  </ul>
                )}
              </div>
            </div>
            {consolidationError && <InlineError>{consolidationError}</InlineError>}
            <Button
              className="button--full"
              disabled={!submission.consolidation.canRefresh || consolidationRefreshing}
              onClick={() => { void onRefreshConsolidation(); }}
              variant={submission.consolidation.readiness === 'READY_TO_REFRESH' ? 'primary' : 'secondary'}
            >
              {consolidationRefreshing
                ? t('detail.consolidationRefreshing')
                : t('detail.consolidationRefresh')}
            </Button>
          </section>
        )}

        {currentState === 'APPROVED' && submission.approval?.decision === 'APPROVED' && (
          <section className="content-card approval-record" aria-labelledby="approval-record-heading">
            <h2 id="approval-record-heading">{t('detail.approvalRecord')}</h2>
            <p>{t('detail.approvalImmutable')}</p>
            <div className="detail-meta-grid">
              <div>
                <span>{t('detail.approvalActor')}</span>
                <strong>{submission.approval.actorName ?? submission.approval.actor}</strong>
              </div>
              <div>
                <span>{t('detail.approvalDecision')}</span>
                <strong>{t(`states.${submission.approval.decision}`)}</strong>
              </div>
              <div>
                <span>{t('detail.approvalAt')}</span>
                <strong className="numeric">{formatDateTime(submission.approval.at)}</strong>
              </div>
              <div>
                <span>{t('detail.approvalVersion')}</span>
                <strong className="numeric">{submission.approval.versionNo}</strong>
              </div>
              <div>
                <span>{t('detail.approvalSnapshot')}</span>
                <strong>{submission.approval.snapshotId ?? t('common.notAvailable')}</strong>
              </div>
              <div>
                <span>{t('detail.approvalOnBehalfOf')}</span>
                <strong>{submission.approval.onBehalfOf ?? t('common.notAvailable')}</strong>
              </div>
            </div>
            <p><strong>{t('detail.approvalComment')}</strong> {submission.approval.comment ?? t('common.notAvailable')}</p>
          </section>
        )}

        {submission.issues.length > 0 && (
          <section className="content-card template-editor__issues" aria-labelledby="submission-issues-heading">
            <h2 id="submission-issues-heading">{t('detail.templateIssuesTitle')}</h2>
            <ul>
              {submission.issues.map((issue, index) => (
                <li key={issue.issueId ?? `${issue.code}-${issue.sheetName}-${issue.cellRef}-${index}`}>
                  <strong>{issue.sheetName && issue.cellRef
                    ? t('templates.issueCell', { sheet: issue.sheetName, cell: issue.cellRef })
                    : t('templates.issueGlobal')}</strong>
                  <span>{t(`templates.issue${issue.severity[0]}${issue.severity.slice(1).toLowerCase()}`)}</span>
                  <code>{issue.code}</code>
                  <span>{t(issue.messageKey, issue.params)}</span>
                </li>
              ))}
            </ul>
          </section>
        )}

        <div className="detail-tabs" role="tablist" aria-label={t('detail.tabsLabel')}>
          {(['content', 'history'] as const).map((tab) => (
            <button
              aria-selected={activeTab === tab}
              className={activeTab === tab ? 'is-active' : ''}
              key={tab}
              onClick={() => selectTab(tab)}
              role="tab"
              type="button"
            >
              {t(`detail.${tab === 'content' ? 'contentTab' : 'historyTab'}`)}
            </button>
          ))}
        </div>

        {currentState === 'RETURNED' && (
          <section className="returned-panel" aria-labelledby="returned-heading">
            <div className="returned-panel__accent" aria-hidden="true" />
            <div>
              <div className="returned-panel__heading">
                <h2 id="returned-heading">{t('detail.returnReason')}</h2>
              </div>
              {visibleReturnComment && <p className="returned-panel__reason">{visibleReturnComment}</p>}
              <p className="returned-panel__instruction">{t('detail.returnInstruction')}</p>
            </div>
          </section>
        )}

        {activeTab === 'history' ? (
          <section className="history-card" aria-labelledby="history-heading">
            <h2 id="history-heading">{t('detail.historyTab')}</h2>
            <p>{t('detail.historyDescription')}</p>
            {historyLoading && <p>{t('detail.historyLoading')}</p>}
            {historyError && <InlineError>{historyError}</InlineError>}
            {!historyLoading && !historyError && historyRows.length === 0 && (
              <p>{t('detail.historyEmpty')}</p>
            )}
            {!historyLoading && !historyError && historyRows.length > 0 && (
              <Table caption={t('detail.historyEvents')}>
                <thead>
                  <tr>
                    <th scope="col">{t('detail.historyTransitionColumn')}</th>
                    <th scope="col">{t('detail.historyActorColumn')}</th>
                    <th scope="col">{t('detail.historyTimeColumn')}</th>
                    <th scope="col">{t('detail.historyCommentColumn')}</th>
                  </tr>
                </thead>
                <tbody>
                  {historyRows.map((event) => {
                    const from = event.fromState === null
                      ? t('detail.initialEvent')
                      : t(`states.${event.fromState}`);
                    const isRevisionEvent = submission.submission.supersedesId !== null
                      && event.fromState === 'APPROVED'
                      && event.toState === 'DRAFT';
                    return (
                      <tr className="history-table__row" key={event.eventId}>
                        <td><strong>{isRevisionEvent
                          ? t('detail.revisionHistoryLine', {
                            version: submission.submission.versionNo,
                            predecessorVersion: submission.submission.versionNo - 1,
                          })
                          : t('detail.historyTransition', { from, to: t(`states.${event.toState}`) })}</strong></td>
                        <td>
                          <div className="history-table__actor">
                            <span>{event.actorName ?? event.actor}</span>
                          </div>
                        </td>
                        <td><time className="numeric" dateTime={event.at}>{formatDateTime(event.at)}</time></td>
                        <td className="history-table__comment">{eventComment(event)}</td>
                      </tr>
                    );
                  })}
                </tbody>
              </Table>
            )}
          </section>
        ) : (
          <Suspense fallback={<div className="content-card grid-loading">{t('detail.gridLoading')}</div>}>
            <LazyGridWorkspace
              onRegisterFlush={registerGridFlush}
              onShortfallChange={setShortfallOffsets}
              onValidationChange={setMissingCells}
              submission={submission}
            />
          </Suspense>
        )}
      </section>

      <aside className="action-rail" aria-labelledby="actions-heading" id="actions-panel">
        <section className="action-card">
          <div className="action-card__heading"><h2 id="actions-heading">{t('detail.actionTitle')}</h2></div>
          {nextStates.length === 0 && revisionTarget === undefined && <p className="action-card__hint">{t('detail.noActions')}</p>}
          <div className="detail-action-groups">
            {(workflowTargets.length > 0 || revisionTarget !== undefined || submission.canEditCells) && (
              <div aria-labelledby="workflow-actions-heading" className="action-group" role="group">
                <h3 className="action-group__heading" id="workflow-actions-heading">{t('detail.nextActions')}</h3>
                <div className="action-list">
                  {revisionTarget !== undefined && (
                    <Button
                      className="button--full"
                      data-action-role={revisionTarget === primaryTarget ? 'primary' : 'secondary'}
                      onClick={() => beginTransition(revisionTarget)}
                      variant={revisionTarget === primaryTarget ? 'primary' : 'secondary'}
                    >
                      {t(`action.${revisionTarget}`)}
                    </Button>
                  )}
                  {workflowTargets.map((target) => (
                    <Button
                      aria-describedby={target === 'SUBMITTED' && submitBlocked
                        ? 'submit-blocked'
                        : undefined}
                      className="button--full"
                      data-action-role={target === primaryTarget ? 'primary' : 'secondary'}
                      disabled={isDisabledTarget(target)}
                      key={target}
                      onClick={() => beginTransition(target)}
                      variant={target === primaryTarget ? 'primary' : 'secondary'}
                    >
                      {t(`action.${target}`)}
                    </Button>
                  ))}
                </div>
                {submission.canEditCells && (
                  <Button
                    className="button--full detail-save-button"
                    data-action-role="secondary"
                    onClick={() => { void saveDraft(); }}
                    variant="ghost"
                  >
                    {t(currentState === 'DRAFT' ? 'common.saveDraft' : 'common.saveChanges')}
                  </Button>
                )}
                {submitBlocked && <InlineError id="submit-blocked">{t('detail.adjustmentReasonRequired', { cells: missingCells.join(', ') })}</InlineError>}
                {consolidationSubmitBlocked && <InlineError id="consolidation-submit-blocked">{t('detail.consolidationNotReadyNotice')}</InlineError>}
                {needsComment && !isRevisionPending && (
                  <div className="comment-composer">
                    {pendingTarget === 'SUBMITTED' && shortfallOffsets.length > 0 && (
                      <p className="comment-composer__hint">
                        {t('detail.minimumCashCommentRequired', { periods: shortfallPeriods })}
                      </p>
                    )}
                    <div className="field-heading"><label htmlFor="transition-comment">{t('detail.commentLabel')}</label><span>{t('common.required')}</span></div>
                    <TextArea
                      aria-describedby={commentError ? 'comment-error' : undefined}
                      aria-label={t('detail.commentLabel')}
                      id="transition-comment"
                      maxLength={1000}
                      onChange={(event) => { setComment(event.target.value); setCommentError(false); }}
                      placeholder={t('detail.commentPlaceholder')}
                      value={comment}
                    />
                    {commentError && <InlineError id="comment-error">{t(
                      pendingTarget === 'SUBMITTED' && shortfallOffsets.length > 0
                        ? 'detail.submitCommentRequired'
                        : 'detail.commentRequired',
                    )}</InlineError>}
                    <div className="comment-composer__footer">
                      <span className="numeric">{t('detail.commentCounter', { count: comment.length })}</span>
                      <Button onClick={() => { setPendingTarget(null); setComment(''); setCommentError(false); }} variant="ghost">
                        {t('common.cancel')}
                      </Button>
                      <Button onClick={confirmTransition}>{t('common.confirm')}</Button>
                    </div>
                  </div>
                )}
              </div>
            )}
            {destructiveTargets.length > 0 && (
              <div aria-labelledby="destructive-actions-heading" className="action-group action-group--destructive" role="group">
                <h3 className="action-group__heading" id="destructive-actions-heading">{t('detail.destructiveActions')}</h3>
                {destructiveTargets.map((target) => (
                  <Button
                    className="button--full"
                    data-action-role="destructive"
                    key={target}
                    onClick={() => beginTransition(target)}
                    variant="danger"
                  >
                    {t(`action.${target}`)}
                  </Button>
                ))}
              </div>
            )}
          </div>
          <section className="export-action" aria-labelledby="export-heading">
            <h3 id="export-heading">{t('export.title')}</h3>
            <Select
              disabled={exportPending || exportUnpinned}
              id="export-format"
              label={t('export.formatLabel')}
              onChange={(event) => setExportFormat(event.target.value as ExportFormat)}
              value={exportFormat}
            >
              <option value="XLSX">{t('export.formatXlsx')}</option>
              <option value="PDF">{t('export.formatPdf')}</option>
            </Select>
            <Button
              className="button--full"
              data-action-role="secondary"
              disabled={exportPending || exportUnpinned}
              onClick={() => { void onExport(exportFormat); }}
              variant="secondary"
            >
              {exportState === 'QUEUED'
                ? t('export.requesting')
                : exportState === 'RUNNING'
                  ? t('export.running')
                  : t(exportFormat === 'PDF' ? 'export.requestPdf' : 'export.requestXlsx')}
            </Button>
            {exportUnpinned && <p className="action-card__hint">{t('export.unpinnedUnavailable')}</p>}
            {exportError && <InlineError>{exportError}</InlineError>}
          </section>
        </section>

        <section className="workflow-card" aria-labelledby="workflow-heading">
          <h2 id="workflow-heading">{t('detail.workflow')}</h2>
          <ol className="workflow-list">
            {workflowTrack(currentState).map(({ state, isCurrent, isPast, isDone }) => (
              <li className={isCurrent ? 'is-current' : isPast ? 'is-past' : ''} key={state}>
                <span className="workflow-list__marker">{isDone ? <Icon name="check" size={14} /> : null}</span>
                <span>{t(`states.${state}`)}</span>
              </li>
            ))}
          </ol>
        </section>
      </aside>

      {cancelOpen && (
        <Modal
          description={t('detail.cancelDescription')}
          footer={<><Button onClick={() => setCancelOpen(false)} variant="ghost">{t('common.cancel')}</Button><Button onClick={cancelSubmission} variant="danger">{t('detail.cancelConfirm')}</Button></>}
          onClose={() => setCancelOpen(false)}
          closeLabel={t('common.close')}
          title={t('detail.cancelTitle')}
        />
      )}

      {pendingTarget === 'APPROVED' && (
        <Modal
          description={t('detail.approvalDescription')}
          footer={<>
            <Button onClick={() => { setPendingTarget(null); setComment(''); }} variant="ghost">{t('common.cancel')}</Button>
            <Button onClick={confirmTransition} variant="primary">{t('common.confirm')}</Button>
          </>}
          onClose={() => { setPendingTarget(null); setComment(''); }}
          closeLabel={t('common.close')}
          title={t('detail.approvalTitle')}
        >
          <div className="comment-composer">
            <div className="field-heading">
              <label htmlFor="approval-comment">{t('detail.approvalCommentLabel')}</label>
              <span>{t('common.optional')}</span>
            </div>
            <TextArea
              aria-label={t('detail.approvalCommentLabel')}
              id="approval-comment"
              maxLength={1000}
              onChange={(event) => { setComment(event.target.value); }}
              placeholder={t('detail.approvalCommentPlaceholder')}
              value={comment}
            />
            <div className="comment-composer__footer">
              <span className="numeric">{t('detail.commentCounter', { count: comment.length })}</span>
            </div>
          </div>
        </Modal>
      )}

      {isRevisionPending && (
        <Modal
          description={t('detail.revisionDescription')}
          footer={<>
            <Button onClick={() => { setPendingTarget(null); setComment(''); setCommentError(false); }} variant="ghost">{t('common.cancel')}</Button>
            <Button onClick={confirmTransition} variant="primary">{t('common.confirm')}</Button>
          </>}
          onClose={() => { setPendingTarget(null); setComment(''); setCommentError(false); }}
          closeLabel={t('common.close')}
          title={t('detail.revisionTitle')}
        >
          <div className="comment-composer">
            <div className="field-heading">
              <label htmlFor="revision-reason">{t('detail.revisionReasonLabel')}</label>
              <span>{t('common.required')}</span>
            </div>
            <TextArea
              aria-describedby={commentError ? 'revision-reason-error' : undefined}
              aria-label={t('detail.revisionReasonLabel')}
              id="revision-reason"
              maxLength={1000}
              onChange={(event) => { setComment(event.target.value); setCommentError(false); }}
              placeholder={t('detail.revisionReasonPlaceholder')}
              value={comment}
            />
            {commentError && <InlineError id="revision-reason-error">{t('detail.revisionReasonRequired')}</InlineError>}
            <div className="comment-composer__footer">
              <span className="numeric">{t('detail.commentCounter', { count: comment.length })}</span>
            </div>
          </div>
        </Modal>
      )}
    </div>
  );
}
