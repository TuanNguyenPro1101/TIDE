import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { canTransition, type SubmissionState } from '@tide/shared';
import { Icon } from './components/icons';
import { Toast } from './components/ui';
import { TypographySpec } from './design/TypographySpec';
import { SubmissionDetail } from './features/submissions/SubmissionDetail';
import { DEMO_SUBMISSIONS, findDemoSubmission, withSubmissionState } from './features/submissions/fixture';
import { SubmissionQueue } from './features/submissions/SubmissionQueue';
import './i18n';
import './design/tokens.css';
import './styles.css';

type View = 'queue' | 'detail';

const navItems = [
  { key: 'overview', icon: 'grid' as const },
  { key: 'submissions', icon: 'document' as const },
  { key: 'units', icon: 'users' as const },
  { key: 'catalog', icon: 'sliders' as const },
  { key: 'reports', icon: 'activity' as const },
] as const;

export function App() {
  const { t } = useTranslation();
  const [view, setView] = useState<View>('queue');
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [selectedId, setSelectedId] = useState(DEMO_SUBMISSIONS[1]!.summary.submissionId);
  const [submissions, setSubmissions] = useState(DEMO_SUBMISSIONS);
  const [toastVisible, setToastVisible] = useState(false);

  useEffect(() => {
    document.title = t('app.title');
  }, [t]);

  if (new URLSearchParams(window.location.search).get('view') === 'type-spec') {
    return <TypographySpec />;
  }

  const selected = submissions.find((submission) => submission.summary.submissionId === selectedId)
    ?? findDemoSubmission(selectedId);

  const showQueue = () => setView('queue');

  const openDetail = (submissionId: string) => {
    setSelectedId(submissionId);
    setView('detail');
  };

  const handleTransition = (target: SubmissionState, comment: string) => {
    const current = submissions.find((submission) => submission.summary.submissionId === selectedId);
    if (!current || !canTransition(current.summary.state, target)) {
      setToastVisible(true);
      return;
    }

    void comment;
    const updated = withSubmissionState(current, target);
    const nextSubmission = target === 'RETURNED'
      ? { ...updated, returnedReasonKey: 'demo.returnReason' as const }
      : target === 'SUBMITTED'
        ? { ...updated, returnedReasonKey: undefined }
        : updated;
    setSubmissions((currentSubmissions) => currentSubmissions.map((submission) => (
      submission.summary.submissionId === selectedId ? nextSubmission : submission
    )));
    setToastVisible(true);
  };

  return (
    <div className={`app-frame ${navCollapsed ? 'is-nav-collapsed' : ''}`}>
      <aside className="side-nav" aria-label={t('app.productName')}>
        <div className="brand-lockup">
          <span className="brand-mark" aria-hidden="true">{t('app.logoMark')}</span>
          <span className="brand-word">{t('app.title')}</span>
        </div>

        <nav className="primary-nav" aria-label={t('nav.submissions')}>
          <p className="nav-section-label">{t('app.workspace')}</p>
          {navItems.map((item) => {
            const isActive = item.key === 'submissions';
            return (
              <button
                aria-current={isActive ? 'page' : undefined}
                aria-label={t(`nav.${item.key}`)}
                className={`nav-item ${isActive ? 'is-active' : 'is-unavailable'}`}
                disabled={!isActive}
                key={item.key}
                onClick={isActive ? showQueue : undefined}
                type="button"
              >
                <Icon name={item.icon} />
                <span>{t(`nav.${item.key}`)}</span>
              </button>
            );
          })}
        </nav>

        <div className="side-nav__footer">
          <button className="nav-item is-unavailable" aria-label={t('nav.administration')} disabled type="button">
            <Icon name="settings" />
            <span>{t('nav.administration')}</span>
          </button>
          <button
            aria-label={navCollapsed ? t('nav.expand') : t('nav.collapse')}
            className="nav-collapse"
            onClick={() => setNavCollapsed((collapsed) => !collapsed)}
            type="button"
          >
            <Icon name={navCollapsed ? 'chevron-right' : 'arrow-left'} />
            <span>{navCollapsed ? t('nav.expand') : t('nav.collapse')}</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar__leading">
            <button className="mobile-menu" aria-label={t('common.menu')} type="button"><Icon name="menu" /></button>
            <div>
              <p className="topbar__eyebrow">{t('app.title')}</p>
              <p className="topbar__context">{view === 'queue' ? t('app.queue') : t('app.detail')}</p>
            </div>
          </div>
          <div className="topbar__actions">
            <span className="environment-chip"><span className="environment-chip__dot" aria-hidden="true" />{t('app.workspace')}</span>
            <button className="avatar-button" aria-label={t('demo.creator')} type="button">{t('demo.avatar')}</button>
          </div>
        </header>

        <main className="app-content">
          {view === 'queue' ? (
            <SubmissionQueue
              onOpen={openDetail}
              onRefresh={() => setToastVisible(true)}
              onSelect={setSelectedId}
              selectedId={selectedId}
              submissions={submissions}
            />
          ) : (
            <SubmissionDetail
              onBack={showQueue}
              onSaveDraft={() => setToastVisible(true)}
              onTransition={handleTransition}
              submission={selected}
            />
          )}
        </main>
      </div>

      {toastVisible && <Toast closeLabel={t('common.dismiss')} onClose={() => setToastVisible(false)}>{t('detail.transitionComplete')}</Toast>}
    </div>
  );
}
