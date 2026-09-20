import { useCallback, useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { periodOffsetToYearMonth, type ExportFormat, type ExportState, type GetSubmissionResponse, type SubmissionEvent, type SubmissionState, type SubmissionSummary } from '@tide/shared';
import { AuthProvider, type AuthContextValue, useAuth } from './auth';
import { Icon } from './components/icons';
import { Toast } from './components/ui';
import { TypographySpec } from './design/TypographySpec';
import {
  approveSubmission,
  ApiRequestError,
  createExport,
  downloadExportFile,
  getExportStatus,
  getSubmission,
  getSubmissionEvents,
  listSubmissions,
  refreshConsolidationInputs,
  reviseSubmission,
  submitSubmission,
  transitionSubmission,
  configureApiClient,
} from './features/submissions/api';
import { SubmissionDetail } from './features/submissions/SubmissionDetail';
import { SubmissionProgressBoard } from './features/submissions/SubmissionProgressBoard';
import { SubmissionQueue } from './features/submissions/SubmissionQueue';
import { useSubmissionProcessingPoll } from './features/submissions/useSubmissionProcessingPoll';
import { ReportsView } from './features/reports/ReportsView';
import { Administration } from './features/administration/Administration';
import { ProfileMenu } from './features/profile/ProfileMenu';
import { useCurrentUser } from './features/profile/hooks';
import { TemplateCatalogue } from './features/templates/TemplateCatalogue';
import { TemplateEditor } from './features/templates/TemplateEditor';
import './i18n';
import './design/tokens.css';
import './styles.css';
import { defaultRuntimeConfig, type RuntimeConfig } from './runtime-config';

type View = 'queue' | 'progress' | 'detail' | 'templates' | 'template-editor' | 'report' | 'administration';

const navItems = [
  { key: 'overview', icon: 'grid' as const, target: 'progress' as const, views: ['progress'] as const },
  { key: 'submissions', icon: 'document' as const, target: 'queue' as const, views: ['queue', 'detail'] as const },
  { key: 'catalog', icon: 'sliders' as const, target: 'templates' as const, views: ['templates', 'template-editor'] as const },
  { key: 'reports', icon: 'activity' as const, target: 'report' as const, views: ['report'] as const },
] as const;

function displayError(
  error: unknown,
  t: (key: string, options?: Record<string, unknown>) => string,
  periodCode?: string,
): string {
  if (error instanceof ApiRequestError) {
    if (error.code === 'MIN_CASH_COMMENT_REQUIRED' && Array.isArray(error.params.periodOffsets)) {
      const periods = error.params.periodOffsets
        .filter((offset): offset is number => typeof offset === 'number' && Number.isInteger(offset))
        .map((offset) => {
          if (periodCode === undefined) return t('detail.minimumCashPeriod', { month: offset + 1 });
          const { year, month } = periodOffsetToYearMonth(periodCode, offset);
          return t('common.monthLabel', {
            month: String(month).padStart(2, '0'),
            year,
          });
        })
        .join(t('common.separator'));
      return t(error.messageKey, { ...error.params, periods });
    }
    return t(error.messageKey, error.params);
  }
  return t('errors.unexpected');
}

function exportFailureMessageKey(code: string | null): string {
  switch (code) {
    case 'NOT_FOUND': return 'export.error.notFound';
    case 'NOT_READY': return 'export.error.notReady';
    case 'FILE_NOT_FOUND': return 'export.error.fileNotFound';
    case 'FILE_EXPIRED': return 'export.error.fileExpired';
    case 'WORKER_LOST': return 'export.error.workerLost';
    case 'FILE_STORE_UNAVAILABLE': return 'export.error.fileStoreUnavailable';
    case 'SNAPSHOT_MISSING': return 'export.error.snapshotMissing';
    case 'MATERIALISE_FAILED': return 'export.error.materialiseFailed';
    case 'CURRENCY_UNRESOLVED': return 'export.error.currencyUnresolved';
    case 'FORMAT_UNSUPPORTED': return 'export.error.formatUnsupported';
    case 'GENERATION_FAILED': return 'export.error.failed';
    default: return 'export.error.failed';
  }
}

export interface AppProps {
  runtimeConfig?: RuntimeConfig;
  /** Test seam; production entrypoints always use AuthProvider. */
  authOverride?: AuthContextValue;
}

export function App({ runtimeConfig = defaultRuntimeConfig, authOverride }: AppProps = {}) {
  if (authOverride) return <AppShell auth={authOverride} />;
  return (
    <AuthProvider config={runtimeConfig}>
      <ProtectedApp />
    </AuthProvider>
  );
}

function ProtectedApp() {
  const auth = useAuth();
  if (auth.status !== 'authenticated') return <AuthenticationScreen auth={auth} />;
  return <AppShell auth={auth} />;
}

function AuthenticationScreen({ auth }: { auth: AuthContextValue }) {
  const { t } = useTranslation();
  const unavailable = auth.status === 'unavailable';
  const busy = auth.status === 'checking';

  return (
    <main className="auth-screen">
      <section className="auth-card" aria-labelledby="auth-heading">
        <div className="brand-lockup auth-card__brand">
          <img alt={t('app.title')} className="brand-logo" src="/brand/tide-logo.png" />
        </div>
        <p className="section-kicker">{t('app.productName')}</p>
        <h1 id="auth-heading">{t('auth.signInTitle')}</h1>
        <p>{t('auth.signInDescription')}</p>
        {(auth.errorKey || unavailable) && (
          <p className="auth-card__error" role="alert">
            {t(auth.errorKey ?? 'auth.unavailable')}
          </p>
        )}
        <button
          className="button button--primary button--full"
          disabled={busy}
          onClick={unavailable ? () => { void auth.retryAuthAvailability(); } : auth.login}
          type="button"
        >
          {busy ? t('auth.signingIn') : unavailable ? t('auth.retry') : t('auth.signIn')}
        </button>
      </section>
    </main>
  );
}

function AppShell({ auth }: { auth: AuthContextValue }) {
  const { t } = useTranslation();
  const [view, setView] = useState<View>('queue');
  const [selectedTemplateVersionId, setSelectedTemplateVersionId] = useState<string | null>(null);
  const [navCollapsed, setNavCollapsed] = useState(false);
  const [navOpen, setNavOpen] = useState(false);
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const [submissions, setSubmissions] = useState<SubmissionSummary[]>([]);
  const [detail, setDetail] = useState<GetSubmissionResponse | null>(null);
  const [historyEvents, setHistoryEvents] = useState<readonly SubmissionEvent[] | null>(null);
  const [historyLoading, setHistoryLoading] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const [consolidationRefreshing, setConsolidationRefreshing] = useState(false);
  const [consolidationError, setConsolidationError] = useState<string | null>(null);
  const [queueLoading, setQueueLoading] = useState(true);
  const [detailLoading, setDetailLoading] = useState(false);
  const [queueError, setQueueError] = useState<string | null>(null);
  const [detailError, setDetailError] = useState<string | null>(null);
  const [returnComment, setReturnComment] = useState<string | null>(null);
  const [toastVisible, setToastVisible] = useState(false);
  const [toastMessage, setToastMessage] = useState<string | null>(null);
  const [exportState, setExportState] = useState<ExportState | null>(null);
  const [exportError, setExportError] = useState<string | null>(null);
  const submitIdempotencyKey = useRef<string | null>(null);
  useEffect(() => {
    configureApiClient({
      baseUrl: auth.apiBaseUrl,
      getAccessToken: auth.getAccessToken,
      onUnauthorized: auth.expireSession,
      onAuthUnavailable: auth.markAuthUnavailable,
    });
  }, [auth.apiBaseUrl, auth.expireSession, auth.getAccessToken, auth.markAuthUnavailable]);

  // Fetched at mount, not on first hover: the avatar letter is what tells four
  // signed-in windows apart at a glance, and it cannot do that while it is
  // still the same constant for everybody. It must be declared *after* the
  // configureApiClient effect — effects run in declaration order, and this one
  // fires a request the moment it mounts. Above that line the client still has
  // no token source, `useCurrentUser` records the rejection, and it never
  // retries.
  const [profileRequested, setProfileRequested] = useState(true);
  const currentUser = useCurrentUser(profileRequested);
  const canAuthorTemplates = currentUser.profile?.roleCode === 'PARENT_APPROVER';
  const visibleNavItems = canAuthorTemplates
    ? navItems
    : navItems.filter((item) => item.key !== 'catalog');

  const loadQueue = useCallback(async () => {
    setQueueLoading(true);
    setQueueError(null);
    try {
      const result = await listSubmissions();
      setSubmissions(result.items);
      setSelectedId((current) => current && result.items.some((item) => item.submissionId === current)
        ? current
        : result.items.find((item) => item.state === 'RETURNED')?.submissionId
          ?? result.items[0]?.submissionId
          ?? null);
    } catch (error) {
      setQueueError(displayError(error, t));
    } finally {
      setQueueLoading(false);
    }
  }, [t]);

  useEffect(() => {
    setReturnComment(null);
    setHistoryEvents(null);
    setHistoryError(null);
    setConsolidationError(null);
    setExportState(null);
    setExportError(null);
    submitIdempotencyKey.current = null;
  }, [selectedId]);

  useEffect(() => {
    void loadQueue();
  }, [loadQueue]);

  useEffect(() => {
    if (!selectedId) {
      setDetail(null);
      return undefined;
    }
    let active = true;
    setDetailLoading(true);
    setDetailError(null);
    void getSubmission(selectedId)
      .then((result) => {
        if (active) setDetail(result);
      })
      .catch((error: unknown) => {
        if (active) setDetailError(displayError(error, t));
      })
      .finally(() => {
        if (active) setDetailLoading(false);
      });
    return () => { active = false; };
  }, [selectedId, t]);

  const handleProcessingSubmission = useCallback((result: GetSubmissionResponse) => {
    setDetail(result);
    setDetailError(null);
  }, []);

  const handleProcessingComplete = useCallback(() => {
    void loadQueue();
  }, [loadQueue]);

  const processingPoll = useSubmissionProcessingPoll({
    enabled: view === 'detail',
    fetchSubmission: getSubmission,
    onProcessingComplete: handleProcessingComplete,
    onSubmission: handleProcessingSubmission,
    submissionId: selectedId,
    submissionState: detail?.submission.submissionId === selectedId
      ? detail.submission.state
      : null,
  });

  useEffect(() => {
    document.title = t('app.title');
  }, [t]);

  useEffect(() => {
    if (!navOpen) return undefined;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === 'Escape') setNavOpen(false);
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [navOpen]);

  if (new URLSearchParams(window.location.search).get('view') === 'type-spec') {
    return <TypographySpec />;
  }

  const showQueue = () => setView('queue');


  const openDemoSubmission = () => setView(selectedId ? 'detail' : 'queue');

  const showTemplates = () => setView('templates');



  const openTemplateVersion = (tvId: string) => {
    setSelectedTemplateVersionId(tvId);
    setView('template-editor');
  };

  const openDetail = (submissionId: string) => {
    setSelectedId(submissionId);
    setView('detail');
  };

  const refreshAfterAction = async (submissionId = selectedId) => {
    await loadQueue();
    if (submissionId) {
      const refreshed = await getSubmission(submissionId);
      setDetail(refreshed);
    }
    setHistoryEvents(null);
  };

  const refreshProcessingDetail = async () => {
    await refreshAfterAction();
    processingPoll.restart();
  };

  const loadHistory = async () => {
    if (!selectedId || historyEvents !== null || historyLoading) return;
    setHistoryLoading(true);
    setHistoryError(null);
    try {
      const result = await getSubmissionEvents(selectedId);
      setHistoryEvents(result.events);
    } catch (error) {
      setHistoryError(displayError(error, t));
    } finally {
      setHistoryLoading(false);
    }
  };

  const handleRefreshConsolidation = async () => {
    if (!selectedId) return;
    setConsolidationRefreshing(true);
    setConsolidationError(null);
    try {
      await refreshConsolidationInputs({ submissionId: selectedId });
      await refreshAfterAction();
      setToastMessage(null);
      setToastVisible(true);
    } catch (error) {
      const message = displayError(error, t);
      setConsolidationError(message);
      setToastMessage(message);
      setToastVisible(true);
    } finally {
      setConsolidationRefreshing(false);
    }
  };

  const handleTransition = async (target: SubmissionState, comment: string) => {
    if (!selectedId) return;
    try {
      let action;
      if (target === 'SUBMITTED') {
        submitIdempotencyKey.current ??= globalThis.crypto.randomUUID();
        action = await submitSubmission({
          submissionId: selectedId,
          idempotencyKey: submitIdempotencyKey.current,
          ...(comment ? { comment } : {}),
        });
        if (action.submission.state === 'SUBMITTED') submitIdempotencyKey.current = null;
      } else if (target === 'APPROVED') {
        action = await approveSubmission({ submissionId: selectedId, ...(comment ? { comment } : {}) });
      } else {
        action = await transitionSubmission({
          submissionId: selectedId,
          target,
          ...(comment ? { comment } : {}),
        });
      }
      await refreshAfterAction();
      setReturnComment(target === 'RETURNED' ? action.event?.comment ?? null : null);
      setToastMessage(null);
      setToastVisible(true);
    } catch (error) {
      setToastMessage(displayError(error, t, detail?.submission.periodCode));
      setToastVisible(true);
    }
  };

  const handleRevise = async (comment: string) => {
    if (!selectedId) return;
    const predecessorId = selectedId;
    try {
      const action = await reviseSubmission({ submissionId: predecessorId, comment });
      await refreshAfterAction(action.submission.submissionId);
      setSelectedId(action.submission.submissionId);
      setReturnComment(null);
      setToastMessage(t('detail.revisionComplete'));
      setToastVisible(true);
    } catch (error) {
      setToastMessage(displayError(error, t, detail?.submission.periodCode));
      setToastVisible(true);
    }
  };

  const handleSaveDraft = async () => {
    try {
      await refreshAfterAction();
      setToastMessage(t('detail.saveComplete'));
      setToastVisible(true);
    } catch (error) {
      setToastMessage(displayError(error, t));
      setToastVisible(true);
    }
  };

  const handleExport = async (format: ExportFormat) => {
    if (!selectedId || exportState === 'QUEUED' || exportState === 'RUNNING') return;
    setExportState('QUEUED');
    setExportError(null);
    try {
      const created = await createExport(selectedId, { format });
      let status = await getExportStatus(created.exportId);
      setExportState(status.state);
      for (let attempt = 0; attempt < 120; attempt += 1) {
        if (status.state === 'DONE') {
          const file = await downloadExportFile(status.exportId);
          const url = URL.createObjectURL(file);
          const link = document.createElement('a');
          link.href = url;
          link.download = `tide-${status.exportId}.${status.format === 'PDF' ? 'pdf' : 'xlsx'}`;
          link.click();
          URL.revokeObjectURL(url);
          setExportState('DONE');
          setToastMessage(t('export.done'));
          setToastVisible(true);
          return;
        }
        if (status.state === 'FAILED') {
          throw new ApiRequestError(exportFailureMessageKey(status.error), {}, 500, status.error);
        }
        await new Promise<void>((resolve) => window.setTimeout(resolve, 500));
        status = await getExportStatus(created.exportId);
        setExportState(status.state);
      }
      throw new ApiRequestError('export.timeout');
    } catch (error) {
      const message = displayError(error, t);
      setExportState('FAILED');
      setExportError(message);
      setToastMessage(message);
      setToastVisible(true);
    }
  };

  const retryAuthentication = async () => {
    try {
      await auth.retryAuthAvailability();
      await loadQueue();
    } catch {
      setQueueError(t('auth.unavailable'));
    }
  };

  const navigate = (target: View) => {
    setView(target);
    setNavOpen(false);
  };

  const sectionKey = view === 'administration'
    ? 'administration'
    : navItems.find((item) => (item.views as readonly View[]).includes(view))?.key ?? 'submissions';
  // The breadcrumb's second segment is the only place the current record stays
  // named once the heading scrolls away. It is deliberately empty on list
  // screens rather than repeating the heading a few pixels below it.
  const breadcrumbContext = view === 'detail' && detail
    ? `${detail.submission.entityName}${t('common.separator')}${detail.submission.templateName}`
    : null;

  return (
    <div className={`app-frame ${navCollapsed ? 'is-nav-collapsed' : ''} ${navOpen ? 'is-nav-open' : ''}`.replace(/\s+/g, ' ').trim()}>
      <button
        aria-hidden={!navOpen}
        aria-label={t('nav.closeMenu')}
        className="nav-scrim"
        onClick={() => setNavOpen(false)}
        tabIndex={navOpen ? 0 : -1}
        type="button"
      />
      <aside className="side-nav" aria-label={t('app.productName')} id="primary-navigation">
        <div className="brand-lockup">
          <img alt="" aria-hidden="true" className="brand-mark" src="/brand/tide-mark.png" />
          <span className="brand-word">{t('app.title')}</span>
        </div>

        <nav className="primary-nav" aria-label={t('nav.primary')}>
          {visibleNavItems.map((item) => {
            const isActive = (item.views as readonly View[]).includes(view);
            return (
              <button
                aria-current={isActive ? 'page' : undefined}
                aria-label={t(`nav.${item.key}`)}
                className={`nav-item ${isActive ? 'is-active' : ''}`.trim()}
                key={item.key}
                onClick={() => navigate(item.target)}
                type="button"
              >
                <span aria-hidden="true" className="nav-item__rail" />
                <Icon name={item.icon} />
                <span className="nav-item__label">{t(`nav.${item.key}`)}</span>
              </button>
            );
          })}
        </nav>

        <div className="side-nav__footer">
          {canAuthorTemplates && (
            <button
              aria-current={view === 'administration' ? 'page' : undefined}
              aria-label={t('nav.administration')}
              className={`nav-item ${view === 'administration' ? 'is-active' : ''}`.trim()}
              onClick={() => navigate('administration')}
              type="button"
            >
              <span aria-hidden="true" className="nav-item__rail" />
              <Icon name="administration" />
              <span className="nav-item__label">{t('nav.administration')}</span>
            </button>
          )}
          <button
            aria-label={navCollapsed ? t('nav.expand') : t('nav.collapse')}
            className="nav-collapse"
            onClick={() => setNavCollapsed((collapsed) => !collapsed)}
            type="button"
          >
            <Icon name={navCollapsed ? 'chevron-right' : 'arrow-left'} />
            <span className="nav-item__label">{navCollapsed ? t('nav.expand') : t('nav.collapse')}</span>
          </button>
        </div>
      </aside>

      <div className="app-main">
        <header className="topbar">
          <div className="topbar__leading">
            <button
              aria-controls="primary-navigation"
              aria-expanded={navOpen}
              aria-label={navOpen ? t('nav.closeMenu') : t('nav.openMenu')}
              className="mobile-menu"
              onClick={() => setNavOpen((open) => !open)}
              type="button"
            >
              <Icon name={navOpen ? 'close' : 'menu'} />
            </button>
            <nav aria-label={t('nav.breadcrumb')} className="breadcrumb">
              {breadcrumbContext ? (
                <>
                  <button className="breadcrumb__link" onClick={showQueue} type="button">{t(`nav.${sectionKey}`)}</button>
                  <Icon name="chevron-right" size={14} />
                  <span className="breadcrumb__current">{breadcrumbContext}</span>
                </>
              ) : (
                <span className="breadcrumb__current">{t(`nav.${sectionKey}`)}</span>
              )}
            </nav>
          </div>
          <div className="topbar__actions">
            <ProfileMenu
              error={currentUser.error}
              loading={currentUser.loading}
              onLogout={auth.logout}
              onRequestProfile={() => setProfileRequested(true)}
              profile={currentUser.profile}
            />
          </div>
        </header>

        {auth.serviceUnavailable && (
          <div className="auth-service-banner" role="alert">
            <span>{t('auth.unavailable')}</span>
            <button className="button button--ghost" onClick={() => { void retryAuthentication(); }} type="button">
              {t('auth.retry')}
            </button>
          </div>
        )}

        <main className="app-content">
          {view === 'queue' ? (
            <SubmissionQueue
              error={queueError}
              loading={queueLoading}
              onOpen={openDetail}
              onRefresh={() => { void loadQueue().then(() => setToastVisible(true)); }}
              selectedId={selectedId}
              submissions={submissions}
            />
          ) : view === 'progress' ? (
            <SubmissionProgressBoard onOpenSubmission={openDetail} />
          ) : view === 'report' ? (
            <ReportsView />
          ) : view === 'administration' ? (
            <Administration />
          ) : view === 'templates' ? (
            <TemplateCatalogue onOpenVersion={openTemplateVersion} roleCode={currentUser.profile?.roleCode ?? null} />
          ) : view === 'template-editor' && selectedTemplateVersionId ? (
            <TemplateEditor
              onBack={showTemplates}
              onOpenSubmissions={openDemoSubmission}
              tvId={selectedTemplateVersionId}
            />
          ) : detailLoading ? (
            <section className="content-card grid-loading">{t('detail.gridLoading')}</section>
          ) : detailError || !detail ? (
            <section className="content-card"><p className="inline-error">{detailError ?? t('errors.unexpected')}</p><ButtonBack onBack={showQueue} label={t('common.back')} /></section>
          ) : (
            <SubmissionDetail
              onBack={showQueue}
              exportError={exportError}
              exportState={exportState}
              onExport={handleExport}
              onHistoryOpen={() => { void loadHistory(); }}
              onRefresh={refreshProcessingDetail}
              onRefreshConsolidation={handleRefreshConsolidation}
              onSaveDraft={handleSaveDraft}
              onTransition={handleTransition}
              onRevise={handleRevise}
              consolidationError={consolidationError}
              consolidationRefreshing={consolidationRefreshing}
              historyError={historyError}
              historyEvents={historyEvents ?? []}
              historyLoading={historyLoading}
              returnComment={returnComment}
              processingPollExhausted={processingPoll.exhausted}
              submission={detail}
            />
          )}
        </main>
      </div>

      {toastVisible && <Toast closeLabel={t('common.dismiss')} onClose={() => setToastVisible(false)}>{toastMessage ?? t('detail.transitionComplete')}</Toast>}
    </div>
  );
}

function ButtonBack({ onBack, label }: { onBack: () => void; label: string }) {
  return <button className="button button--ghost" onClick={onBack} type="button">{label}</button>;
}
