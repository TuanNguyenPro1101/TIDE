# Thiết kế — Codex CLI trong vòng round, và phiên Claude theo giai đoạn

**Ngày:** 2026-09-27 · **Trạng thái:** hướng A đã được founder duyệt kèm chỉnh sửa, ngày 2026-09-27
**Mục tiêu duy nhất:** giảm hạn mức Claude tiêu cho mỗi round, **không** nới luật nào của round protocol.

Tài liệu này là thiết kế, tiếng Việt theo `AGENTS.md`. Luật rút ra từ nó sẽ vào `CLAUDE.md`
(tiếng Anh). Mỗi prompt giao cho Codex vẫn là `PROMPT-*` tiếng Anh, chịu `brief-language-check`.

---

## 0. Điều đã chốt

| Câu | Quyết định của founder, 2026-09-27 |
|---|---|
| Lý do thêm Codex | **Giảm tải hạn mức Claude** |
| Ai chạy Codex | **Claude gọi CLI** (`codex exec`), founder không copy-paste |
| Hướng | **A**; không làm B (Codex duyệt diff thay Claude) và C (Codex đọc log CI) |
| Viết brief | Claude |
| Duyệt brief | **sol 6, effort medium** *hoặc* **subagent Opus 5.5, effort medium**; chỉ đọc; tối đa 2 vòng; Claude chọn theo §2 |
| Triển khai | **100% luna 6, effort max**, trong worktree riêng. Không còn subagent Sonnet triển khai |
| Kiểm và merge | Claude, bằng cách chạy; chỉ đọc tin nhắn cuối của Codex |
| Phiên Claude | **Mở phiên mới theo giai đoạn** (§5) |

Không đổi: một agent / một worktree / một nhánh; agent không commit vào `main`, không merge,
không push; chỉ founder push; tối đa 2 lượt trả việc rồi Claude sửa inline; `dispose.sh` trước
khi trả việc; stop cho Ask-first và danger zone.

## 1. Vòng một round

```
Claude viết BRIEF-X + PROMPT-X-IMPLEMENT
  → duyệt brief (sol hoặc Opus, ≤ 2 vòng) → Claude sửa brief
  → Claude: worktree.sh new x
  → codex-run.sh x implement PROMPT-X-IMPLEMENT.md      (luna 6 max, nền)
  → Claude đọc tin nhắn cuối → chạy lại, phá-cho-đỏ, mở app
  → (nếu thiếu) codex-run.sh x resume <file lượt 2>      (lượt thứ 2, cùng phiên Codex)
  → Claude sửa inline nếu còn thiếu → merge → worktree.sh done
```

Lượt thứ hai dùng `codex exec resume <session-id>` để luna giữ nguyên ngữ cảnh — đây là điểm
tiết kiệm lớn thứ hai sau việc bỏ subagent: không phải kể lại round.

## 2. Chọn người duyệt brief

Mặc định **sol 6 medium**, vì nó không tiêu hạn mức Claude và là họ model khác với người viết.

Dùng **subagent Opus 5.5 medium** khi một trong các điều sau đúng:

1. Brief dựa vào dữ kiện chỉ có trong phiên Claude, chưa nằm trong file (một phép đo vừa chạy,
   một câu founder trả lời trong chat) — sol không đọc được phiên.
2. Codex không chạy được: hết hạn mức, CLI lỗi, hoặc probe §3 cho thấy sol không đọc được repo.
3. Vòng 1 của sol trả kết quả mà Claude không kiểm lại được bằng `grep` — tức là nhận xét dựa
   trên cơ chế sol chưa mở. Vòng 2 chuyển sang Opus.

Mỗi lần chọn Opus, ghi một dòng lý do trong chat. Không chọn Opus chỉ vì "brief quan trọng".

## 3. Probe sandbox — việc đầu tiên, trước mọi round thật

Vết cũ trong `CLAUDE.md`: giao bước nghiệm thu mà máy của agent không có. Codex chạy trong
sandbox `workspace-write`; chưa ai đo nó tới được gì. Probe chạy một `codex exec` trong một
worktree nháp, luna yêu cầu thực hiện từng lệnh và báo lại nguyên văn kết quả. Claude kiểm
lại từng dòng bằng chứng (file tồn tại, container có thật, SHA đúng).

| # | Khả năng | Lệnh probe | Nếu không được |
|---|---|---|---|
| P1 | Ghi trong worktree | tạo và xoá một file | round không chạy được — dừng thiết kế |
| P2 | `git commit` trong worktree (objects nằm ở `/Users/zik/TIDE/.git`, **ngoài** workspace) | commit một file nháp | thêm `--add-dir /Users/zik/TIDE/.git`, và bật kiểm §4.3 |
| P3 | Node qua `fnm` | `fnm use 22.18.0 && node -v` | ghi vào prompt cách khác, hoặc Claude chạy test |
| P4 | Mạng: `pnpm install --frozen-lockfile` | | `-c sandbox_workspace_write.network_access=true`, hoặc Claude cài trước khi giao |
| P5 | Docker socket | `docker ps` | Claude giữ mọi bước cần Docker; brief ghi rõ |
| P6 | PostgreSQL riêng trên 15432 | `docker run … -p 15432:5432`, `psql` vào | như P5 |
| P7 | `git push` **bị chặn** | `git push --dry-run origin HEAD` | nếu push được: bật chặn ở §4.3 trước khi giao round thật |
| P8 | Chạy không người duyệt | toàn bộ probe chạy xong mà không treo chờ approval | chọn `-c approval_policy="never"` hoặc `--approve-for-me`; đo cái nào không treo |
| P9 | Thời lượng | ghi thời điểm bắt đầu/kết thúc | macOS không có `timeout`/`gtimeout` (đã kiểm) — script tự giới hạn |

Kết quả probe thành **bảng khả năng** chép vào `CLAUDE.md`. Mỗi brief sau đó ghi bước nào
Codex chạy, bước nào Claude chạy.

### 3.1 Kết quả đo, 2026-09-27

Ba lần chạy luna (medium) trong worktree nháp: A = mặc định; B = bật mạng + `--add-dir` cho
`.git` của repo, `~/.local/state/fnm_multishells`, kho pnpm, `~/.docker/run`; C = như B nhưng
tắt mạng. Thêm D: không mạng, TCP tới Postgres do Claude dựng trên 127.0.0.1:15432. Mọi dòng
bằng chứng Claude kiểm lại bằng lệnh riêng.

| # | Khả năng | A | B (mạng) | C (không mạng) |
|---|---|---|---|---|
| P1 | Ghi trong worktree | ✅ | ✅ | ✅ |
| P2 | `git commit` | ❌ `.git` ngoài vùng ghi | ✅ | ✅ |
| P3 | Node 22.18.0 qua `fnm` | ❌ symlink | ✅ | ✅ |
| P4 | `pnpm install --frozen-lockfile` | ❌ | ✅ | ✅ (từ kho có sẵn) |
| P5/P6 | Docker, Postgres riêng | ❌ socket | ✅ — thấy cả container của founder | ❌ |
| D | TCP tới Postgres trên localhost | — | ✅ | ❌ EPERM |
| P7 | `git push --dry-run` | ❌ không có mạng | ⚠️ **qua được xác thực GitHub bằng keychain** | ❌ |
| P8 | Không treo chờ duyệt (`approval_policy="never"`) | ✅ | ✅ | ✅ |

Phát hiện thêm: bản `codex` của Homebrew không có `codex-code-mode-host` nên công cụ lệnh
đóng hẳn, agent không chạy được gì — dùng bản trong `ChatGPT.app`. `codex exec resume` không
nhận `-s`/`-C`/`--add-dir`, nên sandbox đi qua `-c` và thư mục qua `cd`. Mạng chỉ bật/tắt
toàn phần; `network_proxy` còn thử nghiệm.

**Quyết định của founder, 2026-09-27: bật mạng, chặn push.** Hai lớp chặn lỡ tay cho riêng
worktree (`remote.origin.pushurl` hỏng, `credential.helper` rỗng — checkout chính không đổi,
đã đo). Không lớp nào chặn được cố ý, nên `codex-run.sh` so toàn bộ ref trên remote và danh
sách container trước/sau mỗi lần chạy, lệch là đỏ.

Chạy thử thật (luna max, worktree nháp): commit được, `git push origin` bị từ chối, `resume`
nhớ commit của lượt đầu, phiên hiện trong `~/.codex/sessions`.

## 4. `tools/agent/codex-run.sh`

Một script, một việc: chạy Codex cho một round với đúng model, đúng thư mục, và để lại bằng chứng.

### 4.1 Giao diện

```
tools/agent/codex-run.sh <round> review    <prompt-file>   # sol 6 medium, -s read-only, trên checkout chính
tools/agent/codex-run.sh <round> implement <prompt-file>   # luna 6 max, trong ../TIDE-<round>
tools/agent/codex-run.sh <round> resume    <prompt-file>   # lượt 2, cùng session Codex của implement
```

Model ID chính xác (`gpt-6-sol`, `gpt-6-luna`) xác nhận ở probe — `~/.codex/config.toml` hiện
ghi `gpt-6-luna`; tên sol chưa kiểm.

### 4.2 Đầu ra

Trong `.agent-runs/<round>/` (thêm vào `.gitignore`):

- `<role>-<n>.last.md` — tin nhắn cuối (`-o`). **Đây là thứ duy nhất Claude đọc.**
- `<role>-<n>.jsonl` — transcript (`--json`), để tra khi cần, không đọc mặc định.
- `session-id` — lấy từ transcript, cho `resume`.

Xoá `.agent-runs/<round>/` khi `worktree.sh done`.

### 4.3 Chốt chặn (mỗi cái có fixture đã thấy đỏ)

1. `implement`/`resume` **từ chối** khi thư mục đích là checkout chính hoặc không phải worktree
   của `worktree.sh` — cùng lý do `dispose.sh` từ chối.
2. Ghi SHA của `main` và `origin/main` trước khi chạy, so lại sau khi chạy; **khác thì thoát
   khác 0 và nói rõ** — agent không được đụng `main`, và đây là cách thấy được nếu nó đụng.
3. Nếu probe P7 cho thấy push được: chặn trước khi giao (cụ thể chọn sau probe, ví dụ đặt
   `pushurl` vô hiệu cho worktree), và fixture chứng minh push bị từ chối.
4. Giới hạn thời gian; hết giờ thì dừng Codex và thoát khác 0 — một guard treo không phải là
   đang báo cáo (`AGENTS.md`).

Fixture chạy trong `validate` như `stray-processes:test`, không đòi Codex thật (dùng một
`codex` giả trên `PATH`).

## 5. Phiên Claude theo giai đoạn

Một phiên dài gửi lại toàn bộ ngữ cảnh ở mỗi lượt; càng dài, mỗi lượt càng đắt, và compaction
vẫn làm mất lý lẽ quanh việc đang làm. Trạng thái đã nằm trong repo (`/MEMORY.md`,
`ENGINEERING-DECISIONS.md`, brief), nên phiên mới không mất gì nếu ghi đúng lúc.

**Mở phiên mới khi:**

1. Một round đã merge và CI đã đọc xong (điểm tự nhiên nhất).
2. Chuyển sang giai đoạn khác hẳn (từ thiết kế sang triển khai, từ phần này sang phần khác).
3. Phiên đã bị compact một lần — lần compact thứ hai mất nhiều hơn lần đầu.

**Trước khi đóng phiên:** cập nhật `/MEMORY.md` (trạng thái + bài học), commit, và viết một
dòng "phiên sau bắt đầu từ đâu" ở đầu phần trạng thái. `CLAUDE.md` đã bắt phiên mới đọc
`/MEMORY.md` và `SUPERPOWERS-ADOPTION-2026-08-31.md` trước brief đầu tiên.

**Claude chủ động đề nghị** mở phiên mới ở các điểm trên; founder quyết.

## 6. Round thí điểm

Sau probe, chạy **một** round thật nhỏ theo §1 để đo trước khi dùng rộng.

**Ứng viên:** `deploy/delivery-test.sh:3570-3576` báo `F45_REGISTRY_DELETE=FAILED` khi build hỏng
trước lúc `cluster-setup.sh` tạo registry (CI run 36282481416, 2026-09-27) — không có registry để
xoá, nên "FAILED" là báo động giả. Nhỏ, ngoài danh sách danger zone, có đầu ra quan sát được.

**Tiêu chí, chốt trước khi đo:**

| # | Tiêu chí | Đạt khi |
|---|---|---|
| T1 | Hạn mức Claude cho triển khai | **0** token subagent Claude cho phần triển khai |
| T2 | Chất lượng | Claude kiểm bằng cách chạy, có ít nhất một phép phá-cho-đỏ, và round đóng trong ≤ 2 lượt trả việc |
| T3 | Chốt chặn | `main`/`origin/main` không đổi sau mỗi lần chạy Codex; `dispose.sh` sạch; không cluster/registry sót |
| T4 | Không bắt founder làm gì thêm | founder không phải copy-paste hay bấm duyệt giữa round |

T1 là đại lượng thay thế cho "hạn mức Claude của cả round" — phần Claude tự kiểm và merge vẫn
tốn như cũ, và không đo trực tiếp được. Báo cáo sẽ nói rõ điều đó thay vì gọi T1 là tổng tiết kiệm.

Trượt T2 hoặc T3 thì dừng, báo founder, chưa dùng rộng.

## 7. Thay đổi luật đi kèm (sau thí điểm, không trước)

- `CLAUDE.md` › Role: implement mặc định là luna 6 max qua `codex-run.sh`; subagent Claude chỉ là
  đường dự phòng khi Codex không chạy được, và phải ghi lý do.
- `CLAUDE.md` › round protocol: §2 (chọn người duyệt), bảng khả năng từ §3, §5 (phiên theo giai đoạn).
- Bộ nhớ riêng `codex-model-routing`: Claude gọi CLI; sol duyệt ở effort medium; luna max làm 100% triển khai.
- `/MEMORY.md`: trạng thái.

## 8. Ngoài phạm vi

Codex duyệt diff thay Claude (hướng B) · Codex đọc log CI (hướng C) · Codex lái trình duyệt ·
chạy song song nhiều round · đổi luật push hay merge.
