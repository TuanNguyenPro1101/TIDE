// @vitest-environment jsdom

import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { App } from '../src/App';

afterEach(() => {
  cleanup();
});

describe('App', () => {
  it('renders the Vietnamese submission queue and returned preview', () => {
    render(<App />);

    expect(screen.getByRole('heading', { name: 'Danh sách hồ sơ' })).toBeTruthy();
    expect(screen.getByText('Hồ sơ cần bổ sung phần giải trình cho khoản điều chỉnh chưa xác minh.')).toBeTruthy();
    expect(screen.getAllByText('Đơn vị B').length).toBeGreaterThan(0);
  });

  it('derives returned actions from the shared state machine without offering DRAFT', () => {
    render(<App />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Xem chi tiết' })[1]!);

    expect(screen.getByRole('heading', { name: 'Đơn vị B' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Gửi duyệt' })).toBeTruthy();
    expect(screen.queryByRole('button', { name: 'Tạo bản sửa mới' })).toBeNull();
    expect(screen.queryByRole('textbox', { name: 'Nhận xét cho bước chuyển' })).toBeNull();
  });

  it('requires a comment for UNDER_REVIEW to RETURNED', () => {
    render(<App />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Xem chi tiết' })[2]!);
    fireEvent.click(screen.getByRole('button', { name: 'Trả lại' }));

    const commentBox = screen.getByRole('textbox', { name: 'Nhận xét cho bước chuyển' });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect(screen.getByText('Vui lòng nhập nhận xét trước khi trả lại hồ sơ.')).toBeTruthy();

    fireEvent.change(commentBox, { target: { value: 'Đề nghị bổ sung giải trình.' } });
    fireEvent.click(screen.getByRole('button', { name: 'Xác nhận' }));
    expect(screen.getByText('Hồ sơ cần bổ sung phần giải trình cho khoản điều chỉnh chưa xác minh.')).toBeTruthy();
  });

  it('shows the seeded cash-flow indicators and the visible opening-balance adjustment', () => {
    render(<App />);

    fireEvent.click(screen.getAllByRole('button', { name: 'Xem chi tiết' })[1]!);

    expect(screen.getByRole('heading', { name: 'Các chỉ tiêu dòng tiền' })).toBeTruthy();
    expect(screen.getByText('CASH_OPENING')).toBeTruthy();
    expect(screen.getByText('CASH_RECEIPTS')).toBeTruthy();
    expect(screen.getByText('CASH_PAYMENTS')).toBeTruthy();
    expect(screen.getByText('CASH_NET')).toBeTruthy();
    expect(screen.getByText('Chưa xác minh: hệ số kế thừa; ý nghĩa nguồn chưa rõ.')).toBeTruthy();
    expect(screen.queryByRole('tab', { name: 'Tài liệu đính kèm' })).toBeNull();
  });
});
