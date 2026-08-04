import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

const resources = {
  vi: {
    translation: {
      app: {
        title: 'TIDE',
        productName: 'Điều phối tờ trình',
        logoMark: 'T',
        queue: 'Danh sách tờ trình',
        detail: 'Chi tiết tờ trình',
        returned: 'Tờ trình bị trả lại',
        workspace: 'Không gian làm việc',
      },
      nav: {
        overview: 'Tổng quan',
        submissions: 'Tờ trình',
        units: 'Đơn vị',
        catalog: 'Danh mục',
        reports: 'Báo cáo',
        administration: 'Quản trị',
        collapse: 'Thu gọn thanh điều hướng',
        expand: 'Mở rộng thanh điều hướng',
      },
      common: {
        all: 'Tất cả',
        refresh: 'Làm mới',
        search: 'Tìm kiếm',
        close: 'Đóng',
        dismiss: 'Đóng thông báo',
        menu: 'Mở menu điều hướng',
        cancel: 'Hủy',
        confirm: 'Xác nhận',
        back: 'Quay lại danh sách',
        viewDetail: 'Xem chi tiết',
        saveDraft: 'Lưu bản nháp',
        saveChanges: 'Lưu nội dung',
        comment: 'Nhận xét',
        required: 'Bắt buộc',
        selected: 'Đã chọn',
        identifierValue: 'Mã tờ trình · {{id}}',
        noResults: 'Không có kết quả phù hợp',
        noResultsDescription: 'Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm.',
        notAvailable: '—',
      },
      queue: {
        description: 'Theo dõi các tờ trình cần xử lý trong kỳ.',
        stateFilter: 'Lọc theo trạng thái',
        searchPlaceholder: 'Tìm đơn vị, kỳ hoặc mã tờ trình',
        refreshComplete: 'Danh sách đã được làm mới.',
        selectedCount: '{{count}} tờ trình đang hiển thị',
        unit: 'Đơn vị',
        period: 'Kỳ',
        state: 'Trạng thái',
        version: 'Phiên bản',
        dueDate: 'Hạn xử lý',
        identifier: 'Mã tờ trình',
        openDetail: 'Mở chi tiết {{id}}',
        preview: 'Xem nhanh',
        tableCaption: 'Danh sách tờ trình cần xử lý',
      },
      detail: {
        description: 'Thông tin, lịch sử và bước xử lý tiếp theo.',
        version: 'Phiên bản',
        lockOwner: 'Người khóa',
        unlocked: 'Chưa khóa',
        dueDate: 'Hạn xử lý',
        currentStage: 'Giai đoạn hiện tại',
        nextStep: 'Bước tiếp theo',
        createdAt: 'Ngày tạo',
        submittedAt: 'Ngày nộp',
        actionTitle: 'Thao tác',
        nextActions: 'Thao tác khả dụng',
        actionHint: 'Chọn một bước tiếp theo để cập nhật trạng thái.',
        workflow: 'Tiến trình xử lý',
        overviewTab: 'Thông tin chung',
        contentTab: 'Nội dung tờ trình',
        attachmentsTab: 'Tài liệu đính kèm',
        historyTab: 'Lịch sử xử lý',
        summary: 'Tóm tắt tờ trình',
        totalValue: 'Tổng giá trị đề nghị',
        currency: 'Tiền tệ',
        note: 'Ghi chú',
        returnReason: 'Lý do trả lại',
        returnedAt: 'Thời gian trả lại',
        returnedBy: 'Người trả lại',
        returnInstruction: 'Vui lòng bổ sung giải trình trước khi gửi lại.',
        commentLabel: 'Nhận xét cho bước chuyển',
        commentPlaceholder: 'Nhập nhận xét của bạn...',
        commentRequired: 'Vui lòng nhập nhận xét trước khi trả lại tờ trình.',
        commentCounter: '{{count}}/1000',
        transitionComplete: 'Đã cập nhật trạng thái tờ trình.',
        cancelTitle: 'Hủy tờ trình?',
        cancelDescription: 'Tờ trình sẽ được đánh dấu là đã hủy và không thể tiếp tục xử lý.',
        cancelConfirm: 'Hủy tờ trình',
        editRevision: 'Tạo bản sửa mới',
        lineItems: 'Dòng chi tiết',
        amount: 'Thành tiền',
        total: 'Tổng cộng',
      },
      action: {
        SUBMITTED: 'Gửi duyệt',
        UNDER_REVIEW: 'Nhận xử lý',
        RETURNED: 'Trả lại',
        APPROVED: 'Phê duyệt',
        CANCELLED: 'Hủy tờ trình',
        DRAFT: 'Tạo bản sửa mới',
      },
      states: {
        DRAFT: 'Bản nháp',
        SUBMITTED: 'Đã nộp',
        UNDER_REVIEW: 'Đang xử lý',
        RETURNED: 'Đã trả lại',
        APPROVED: 'Đã phê duyệt',
        CANCELLED: 'Đã hủy',
      },
      stages: {
        draft: 'Đang lập',
        submitted: 'Chờ tiếp nhận',
        underReview: 'Đang thẩm định',
        returned: 'Chờ bổ sung',
        approved: 'Đã hoàn tất',
        cancelled: 'Đã dừng',
      },
      demo: {
        currency: 'VND',
        units: {
          unitA: 'Đơn vị A',
          unitB: 'Đơn vị B',
          unitC: 'Đơn vị C',
          unitP: 'Đơn vị P',
        },
        period: '01/2026',
        lockOwner: 'Người xử lý demo',
        creator: 'Người lập demo',
        avatar: 'ND',
        approver: 'Người duyệt demo',
        returnReason: 'Hồ sơ cần bổ sung phần giải trình cho khoản điều chỉnh chưa xác minh.',
        note: 'Dữ liệu minh họa được cung cấp từ lớp fixture có kiểu và được kiểm tra theo hợp đồng dùng chung.',
        stages: {
          draft: 'Đơn vị đang lập',
          submitted: 'Chờ đơn vị tiếp nhận',
          underReview: 'Chờ bộ phận thẩm định',
          returned: 'Đơn vị cần bổ sung',
          approved: 'Quy trình đã hoàn tất',
          cancelled: 'Tờ trình đã dừng',
        },
      },
      errors: {
        invalidTransition: 'Không thể thực hiện bước chuyển này.',
        unexpected: 'Đã xảy ra lỗi. Vui lòng thử lại.',
      },
      qa: {
        typeSpecTitle: 'Kiểm tra kiểu chữ tiếng Việt',
        typeSpecDescription: 'Mỗi cấp hiển thị phải giữ đúng dấu tiếng Việt và nhịp số dạng bảng.',
        diacriticSample: 'ẫ ộ ự ằ — Hồ sơ cần bổ sung',
        displayLabel: 'Hiển thị 30',
        displaySmallLabel: 'Hiển thị 24',
        titleLabel: 'Tiêu đề 22',
        bodyLargeLabel: 'Nội dung lớn 16',
        bodyLabel: 'Nội dung 15',
        labelLabel: 'Nhãn 13',
        captionLabel: 'Chú thích 12',
      },
    },
  },
} as const;

void i18n.use(initReactI18next).init({
  resources,
  lng: 'vi',
  fallbackLng: 'vi',
  interpolation: {
    escapeValue: false,
  },
});

export default i18n;

const vietnameseNumber = new Intl.NumberFormat('vi-VN');
const vietnameseDate = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
});

export function formatNumber(value: number): string {
  return vietnameseNumber.format(value);
}

export function formatDate(value: string | null): string {
  return value ? vietnameseDate.format(new Date(value)) : i18n.t('common.notAvailable');
}

export function formatMoney(value: number, currencyCode: string): string {
  const fractionDigits = currencyCode === 'USD' ? 2 : 0;
  return new Intl.NumberFormat('vi-VN', {
    style: 'currency',
    currency: currencyCode,
    currencyDisplay: 'code',
    minimumFractionDigits: fractionDigits,
    maximumFractionDigits: fractionDigits,
  }).format(value);
}
