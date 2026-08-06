import i18n from 'i18next';
import { initReactI18next } from 'react-i18next';

export const resources = {
  vi: {
    translation: {
      app: {
        title: 'TIDE',
        productName: 'Điều phối hồ sơ',
        logoMark: 'T',
        queue: 'Danh sách hồ sơ',
        detail: 'Chi tiết hồ sơ',
        returned: 'Hồ sơ bị trả lại',
        workspace: 'Không gian làm việc',
      },
      nav: {
        overview: 'Tổng quan',
        submissions: 'Hồ sơ',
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
        identifierValue: 'Mã hồ sơ · {{id}}',
        noResults: 'Không có kết quả phù hợp',
        noResultsDescription: 'Thử thay đổi bộ lọc hoặc từ khóa tìm kiếm.',
        notAvailable: '—',
      },
      queue: {
        description: 'Theo dõi các hồ sơ cần xử lý trong kỳ.',
        stateFilter: 'Lọc theo trạng thái',
        searchPlaceholder: 'Tìm đơn vị, kỳ hoặc mã hồ sơ',
        refreshComplete: 'Danh sách đã được làm mới.',
        selectedCount: '{{count}} hồ sơ đang hiển thị',
        unit: 'Đơn vị',
        unitFallback: 'Đơn vị · {{id}}',
        period: 'Kỳ',
        periodFallback: 'Kỳ · {{id}}',
        state: 'Trạng thái',
        version: 'Phiên bản',
        dueDate: 'Hạn xử lý',
        identifier: 'Mã hồ sơ',
        openDetail: 'Mở chi tiết {{id}}',
        preview: 'Xem nhanh',
        tableCaption: 'Danh sách hồ sơ cần xử lý',
        loadingTitle: 'Đang tải danh sách',
        loadingDescription: 'Đang đọc dữ liệu hồ sơ từ máy chủ.',
        errorTitle: 'Không tải được danh sách',
      },
      detail: {
        description: 'Thông tin, lịch sử và bước xử lý tiếp theo.',
        version: 'Phiên bản',
        lockOwner: 'Người khóa',
        serverOwner: 'Bộ phận xử lý',
        unlocked: 'Chưa khóa',
        dueDate: 'Hạn xử lý',
        currentStage: 'Giai đoạn hiện tại',
        nextStep: 'Bước tiếp theo',
        createdAt: 'Ngày tạo',
        submittedAt: 'Ngày nộp',
        actionTitle: 'Thao tác',
        nextActions: 'Thao tác khả dụng',
        actionHint: 'Chọn một bước tiếp theo để cập nhật trạng thái.',
        actionRailOpen: 'Mở bảng thao tác',
        actionRailClose: 'Thu gọn bảng thao tác',
        workflow: 'Tiến trình xử lý',
        overviewTab: 'Thông tin chung',
        contentTab: 'Nội dung hồ sơ',
        historyTab: 'Lịch sử xử lý',
        summary: 'Tóm tắt hồ sơ',
        currency: 'Tiền tệ',
        cashFlowTitle: 'Các chỉ tiêu dòng tiền',
        cashFlowDescription: 'Số liệu của kỳ đang chọn, gồm thành phần và nguồn hình thành.',
        indicator: 'Chỉ tiêu',
        component: 'Thành phần',
        amountVnd: 'Số liệu (VND)',
        componentInput: 'Số liệu nhập',
        componentAdjustment: 'Điều chỉnh',
        componentDerived: 'Hệ thống tính',
        adjustmentReason: 'Lý do điều chỉnh',
        adjustmentCellLabel: 'Ô {{cell}}',
        adjustmentReasonForCell: 'Lý do điều chỉnh cho ô {{cell}}',
        adjustmentReasonRequired: 'Cần lý do cho ô đã thay đổi: {{cells}}.',
        adjustmentReasonPrefix: 'Lý do điều chỉnh: ',
        serverCalculationNotice: 'Số liệu hiển thị để tham chiếu; máy chủ sẽ tính lại trước khi phê duyệt.',
        gridTitle: 'Biểu mẫu số liệu',
        gridDescription: 'Chỉnh sửa ô đang mở để ghi nhận số liệu cho hồ sơ này.',
        gridReadOnlyDescription: 'Hồ sơ hiện không cho phép chỉnh sửa; biểu mẫu chỉ được mở để xem số liệu.',
        gridEditable: 'Cho phép chỉnh sửa',
        gridReadOnly: 'Chỉ xem',
        reasonPanelOpen: 'Mở cột lý do',
        reasonPanelClose: 'Ẩn cột lý do',
        gridLoading: 'Đang tải biểu mẫu số liệu…',
        savedCells: 'Đã xếp {{count}} ô vào một lần lưu.',
        historyDescription: 'Các sự kiện chuyển trạng thái được ghi theo hồ sơ và không sửa trực tiếp tại màn hình này.',
        historyLoading: 'Đang tải lịch sử xử lý.',
        historyEmpty: 'Hồ sơ chưa có sự kiện chuyển trạng thái nào.',
        historyEvents: 'Danh sách sự kiện chuyển trạng thái',
        initialEvent: 'Khởi tạo hồ sơ',
        historyTransition: '{{from}} → {{to}}',
        historyActor: 'Người thực hiện: {{actor}}',
        historyAt: 'Thời gian: {{at}}',
        historyComment: 'Nhận xét: {{comment}}',
        indicatorLabels: {
          CASH_OPENING: 'Số dư tiền đầu kỳ',
          CASH_RECEIPTS: 'Tiền thu trong kỳ',
          CASH_PAYMENTS: 'Tiền chi trong kỳ',
          CASH_NET: 'Biến động tiền thuần',
        },
        returnReason: 'Lý do trả lại',
        returnedAt: 'Thời gian trả lại',
        returnedBy: 'Người trả lại',
        returnInstruction: 'Vui lòng bổ sung giải trình trước khi gửi lại.',
        commentLabel: 'Nhận xét cho bước chuyển',
        commentPlaceholder: 'Nhập nhận xét của bạn...',
        commentRequired: 'Vui lòng nhập nhận xét trước khi trả lại hồ sơ.',
        commentCounter: '{{count}}/1000',
        transitionComplete: 'Đã cập nhật trạng thái hồ sơ.',
        cancelTitle: 'Hủy hồ sơ?',
        cancelDescription: 'Hồ sơ sẽ được đánh dấu là đã hủy và không thể tiếp tục xử lý.',
        cancelConfirm: 'Hủy hồ sơ',
        editRevision: 'Tạo bản sửa mới',
        approvedRevisionUnavailable: 'Tạo phiên bản mới sau khi phê duyệt chưa được cung cấp; hồ sơ đã phê duyệt chỉ được xem.',
      },
      action: {
        SUBMITTED: 'Gửi duyệt',
        UNDER_REVIEW: 'Nhận xử lý',
        RETURNED: 'Trả lại',
        APPROVED: 'Phê duyệt',
        CANCELLED: 'Hủy hồ sơ',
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
        adjustmentReason: 'Chưa xác minh: hệ số kế thừa; ý nghĩa nguồn chưa rõ.',
        stages: {
          draft: 'Đơn vị đang lập',
          submitted: 'Chờ đơn vị tiếp nhận',
          underReview: 'Chờ bộ phận thẩm định',
          returned: 'Đơn vị cần bổ sung',
          approved: 'Quy trình đã hoàn tất',
          cancelled: 'Hồ sơ đã dừng',
        },
      },
      errors: {
        invalidTransition: 'Không thể thực hiện bước chuyển này.',
        unexpected: 'Đã xảy ra lỗi. Vui lòng thử lại.',
      },
      api: {
        error: {
          unavailable: 'Không kết nối được với máy chủ. Vui lòng thử lại.',
          internal: 'Máy chủ không thể hoàn tất yêu cầu.',
          requestContextInvalid: 'Phiên làm việc không hợp lệ.',
          validationFailed: 'Dữ liệu gửi lên không hợp lệ.',
        },
      },
      submission: {
        error: {
          notFound: 'Không tìm thấy hồ sơ.',
          unauthorised: 'Bạn không có quyền xử lý hồ sơ này.',
          illegalTransition: 'Bước chuyển trạng thái không hợp lệ.',
          conflict: 'Hồ sơ đã thay đổi. Hãy tải lại trước khi tiếp tục.',
          snapshotMissing: 'Hồ sơ chưa có phiên bản dữ liệu được chốt.',
          materialiseFailed: 'Không thể dựng lại số liệu hồ sơ từ máy chủ.',
          valueInvalid: 'Số liệu nhập không hợp lệ.',
          currencyUnresolved: 'Không xác định được tiền tệ gốc.',
          adjustmentReasonMissing: 'Khoản điều chỉnh chưa có lý do.',
          adjustmentReasonStale: 'Khoản điều chỉnh đã thay đổi nhưng chưa có lý do riêng của đơn vị.',
          draftCellInvalid: 'Không thể lưu ô số liệu này.',
          commentRequired: 'Bước trả lại hồ sơ bắt buộc phải có nhận xét.',
        },
      },
      binding: {
        error: {
          templateVersionNotFound: 'Không tìm thấy phiên bản biểu mẫu của hồ sơ này.',
          templateNotPublished: 'Biểu mẫu chưa được phát hành nên chưa dựng được số liệu.',
        },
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

const vietnameseDateTime = new Intl.DateTimeFormat('vi-VN', {
  day: '2-digit',
  month: '2-digit',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
});

export function formatDateTime(value: string): string {
  return vietnameseDateTime.format(new Date(value));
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
