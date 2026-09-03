// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { meResponseSchema } from '@tide/shared';

import { I18nextProvider } from 'react-i18next';
import i18n from '../src/i18n';
import { ProfileMenu } from '../src/features/profile/ProfileMenu';

const profileWithNoName = meResponseSchema.parse({
  displayName: null,
  entityName: 'Đơn vị A',
  entityCode: 'UNIT_A',
  roleCode: 'UNIT_APPROVER',
});

// The avatar's own fallback letter is 'T', so a fixture whose initial is also
// 'T' cannot tell a derived initial from the constant. Pick a name that can.
const profileWithName = meResponseSchema.parse({
  displayName: 'Lê Văn Cường',
  entityName: 'Đơn vị B',
  entityCode: 'UNIT_B',
  roleCode: 'UNIT_APPROVER',
});

const profileWithPreparerRole = meResponseSchema.parse({
  displayName: 'F58 Unit A Preparer',
  entityName: 'Example Unit',
  entityCode: 'UNIT_A',
  roleCode: 'UNIT_PREPARER',
});

afterEach(() => cleanup());

function renderProfile(profile = profileWithNoName) {
  return render(
    <I18nextProvider i18n={i18n}>
      <ProfileMenu
        error={null}
        loading={false}
        onLogout={vi.fn()}
        onRequestProfile={vi.fn()}
        profile={profile}
      />
    </I18nextProvider>,
  );
}

describe('signed-in profile card', () => {
  it('shows an explicit name fallback, unit, and translated role for a null display name', () => {
    renderProfile();
    const avatar = screen.getByRole('button', { name: 'Mở thông tin tài khoản của Chưa đặt tên' });
    fireEvent.mouseEnter(avatar.parentElement!);

    const card = screen.getByRole('dialog', { name: 'Thông tin tài khoản' });
    expect(card.textContent).toContain('Chưa đặt tên');
    expect(card.textContent).toContain('Đơn vị A');
    expect(card.textContent).toContain('UNIT_A');
    expect(card.textContent).toContain('Người duyệt đơn vị');
    expect(card.textContent).not.toContain('null');
    expect(card.textContent).not.toContain('UNIT_APPROVER');
  });

  // Both cases below render a null name, so a card that showed the fallback
  // unconditionally would pass them and still hide every real user's identity —
  // which is the whole point of the round. This is the case that tells the two
  // apart.
  it('shows the display name, not the fallback, when the tenant has filled one in', () => {
    renderProfile(profileWithName);
    const avatar = screen.getByRole('button', { name: 'Mở thông tin tài khoản của Lê Văn Cường' });
    fireEvent.mouseEnter(avatar.parentElement!);

    const card = screen.getByRole('dialog', { name: 'Thông tin tài khoản' });
    expect(card.textContent).toContain('Lê Văn Cường');
    expect(card.textContent).toContain('Đơn vị B');
    expect(card.textContent).not.toContain('Chưa đặt tên');
    expect(avatar.textContent).toBe('L');
  });

  it('translates the preparer role instead of exposing its role code', () => {
    renderProfile(profileWithPreparerRole);
    fireEvent.mouseEnter(screen.getByRole('button').parentElement!);

    const card = screen.getByRole('dialog', { name: 'Thông tin tài khoản' });
    expect(card.textContent).toContain('Người lập đơn vị');
    expect(card.textContent).not.toContain('UNIT_PREPARER');
  });

  it('opens on focus and closes on Escape without making the avatar a logout control', () => {
    const onLogout = vi.fn();
    render(
      <I18nextProvider i18n={i18n}>
        <ProfileMenu
          error={null}
          loading={false}
          onLogout={onLogout}
          onRequestProfile={vi.fn()}
          profile={profileWithNoName}
        />
      </I18nextProvider>,
    );
    const avatar = screen.getByRole('button', { name: 'Mở thông tin tài khoản của Chưa đặt tên' });
    fireEvent.focus(avatar);
    expect(screen.getByRole('dialog')).toBeTruthy();
    expect(onLogout).not.toHaveBeenCalled();

    fireEvent.keyDown(avatar, { key: 'Escape' });
    expect(screen.queryByRole('dialog')).toBeNull();
  });
});
