import { useRef, useState, type FocusEvent, type KeyboardEvent, type MouseEvent } from 'react';
import { useTranslation } from 'react-i18next';
import type { MeResponse } from '@tide/shared';

function displayNameOrFallback(profile: MeResponse | null, fallback: string): string {
  const displayName = profile?.displayName?.trim();
  return displayName || fallback;
}

function initialFor(profile: MeResponse | null, fallback: string): string {
  const displayName = profile?.displayName?.trim();
  return displayName ? Array.from(displayName)[0]!.toLocaleUpperCase('vi-VN') : fallback;
}

function roleLabel(roleCode: string, translate: (key: string) => string): string {
  switch (roleCode) {
    case 'PARENT_APPROVER': return translate('auth.roles.parentApprover');
    case 'UNIT_APPROVER': return translate('auth.roles.unitApprover');
    case 'UNIT_PREPARER': return translate('auth.roles.unitPreparer');
    default: return translate('auth.roleUnavailable');
  }
}

export interface ProfileMenuProps {
  readonly profile: MeResponse | null;
  readonly loading: boolean;
  readonly error: unknown;
  readonly onRequestProfile: () => void;
  readonly onLogout: () => void;
}

export function ProfileMenu({
  profile,
  loading,
  error,
  onRequestProfile,
  onLogout,
}: ProfileMenuProps) {
  const { t } = useTranslation();
  const [open, setOpen] = useState(false);
  const [focusWithin, setFocusWithin] = useState(false);
  const suppressFocusOpen = useRef(false);
  const avatarRef = useRef<HTMLButtonElement>(null);
  const fallbackName = t('auth.noDisplayName');
  const profileName = displayNameOrFallback(profile, fallbackName);
  const isLoading = loading || (profile === null && error === null);

  const openCard = () => {
    onRequestProfile();
    setOpen(true);
  };

  const handleFocus = () => {
    setFocusWithin(true);
    if (suppressFocusOpen.current) {
      suppressFocusOpen.current = false;
      return;
    }
    openCard();
  };

  const handleBlur = (event: FocusEvent<HTMLDivElement>) => {
    const nextTarget = event.relatedTarget;
    if (!(nextTarget instanceof Node) || !event.currentTarget.contains(nextTarget)) {
      setFocusWithin(false);
      setOpen(false);
    }
  };

  const handleKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key !== 'Escape' || !open) return;
    event.preventDefault();
    event.stopPropagation();
    suppressFocusOpen.current = true;
    setOpen(false);
    avatarRef.current?.focus();
  };

  const handleMouseLeave = (event: MouseEvent<HTMLDivElement>) => {
    if (!focusWithin && !event.currentTarget.contains(document.activeElement)) setOpen(false);
  };

  return (
    <div
      className="profile-menu"
      onBlur={handleBlur}
      onFocus={handleFocus}
      onKeyDown={handleKeyDown}
      onMouseEnter={openCard}
      onMouseLeave={handleMouseLeave}
    >
      <button
        ref={avatarRef}
        aria-controls="profile-card"
        aria-expanded={open}
        aria-haspopup="dialog"
        aria-label={t('auth.profileButton', { name: profileName })}
        className="avatar-button"
        onClick={openCard}
        type="button"
      >
        {initialFor(profile, t('auth.avatar'))}
      </button>
      {open && (
        <div aria-label={t('auth.profileCardTitle')} className="profile-card" id="profile-card" role="dialog">
          <h2>{t('auth.profileCardTitle')}</h2>
          {isLoading ? (
            <p className="profile-card__status">{t('auth.profileLoading')}</p>
          ) : error !== null ? (
            <p className="profile-card__status" role="alert">{t('auth.profileUnavailable')}</p>
          ) : profile ? (
            <dl className="profile-card__details">
              <div>
                <dt>{t('auth.displayName')}</dt>
                <dd>{profileName}</dd>
              </div>
              <div>
                <dt>{t('auth.entityName')}</dt>
                <dd>{profile.entityName}</dd>
              </div>
              <div>
                <dt>{t('auth.entityCode')}</dt>
                <dd>{profile.entityCode}</dd>
              </div>
              <div>
                <dt>{t('auth.role')}</dt>
                <dd>{roleLabel(profile.roleCode, t)}</dd>
              </div>
            </dl>
          ) : null}
          <button className="button button--ghost profile-card__logout" onClick={onLogout} type="button">
            {t('auth.logout')}
          </button>
        </div>
      )}
    </div>
  );
}
