#!/usr/bin/env bash

# The demo keeps March as its fixed comparison period and derives the second
# period as the next monthly period after today. Starting after today keeps
# the calendar-backed deadline in the future; the calendar end is read from
# the seeded database by the caller and is deliberately not copied here.
demo_period_code_for_today() {
  local today="${DEMO_TODAY:-$(date -u +%F)}"
  local calendar_end="${DEMO_CALENDAR_END:-}"

  if [[ ! "$today" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
    printf 'ngày demo không hợp lệ: %s\n' "$today" >&2
    return 1
  fi
  if [[ ! "$calendar_end" =~ ^[0-9]{4}-[0-9]{2}-[0-9]{2}$ ]]; then
    printf 'không đọc được ngày kết thúc của working_calendar\n' >&2
    return 1
  fi

  local year="${today:0:4}"
  local month=$((10#${today:5:2} + 1))
  if (( month > 12 )); then
    year=$((year + 1))
    month=1
  fi
  local code
  printf -v code '%04d-%02d' "$year" "$month"
  if [[ "$code" < '2026-04' ]]; then
    code='2026-04'
  fi
  if [[ "$code" > "${calendar_end:0:7}" ]]; then
    printf 'kỳ demo kế tiếp (%s) nằm ngoài working_calendar (kết thúc %s). Hãy mở rộng working_calendar bằng các ngày thực tế của năm 2027 rồi chạy lại.\n' \
      "$code" "$calendar_end" >&2
    return 1
  fi
  printf '%s' "$code"
}
