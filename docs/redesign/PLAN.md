# OSCAR 2.0 — Redesign Plan & Parity Checklist

Goal: rebuild OSCAR Dashboard with a modern, easier UI and a maintainable codebase, **keeping every working feature and every data-safety behaviour**. Built on branch `redesign`; `main` (v1.0.22) stays shippable until 2.0 reaches parity.

## 1. Approach

- **Stack stays**: Electron + React + Vite (lowest risk; hardware, PDF printing and auto-update keep working). Data files on disk keep the same names and formats, so 2.0 opens existing jobs, sessions, calibration and settings unchanged.
- **Main process** (`main.js`, 4,000 lines) split into modules: `hardware/` (HID, packets, calibration, watchdog), `recording/` (safety log, autosave, recovery), `storage/` (atomic JSON, sessions, cert registry), `microsoft/` (MSAL, SharePoint lists, templates, mail), `ai/`, `companion/`, `export/` (PDF, CSV), `updater/`. Logic is ported, not rewritten, where it encodes hard-won fixes (see §5).
- **Renderer** rebuilt by feature: `app/` (shell, navigation, notifications), `live/`, `jobs/`, `certificates/`, `review/`, `templates/`, `companion/`, `settings/`, `tools/`, plus a shared `ui/` component kit and a single design-token stylesheet (no inline colours, real light + dark themes).
- **Tests**: unit tests for packet parsing, unit detection, CSV pivot, recovery merge, cert numbering and template schema before porting each module.

## 2. Navigation (new)

One app shell with a left sidebar. The PIN still gates Service features.

| Customer (no PIN) | Service (PIN) |
|---|---|
| Live | Jobs (dashboard) |
| Recordings (history) | Live |
| Unit converter | Review data |
| Companion | Certificates |
| Help | Templates · Leak logs · Companion |
|  | Settings (one place only) |

Service workflow reordered to match real use: **Job → Record → Review → Certificate → Send**. Steps are guidance, not locks (no fake gating on Procedure Summary).

Status banners are replaced by a **status bar** (dongle, signal, recording, save state) and a **notification tray** with colour-coded severities; critical warnings stay until dismissed.

## 3. Parity checklist

### Hardware & recording
- [ ] Dongle discovery (VID 0x1781 / PID 0x0BA4, 2 s scan), reconnect on error, resume logging/polling on replug
- [ ] Wake burst (10×200 ms, group + group 0), keep-awake pulses 1.5 s, PC sleep blocker
- [ ] Polling per tag 1 s; watchdog (3 s silence → wake/poll + synthetic reading; skip after app stall)
- [ ] Packet parse (0x0B, tag @4, float @8, LE per calibration), tonnes→lbs, zeroOffset, scaleFactor, 1e6 sanity, 10-sample smoothing with gap reset, tare, user scale factor
- [ ] Unit auto-detection per tag + notice; bundled vs user calibration merge rules
- [ ] Tare / clear tare (fail loudly with no reading), tag friendly names
- [ ] Sample rates (continuous → 10 min), 1–10 cells, auto-claim new tags, dual test A/B mode
- [ ] Overload alarm (WLL, beep, phone vibrate) — **one WLL setting**, mutable beep
- [ ] Test-phase markers (function / static hold, undo) from desktop and phone
- [ ] Safety log JSONL, 60 s autosave, crash recovery (resume/discard, archive 5 backups, tolerant read)
- [ ] Live graph: rolling preview, recorded view, markers, units, axis, auto/fixed scope, target/WLL lines, brush, per-cell colour/dash
- [ ] Fullscreen monitor; Welcome guide

### Jobs & SharePoint
- [ ] Microsoft device-code sign-in, encrypted token cache, sign out
- [ ] Lead List fetch + filters, offline cache, search, hide/restore jobs, company info
- [ ] Load Out List equipment, Inventory cert attachments for phones
- [ ] Job templates list/save/assign/delete (SharePoint list, v1 JSON format incl. legacy Title fallback)
- [ ] Local job data store (`dashboard-data.json`, atomic + hourly .bak), multiple data sets per job, CSV/Excel import

### Review
- [ ] Per data set: title, axis label, source time unit, per-cell/combined chart, stats (max, duration, peak time), raw table, CSV export, remove/clear

### Certificates
- [ ] Multiple certificates per job (add, rename, delete)
- [ ] Layouts: Crane Hook, Spreader Beam, Steel Weight, Gangway, Dynamic schema (columns, roles + fallbacks, groups, headerFields, groupBy, summary)
- [ ] Common fields, instruments, reference standards, Standard Finder (AI), cert number auto (`HW-YYYY-NNNN`, never reissued), PM, result, procedure, photos (≤10)
- [ ] AI generate / chat (per certificate history), PM template precedence & `deepFillBlanks`
- [ ] Auto-fill from recordings (peak, time, hold-marker duration, pick-point spread) and SharePoint customer info
- [ ] Preview: AI layout optimisation, section ordering, graphs + photos page, page breaks, customer signature
- [ ] PDF (A4, header/footer every page, Page X of Y) and Graph email (to contact, CC sales), cert registry

### Customer Center
- [ ] Session name, live cells, totals (lbs / short t / metric t), peaks, zero all
- [ ] Recording history (save/load/delete), CSV, PDF report, graph image, export to folder
- [ ] Unit converter (21 units), Help (contacts, bundled PDFs, FAQ)

### Companion phone app
- [ ] Express + WebSocket :3001, per-run token, QR pairing, auto-reconnect
- [ ] Live totals/cells/chart, overload vibrate, phase markers
- [ ] Photos with GPS, leak reports (persisted, emailed with offline outbox), equipment + cert links

### Platform
- [ ] Settings (Microsoft IDs, site, list, OpenAI key encrypted, T24 group, theme), defaults chain (.env → app-defaults.json)
- [ ] Auto-update from GitHub releases; bundled docs; NSIS installer

## 4. Known bugs to fix during the rebuild (not carried over)

1. Certificate drafts are saved but cannot be reopened.
2. Customer signature is lost when leaving preview.
3. "Auto #" cert number not persisted to the job.
4. Graphs/Photos section ordering has no effect; page-2 graphs ignore unit settings.
5. Customer Center companion URL lacks the token (phones never connect) and has no QR.
6. Customer PDF report "Total Load" figures are actually single-cell values; report prints the page behind it.
7. Phone phase markers silently dropped in Customer mode; phones never get peaks/friendly names there.
8. Clear Data / Delete session have no confirmation; one green toast for all message severities.
9. Field photos not reloaded after restart; GPS captured but never saved.
10. Theme toggle flips even when clicking the active option; Settings duplicated in two places.

## 5. Must-preserve safeguards

Atomic writes with Windows-lock retry and rolling `.bak`; corrupt-file quarantine; cert registry restored from backup before ever resetting; safety log/autosave archived, never deleted; per-tag (never shared) unit detection; bundled calibration overrides guesses but never hand edits; synthetic readings flagged; overload broadcast only on change; marker 409 when not recording; background emails never prompt sign-in; companion token checked before body parse.

## 6. Dropped (dead code today)

C.H. Robinson integration, `ping`, unused `docxtemplater`/`pizzip`/`openai` deps, `C:\oscar_debug.txt` debug write, unused built-in template loader. Geotab IPC is kept only if another tool uses it — **to confirm**.

## 7. Build order

1. Shell, design tokens, UI kit, settings, notifications
2. Main-process modules (ported with tests), same IPC contract
3. Live + recording + recovery (Customer and Service share one Live screen)
4. Jobs, import, review
5. Certificates (editor + preview + PDF/email), templates, AI
6. Companion server + phone app restyle
7. Side-by-side field test against v1.0.22 with real load cells, then release 2.0
