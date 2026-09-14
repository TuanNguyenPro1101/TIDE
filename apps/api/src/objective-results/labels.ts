export const OBJECTIVE_RESULT_SHEET = 'OBJECTIVES';

/** API-generated workbooks have no browser i18n runtime; keep their labels together. */
export const OBJECTIVE_RESULT_LABELS = {
  objectiveCode: 'Mã mục tiêu',
  ownerDepartment: 'Đơn vị đầu mối',
  level1: 'Cấp 1',
  level2: 'Cấp 2',
  level3: 'Cấp 3',
  tctObjectiveLink: 'Liên kết TCT',
  measure: 'Chỉ số',
  detail: 'Chi tiết',
  targetText: 'Chỉ tiêu',
  result: 'Kết quả',
  status: 'Tình trạng',
  milestone: 'Mốc hoàn thành',
  explanation: 'Giải trình',
  evidence: 'Minh chứng',
} as const;

export function objectiveResultMonthLabel(code: string): string {
  return code;
}
