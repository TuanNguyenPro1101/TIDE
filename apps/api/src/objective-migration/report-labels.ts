/**
 * Vietnamese labels for `reconciliation.md`. The reviewing department reads this report, so it
 * is written in Vietnamese (BRIEF-M7a.md, Deliverables) — it is output, not
 * a handoff document, so `brief-language-check` does not apply, and its
 * strings are not UI, so D29 does not apply either. Kept as constants in
 * one module per the brief.
 */

export const REPORT_TITLE = 'Báo cáo đối chiếu di trú mục tiêu Q1/Q2';

export const QUARTER_HEADING_PREFIX = 'Quý';

export const TOTALS_LABEL = 'Tổng số dòng vào = dòng giữ lại + dòng bỏ';

export const SHARE_TABLE_HEADING = 'Tỷ lệ mã đa khối theo đầu mối';
export const SHARE_TABLE_COLUMNS = ['Đầu mối', 'Mã đa khối / Tổng mã', 'Tỷ lệ', 'Phân loại'];
export const SHARE_TABLE_EMPTY = 'Không có đầu mối nào có mã đa khối trong quý này.';

export const DROPPED_HEADING = 'Các dòng bị bỏ (nộp lại)';
export const DROPPED_COLUMNS = ['Mã', 'Dòng gốc', 'Ngày', 'Tình trạng', 'Dòng của khối thay thế'];
export const DROPPED_EMPTY = 'Không có dòng nào bị bỏ trong quý này.';

export const MEASURE_MULTIPLES_HEADING = 'Các mã có nhiều hơn một chuỗi số liệu (measure)';
export const MEASURE_MULTIPLES_COLUMNS = ['Mã', 'Số chuỗi (N)', 'Dòng gốc theo từng chuỗi'];
export const MEASURE_MULTIPLES_EMPTY = 'Không có mã nào có nhiều hơn một chuỗi số liệu trong quý này.';

export const ANOMALIES_HEADING = 'Bất thường về ngày';
export const ANOMALIES_COLUMNS = ['Mã', 'Dòng gốc', 'Giá trị đọc được'];
export const ANOMALIES_EMPTY = 'Không có bất thường về ngày trong quý này.';

export const UNMAPPED_STATUS_HEADING = 'Giá trị tình trạng chưa ánh xạ';
export const UNMAPPED_STATUS_COLUMNS = ['Giá trị gốc', 'Số lần xuất hiện'];
export const UNMAPPED_STATUS_EMPTY = 'Không có giá trị tình trạng nào chưa ánh xạ trong quý này.';
export const UNMAPPED_STATUS_BLANK_VALUE = '(trống)';

export const REGISTER_MISSING_HEADING = 'Mã không có trong sổ đăng ký';
export const REGISTER_MISSING_COLUMNS = ['Mã', 'Dòng gốc'];
export const REGISTER_MISSING_EMPTY = 'Mọi mã trong quý này đều có trong sổ đăng ký.';

export const MALFORMED_CODE_HEADING = 'Mã không đúng định dạng ba phần';
export const MALFORMED_CODE_COLUMNS = ['Mã', 'Dòng gốc'];
export const MALFORMED_CODE_EMPTY = 'Mọi mã trong quý này đều đúng định dạng ba phần.';

export const RULINGS_HEADING = 'Hai quy tắc do người điều phối quyết định (rule 9, rule 10)';

export const RULING_9 =
  'Quy tắc 9 — ngày lặp lại trong một khối là một chuỗi số liệu (measure) thứ hai, không phải ' +
  'một lần nộp lại. Áp dụng cho mọi khối được giữ lại: khối duy nhất của một mã "một lần" ' +
  '(SINGLE), khối còn sót lại của một mã "nộp lại" (RESUBMISSION), và từng khối của một mã ' +
  '"nhiều chỉ số" (MULTI_MEASURE) — không chỉ mã MULTI_MEASURE. Chỉ số chuỗi (measure) của một ' +
  'dòng là số thứ tự xuất hiện của ngày đó trong khối (lần đầu gặp một ngày -> 1, lần thứ hai ' +
  'gặp lại đúng ngày đó -> 2). Số chuỗi của khối là số thứ tự lớn nhất đó. Với mã MULTI_MEASURE, ' +
  'các khối được nối theo đúng thứ tự trong sheet, nên chuỗi số 1 của khối thứ hai tiếp nối ngay ' +
  'sau số chuỗi của khối thứ nhất. Cái giá nếu sai: ban rà soát đổi tên hoặc gộp chuỗi lại ở round M7b; ' +
  'không có số liệu nào bị mất, vì mọi dòng vẫn được giữ dưới một chuỗi nào đó.';

export const RULING_10 =
  'Quy tắc 10 — các khối ngắn không được điền khống. Có những khối chỉ có một hoặc hai dòng ' +
  '(ví dụ một mã chỉ báo cáo cho tháng Một). Tháng nào không có dòng thì để trống, không tự tạo ' +
  'dòng mới cho tháng đó.';
