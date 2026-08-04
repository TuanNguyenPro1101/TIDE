import { useState } from 'react';
import { useTranslation } from 'react-i18next';
import { legalNextStates, transitionRequiresComment, type SubmissionState } from '@tide/shared';
import { formatDate, formatMoney, formatNumber } from '../../i18n';
import { Icon } from '../../components/icons';
import { Badge, Button, InlineError, Modal, TextArea } from '../../components/ui';
import type { DemoSubmission } from './fixture';

const SPINE = ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'APPROVED'] as const;

/**
 * The progress track has to agree with the state badge.
 *
 * It previously ticked DRAFT, SUBMITTED and UNDER_REVIEW as completed whenever
 * the submission was RETURNED, and never showed RETURNED at all — so the panel
 * read "passed review, awaiting approval" while the badge beside it read "sent
 * back". In an approval tool that is a correctness defect, not a styling one.
 *
 * RETURNED and CANCELLED are off-spine states: they are inserted at the point
 * the submission actually reached, and nothing after them is ticked.
 */
export function workflowTrack(current: SubmissionState) {
  if (current === 'CANCELLED') {
    return [...SPINE.slice(0, 2), 'CANCELLED' as const].map((state, index, all) => ({
      state,
      isCurrent: index === all.length - 1,
      isPast: index < all.length - 1,
    }));
  }

  const states: SubmissionState[] = current === 'RETURNED'
    ? ['DRAFT', 'SUBMITTED', 'UNDER_REVIEW', 'RETURNED', 'APPROVED']
    : [...SPINE];

  const currentIndex = states.indexOf(current);
  return states.map((state, index) => ({
    state,
    isCurrent: index === currentIndex,
    isPast: index < currentIndex,
  }));
}

type DetailProps = {
  submission: DemoSubmission;
  onBack: () => void;
  onTransition: (target: SubmissionState, comment: string) => void;
  onSaveDraft: () => void;
};

export function SubmissionDetail({ submission, onBack, onTransition, onSaveDraft }: DetailProps) {
  const { t } = useTranslation();
  const [pendingTarget, setPendingTarget] = useState<SubmissionState | null>(null);
  const [comment, setComment] = useState('');
  const [commentError, setCommentError] = useState(false);
  const [cancelOpen, setCancelOpen] = useState(false);
  const currentState = submission.summary.state;
  const nextStates = legalNextStates(currentState);
  const needsComment = pendingTarget ? transitionRequiresComment(currentState, pendingTarget) : false;
  const lineItems = [
    { id: '01', unitKey: 'unitA' as const, amount: 125000000 },
    { id: '02', unitKey: 'unitB' as const, amount: 250000000 },
    { id: '03', unitKey: 'unitC' as const, amount: 625000000 },
  ];

  const beginTransition = (target: SubmissionState) => {
    if (target === 'CANCELLED') {
      setCancelOpen(true);
      return;
    }
    if (transitionRequiresComment(currentState, target)) {
      setPendingTarget(target);
      setCommentError(false);
      return;
    }
    onTransition(target, '');
  };

  const confirmTransition = () => {
    if (!pendingTarget) return;
    if (needsComment && !comment.trim()) {
      setCommentError(true);
      return;
    }
    onTransition(pendingTarget, comment.trim());
    setPendingTarget(null);
    setComment('');
    setCommentError(false);
  };

  const cancelSubmission = () => {
    setCancelOpen(false);
    onTransition('CANCELLED', '');
  };

  return (
    <div className="detail-layout">
      <section className="workspace-panel detail-panel" aria-labelledby="detail-heading">
        <div className="detail-topbar">
          <Button icon="arrow-left" variant="ghost" onClick={onBack}>{t('common.back')}</Button>
          <div className="detail-topbar__actions">
            <Badge state={currentState}>{t(`states.${currentState}`)}</Badge>
            <span className="detail-topbar__separator" aria-hidden="true" />
            <span>{t('detail.version')} <strong className="numeric">{submission.summary.versionNo}</strong></span>
          </div>
        </div>

        <div className="detail-heading">
          <div>
            <p className="section-kicker">{t('app.detail')}</p>
            <h1 id="detail-heading">{t(`demo.units.${submission.unitKey}`)}</h1>
            <p>{t('detail.description')}</p>
          </div>
          <div className="detail-heading__id numeric">{t('common.identifierValue', { id: submission.summary.submissionId.slice(-4) })}</div>
        </div>

        <div className="detail-meta-grid">
          <div><span>{t('queue.period')}</span><strong>{t('demo.period')}</strong></div>
          <div><span>{t('detail.dueDate')}</span><strong className="numeric">{formatDate(submission.summary.dueAt)}</strong></div>
          <div><span>{t('detail.currentStage')}</span><strong>{t(`demo.stages.${submission.stageKey}`)}</strong></div>
          <div><span>{t('detail.lockOwner')}</span><strong>{currentState === 'UNDER_REVIEW' ? t('demo.lockOwner') : t('detail.unlocked')}</strong></div>
        </div>

        <div className="detail-tabs" role="tablist" aria-label={t('detail.overviewTab')}>
          <button className="is-active" role="tab" aria-selected="true" type="button">{t('detail.overviewTab')}</button>
          <button role="tab" aria-selected="false" type="button">{t('detail.contentTab')}</button>
          <button role="tab" aria-selected="false" type="button">{t('detail.attachmentsTab')}</button>
          <button role="tab" aria-selected="false" type="button">{t('detail.historyTab')}</button>
        </div>

        {submission.returnedReasonKey && currentState === 'RETURNED' && (
          <section className="returned-panel" aria-labelledby="returned-heading">
            <div className="returned-panel__accent" aria-hidden="true" />
            <div>
              <div className="returned-panel__heading">
                <h2 id="returned-heading">{t('detail.returnReason')}</h2>
                <Badge state="RETURNED">{t('states.RETURNED')}</Badge>
              </div>
              <p className="returned-panel__reason">{t(submission.returnedReasonKey)}</p>
              <p className="returned-panel__instruction">{t('detail.returnInstruction')}</p>
              <dl className="returned-panel__meta">
                <div><dt>{t('detail.returnedBy')}</dt><dd>{t('demo.approver')}</dd></div>
                <div><dt>{t('detail.returnedAt')}</dt><dd className="numeric">{formatDate('2026-01-22T08:00:00+07:00')}</dd></div>
              </dl>
            </div>
          </section>
        )}

        <div className="detail-content-grid">
          <section className="content-card" aria-labelledby="summary-heading">
            <h2 id="summary-heading">{t('detail.summary')}</h2>
            <dl className="summary-list">
              <div><dt>{t('detail.totalValue')}</dt><dd className="amount-emphasis numeric">{formatMoney(currentState === 'RETURNED' ? 1600000000 : 1000000000, 'VND')}</dd></div>
              <div><dt>{t('detail.currency')}</dt><dd>{t('demo.currency')}</dd></div>
              <div><dt>{t('detail.createdAt')}</dt><dd className="numeric">{formatDate(submission.summary.createdAt)}</dd></div>
              <div><dt>{t('detail.submittedAt')}</dt><dd className="numeric">{formatDate(submission.summary.submittedAt)}</dd></div>
            </dl>
            <div className="note-box"><span>{t('detail.note')}</span><p>{t('demo.note')}</p></div>
          </section>

          <section className="content-card content-card--table" aria-labelledby="line-items-heading">
            <div className="content-card__heading"><h2 id="line-items-heading">{t('detail.lineItems')}</h2><span className="numeric">{formatNumber(lineItems.length)}</span></div>
            <table className="mini-table">
              <thead><tr><th scope="col">{t('queue.identifier')}</th><th scope="col">{t('detail.note')}</th><th scope="col" className="numeric-cell">{t('detail.amount')}</th></tr></thead>
              <tbody>
                {lineItems.map((lineItem) => (
                  <tr key={lineItem.id}><td className="numeric">{lineItem.id}</td><td>{t(`demo.units.${lineItem.unitKey}`)}</td><td className="numeric-cell">{formatMoney(lineItem.amount, 'VND')}</td></tr>
                ))}
              </tbody>
              <tfoot><tr><th colSpan={2}>{t('detail.total')}</th><th className="numeric-cell">{formatMoney(1000000000, 'VND')}</th></tr></tfoot>
            </table>
          </section>
        </div>
      </section>

      <aside className="action-rail" aria-labelledby="actions-heading">
        <section className="action-card">
          <div className="action-card__heading"><h2 id="actions-heading">{t('detail.actionTitle')}</h2><span className="action-card__count numeric">{nextStates.length}</span></div>
          <p className="action-card__hint">{t('detail.actionHint')}</p>
          <div className="action-list">
            {nextStates.map((target) => (
              <Button
                className="button--full"
                key={target}
                onClick={() => beginTransition(target)}
                variant={target === 'CANCELLED' || target === 'RETURNED' ? 'danger' : target === 'APPROVED' ? 'primary' : 'secondary'}
              >
                {t(`action.${target}`)}
              </Button>
            ))}
          </div>
          {needsComment && (
            <div className="comment-composer">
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
              {commentError && <InlineError id="comment-error">{t('detail.commentRequired')}</InlineError>}
              <div className="comment-composer__footer"><span className="numeric">{t('detail.commentCounter', { count: comment.length })}</span><Button onClick={confirmTransition}>{t('common.confirm')}</Button></div>
            </div>
          )}
          {submission.detail.canEditCells && <Button className="button--full" onClick={onSaveDraft} variant="ghost">{t(currentState === 'DRAFT' ? 'common.saveDraft' : 'common.saveChanges')}</Button>}
        </section>

        <section className="workflow-card" aria-labelledby="workflow-heading">
          <h2 id="workflow-heading">{t('detail.workflow')}</h2>
          <ol className="workflow-list">
            {workflowTrack(currentState).map(({ state, isCurrent, isPast }) => (
              <li className={isCurrent ? 'is-current' : isPast ? 'is-past' : ''} key={state}>
                <span className="workflow-list__marker">{isPast ? <Icon name="check" size={14} /> : null}</span>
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
    </div>
  );
}
