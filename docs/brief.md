# Nightwatch — Project Brief (handoff ke Claude Code)

> Taruh file ini di root repo kosong, lalu di Claude Code bilang:
> **"Baca NIGHTWATCH_BRIEF.md, tanyakan dulu hal di bagian 'Pertanyaan sebelum mulai', lalu kerjakan Fase 0."**
> Kerjakan per fase. Jangan lompat fase sebelum acceptance criteria fase sebelumnya terpenuhi.

---

## 1. Ringkasan

**Nightwatch** adalah pipeline *incident-to-fix* otomatis, sekaligus proyek portofolio.

Alur:
1. Error terjadi di production dan ditangkap Sentry.
2. Webhook Sentry masuk ke service Nightwatch, lalu di-triage: dedupe, cek apakah bug kode atau masalah infra/pihak ketiga.
3. Kalau bug kode, GitHub Actions dipicu. Di sana agent coding headless (Claude Code) mereproduksi bug dengan test, memperbaikinya, lalu membuka PR.
4. Policy check di CI menentukan apakah PR boleh automerge.
5. Kalau lolos, PR automerge ke branch `staging` dan di-deploy ke staging.
6. Verifikasi staging: smoke test, lalu cek apakah fingerprint error yang sama masih muncul.
7. Bot Telegram mengirim ringkasan dengan tombol **Go**. Deploy ke prod hanya terjadi setelah tombol ini diklik manusia.
8. Setelah deploy prod, error rate dipantau. Kalau error yang sama muncul lagi, rollback otomatis.

Satu kalimat untuk README:
*"Production errors become a PR with a fix and a regression test, pass policy checks, land on staging, and wait for one click to ship to prod. Evaluated on 30 injected bugs with a measured success rate."*

Pembeda utama sebagai portofolio: **hasilnya terukur** lewat eval harness dengan bug buatan, bukan sekadar demo "bisa jalan".

---

## 2. Konteks & batasan

- **VPS:** 2 vCPU, 2 GB RAM. **Sudah ada 1 web kecil yang jalan di sana, dan tidak boleh terganggu.**
  - Semua container wajib punya batas memori (`mem_limit`). Target: app-prod ±256 MB, app-staging ±256 MB, nightwatch ±192 MB.
  - Jangan bind ke port yang sudah dipakai web lama. Cek dulu port dan reverse proxy yang ada sebelum mengubah apa pun.
- **Agent TIDAK jalan di VPS.** Agent jalan di GitHub Actions runner. VPS hanya untuk deploy app dan service Nightwatch.
- **Sentry:** pakai Sentry cloud (tier gratis). Jangan self-host.
- **Database:** SQLite (satu file per environment) untuk hemat RAM.
- **Bahasa kode, komentar, commit, dan README:** English (untuk portofolio).

---

## 3. Arsitektur

```
                       ┌──────────────────────── VPS (Docker Compose) ───────────────────────┐
 User ──► Caddy ──────►│ app-prod      (shop.<domain>)                                       │
                       │ app-staging   (staging.shop.<domain>)                               │
                       │ nightwatch    (hooks.<domain>)  ← webhook Sentry + bot Telegram     │
                       │ [web lama tetap jalan, tidak disentuh]                              │
                       └─────────────────────────────────────────────────────────────────────┘
        │ error                         ▲ deploy via SSH (user terbatas)       │ repository_dispatch
        ▼                               │                                      ▼
     Sentry ──── webhook ──► nightwatch ─────────────────────────────► GitHub Actions
                                                                        ├─ agent-fix.yml   (Claude Code headless → PR)
                                                                        ├─ ci.yml          (lint + test)
                                                                        ├─ policy.yml      (aturan automerge)
                                                                        ├─ deploy-staging.yml
                                                                        └─ deploy-prod.yml (hanya via tombol Go)
```

Komponen:

| Komponen | Isi | Jalan di |
|---|---|---|
| `apps/shop` | App korban: mini toko online | VPS (prod + staging) |
| `services/nightwatch` | Webhook Sentry, triage, dedupe, rate limit, bot Telegram, verifikasi pasca-deploy | VPS |
| `.github/workflows/*` | Agent, CI, policy, deploy | GitHub Actions |
| `eval/` | Bug injector + eval runner + laporan | Lokal / Actions |
| `infra/` | docker-compose, Caddyfile, script deploy & rollback | VPS |

---

## 4. Stack (default, boleh diubah kalau user minta)

- **App korban:** Node.js + TypeScript + Express, server-rendered sederhana (EJS atau HTML biasa). Tidak perlu frontend framework.
- **Test:** Vitest + Supertest. Seluruh test suite harus selesai < 30 detik, karena agent akan sering menjalankannya.
- **DB:** SQLite via `better-sqlite3`.
- **Nightwatch service:** Node.js + TypeScript (Fastify atau Express). Bot Telegram pakai `grammy` atau Bot API langsung.
- **Monorepo:** pnpm workspaces.
- **Container:** Docker multi-stage build, image di GHCR, tag = commit SHA.
- **Reverse proxy:** Caddy (HTTPS otomatis). **Kalau web lama sudah pakai nginx/Caddy, integrasikan ke proxy yang ada, jangan pasang proxy kedua di port 80/443.**

---

## 5. Struktur repo yang diharapkan

```
nightwatch/
├─ apps/shop/
│  ├─ src/ (routes/, services/, lib/money.ts, lib/date.ts, lib/discount.ts, clients/shipping.ts)
│  ├─ test/
│  ├─ Dockerfile
│  └─ CLAUDE.md            ← aturan untuk agent saat nge-fix (lihat §8)
├─ services/nightwatch/
│  ├─ src/ (webhook.ts, triage.ts, dedupe.ts, dispatch.ts, telegram.ts, verify.ts, store.ts)
│  ├─ test/
│  └─ Dockerfile
├─ eval/
│  ├─ bugs/                ← satu folder per bug: patch + metadata.json + trigger script
│  ├─ run-eval.ts
│  └─ results/             ← laporan markdown/JSON hasil eval
├─ policy/
│  └─ policy.yaml          ← aturan automerge
├─ infra/
│  ├─ docker-compose.yml
│  ├─ Caddyfile
│  ├─ deploy.sh            ← dipanggil via SSH: deploy <env> <sha>
│  └─ rollback.sh
├─ .github/workflows/
├─ docs/ (architecture.md, safety.md, eval-results.md)
└─ README.md
```

---

## 6. Fase pengerjaan

### Fase 0 — Inspeksi VPS & setup repo
- Buat **checklist perintah** untuk user jalankan di VPS (jangan asumsi): port yang terpakai, reverse proxy yang ada, versi Docker, RAM yang tersedia.
- Inisialisasi monorepo, lint, format, dan `ci.yml` dasar (install, lint, test).

**Acceptance:** repo bisa `pnpm i && pnpm test` dan CI hijau. Ada catatan kondisi VPS di `docs/vps-notes.md`.

### Fase 1 — App korban (mini toko)
Fitur:
- Daftar produk, detail produk, keranjang (session/cookie), checkout.
- Kode diskon: persentase dan nominal, dengan minimum belanja.
- Format harga Rupiah (`Rp 1.250.000`) dan tanggal dengan zona waktu Asia/Jakarta.
- Panggilan ke "API ongkir" palsu yang bisa diatur untuk timeout atau mengembalikan 500 (lewat env/flag). Gunanya untuk menguji triage: error seperti ini **bukan bug kode**.
- Endpoint `/healthz`.
- Sentry SDK terpasang dengan `release` = commit SHA dan `environment` = prod/staging.

**Acceptance:** coverage test yang wajar untuk logika bisnis (`money`, `discount`, `date`, `cart`). Error yang sengaja dilempar muncul di Sentry dengan release dan environment yang benar.

### Fase 2 — Infra & deploy
- `docker-compose.yml` dengan `app-prod`, `app-staging`, `nightwatch`. Wajib ada `mem_limit` dan `restart: unless-stopped`, plus volume untuk file SQLite.
- `deploy.sh <env> <sha>`: pull image, ganti container, cek `/healthz`. Kalau gagal, kembali ke SHA sebelumnya. Simpan SHA yang sedang aktif per environment.
- `rollback.sh <env>`: kembali ke SHA terakhir yang sehat.
- `deploy-staging.yml`: jalan otomatis saat ada push ke `staging`.
- `deploy-prod.yml`: **hanya** dipicu `workflow_dispatch` / `repository_dispatch` dari tombol Go, dan pakai GitHub Environment `production`.
- SSH deploy memakai **user khusus `deployer`** dengan `authorized_keys` yang dibatasi `command=` ke script deploy. Bukan root.

**Acceptance:** push ke `staging` membuat staging ter-update. Deploy prod manual berhasil. Rollback berhasil. Web lama tetap jalan normal.

### Fase 3 — Nightwatch service (webhook + triage)
- Endpoint `POST /webhooks/sentry` yang **memverifikasi signature** Sentry (HMAC dengan client secret dari Internal Integration).
- **Dedupe** berdasarkan issue ID/fingerprint, supaya satu issue hanya memicu satu job.
- **Triage** dengan aturan sederhana dan eksplisit (bukan LLM di versi MVP):
  - Error dari `clients/shipping.ts` / timeout / `ECONNRESET` / 5xx upstream dianggap `infra`: cukup notifikasi Telegram, agent tidak dipanggil.
  - Error yang stack frame teratasnya ada di kode app (`in_app: true`) dianggap `code-bug`: dispatch.
  - Selain itu dianggap `unknown`: notifikasi saja.
- **Rate limit:** maksimal 3 dispatch per jam, dan maksimal 1 job aktif per issue.
- **Kill switch:** env `NIGHTWATCH_ENABLED=false` atau perintah `/pause` di Telegram.
- Dispatch ke GitHub lewat `repository_dispatch` (event `sentry-issue`), dengan payload: issue ID, judul, culprit, stacktrace (frame in-app saja, dipotong), release, link Sentry.
- State disimpan di SQLite: issue, status, PR, timestamp.

**Acceptance:** unit test untuk signature, dedupe, triage, dan rate limit. Error buatan di staging/prod memicu dispatch yang benar, dan error ongkir tidak memicu dispatch.

### Fase 4 — Agent fix workflow
`agent-fix.yml` dipicu `repository_dispatch: sentry-issue`:
1. Checkout, lalu buat branch `nightwatch/<issue-id>`.
2. Jalankan Claude Code secara headless (`claude -p` atau `anthropics/claude-code-action`) dengan prompt berisi payload Sentry dan instruksi dari `apps/shop/CLAUDE.md`.
3. Agent wajib: (a) menulis test yang gagal untuk mereproduksi bug, (b) memperbaiki kodenya, (c) memastikan seluruh test lulus, (d) menulis `NIGHTWATCH_REPORT.json` berisi `root_cause`, `fix_summary`, `files_changed`, `confidence` (0–1), dan `test_added`.
4. Buka PR ke `staging`, dengan body dari report + link Sentry, label `nightwatch`.
5. Batasi tools agent: tidak ada akses network selain yang dibutuhkan untuk install, dan **job ini tidak punya secret deploy**. Hanya `ANTHROPIC_API_KEY` dan token untuk push branch dan buka PR.
6. Timeout job dan batas jumlah turn agent, supaya biaya terkendali.

**Acceptance:** untuk 3 bug contoh, PR terbuat dengan test baru dan fix yang masuk akal.

### Fase 5 — Policy & automerge
`policy/policy.yaml` dicek oleh `policy.yml` (script TS kecil) pada PR berlabel `nightwatch`:
- Diff ≤ 60 baris (tidak termasuk file test).
- Tidak boleh menyentuh: `.github/**`, `infra/**`, `policy/**`, `**/migrations/**`, `**/auth/**`, `package.json` (dependency), `pnpm-lock.yaml`, `.env*`.
- Wajib ada minimal 1 test baru atau berubah.
- Tidak boleh menghapus test, menambah `.skip`/`.only`, atau melemahkan assertion yang sudah ada (cek sederhana: jumlah `expect(` di file test lama tidak boleh berkurang).
- `confidence` di report ≥ 0.6.

Kalau semua lolos, aktifkan auto-merge ke `staging` (branch protection: wajib `ci` + `policy` hijau). Kalau gagal, beri label `needs-human`, tambahkan komentar alasan, dan jangan merge.

**Acceptance:** PR yang melanggar aturan diblokir dengan komentar yang jelas. PR yang bersih otomatis ter-merge dan ter-deploy ke staging.

### Fase 6 — Verifikasi, tombol Go, rollback
- Setelah deploy staging: jalankan smoke test (hit halaman utama, checkout, dan reproduksi skenario bug), lalu cek lewat Sentry API apakah issue tersebut punya event baru di release staging terbaru dalam N menit.
- Kirim pesan Telegram: judul error, root cause, ringkasan fix, link PR dan diff, hasil verifikasi staging, dengan tombol **Go**, **Lihat diff**, **Abaikan**.
- **Go** hanya diterima dari Telegram user ID yang ada di allowlist. Setelah diklik, picu `deploy-prod.yml`. Semua aksi dicatat (audit log di SQLite: siapa, kapan, SHA).
- Setelah deploy prod: pantau selama 10–15 menit. Kalau issue yang sama muncul lagi di release baru, atau error rate melonjak, jalankan `rollback.sh prod` dan kirim notifikasi.

**Acceptance:** demo end-to-end lengkap berhasil: bug disuntikkan, error masuk, PR dibuat, staging ter-update, klik Go, prod sehat. Skenario rollback juga terbukti jalan.

### Fase 7 — Eval harness
- `eval/bugs/`: 30 bug buatan, masing-masing berisi `bug.patch`, `metadata.json` (kategori, tingkat kesulitan, ekspektasi: `fixable` / `should-block` / `infra`), dan `trigger.ts` (request yang memicu error).
- Kategori: null/undefined, off-by-one, pembulatan uang, persentase diskon, timezone/tanggal, validasi input, async/await yang terlupa, race condition sederhana, error ongkir (infra), dan bug yang fix-nya *harus* menyentuh area terlarang (seharusnya diblokir policy).
- `run-eval.ts`: untuk tiap bug, buat branch dari main, apply patch, jalankan agent dengan payload Sentry sintetis (tanpa perlu Sentry asli), lalu jalankan **hidden test** milik eval (bukan test yang ditulis agent) untuk menilai kebenaran fix. Catat juga policy pass/fail, durasi, dan perkiraan biaya token.
- Output: `docs/eval-results.md` berisi tabel per bug dan ringkasan (fixed correctly / blocked correctly / wrong fix / failed), plus analisis singkat penyebab kegagalan.

**Acceptance:** eval bisa dijalankan dengan satu perintah dan menghasilkan laporan yang reproducible.

### Fase 8 — Polish portofolio
- `README.md`: one-liner, GIF/video demo, diagram arsitektur, tabel hasil eval, bagian "Safety design", cara menjalankan, dan "Limitations & next steps".
- `docs/safety.md`: alasan prod butuh manusia, rate limit, kill switch, pemisahan secret, policy, dan risiko yang tersisa.
- "Next steps" (jangan dikerjakan sekarang): memori insiden, triage berbasis LLM, multi-repo, dashboard.

---

## 7. Aturan keamanan (wajib, berlaku di semua fase)

1. **Prod tidak pernah di-deploy tanpa klik Go dari user yang ada di allowlist.**
2. Job agent **tidak** punya akses ke secret deploy, SSH key, atau token Sentry yang bisa menulis.
3. Agent tidak boleh mengubah workflow CI, policy, atau infra. Ini ditegakkan oleh policy check, tidak cukup hanya lewat instruksi di prompt.
4. Webhook selalu diverifikasi signature-nya. Endpoint lain di service Nightwatch tidak boleh terbuka publik tanpa auth.
5. Semua secret disimpan di GitHub Secrets / `.env` di VPS (di-gitignore). Jangan commit secret, dan sediakan `.env.example`.
6. Jangan mengubah konfigurasi web lama di VPS tanpa menunjukkan diff dan meminta persetujuan user.

---

## 8. Isi awal `apps/shop/CLAUDE.md` (instruksi untuk agent fixer)

```md
You are fixing a production bug reported by Sentry. Rules:
1. First write a failing test in apps/shop/test that reproduces the error from the stacktrace.
2. Then make the smallest change that fixes the root cause (not just the symptom). Do not add try/catch that swallows errors.
3. Run `pnpm --filter shop test` until everything passes.
4. Never modify: .github/, infra/, policy/, package.json, lockfiles, auth code, migrations, existing assertions.
5. If the error is caused by an external service (e.g. shipping API timeout) or the fix needs a forbidden area, do NOT change code; write NIGHTWATCH_REPORT.json with "action": "escalate" and explain why.
6. Always write NIGHTWATCH_REPORT.json: { root_cause, fix_summary, files_changed, test_added, confidence, action }.
```

---

## 9. Pertanyaan sebelum mulai (tanyakan ke user dulu)

1. Domain/subdomain apa yang dipakai? Web lama di VPS pakai reverse proxy apa (nginx/Caddy/lainnya), dan di port berapa?
2. OS VPS dan apakah Docker sudah terpasang?
3. Tetap pakai stack default (Express + TS + SQLite), atau user punya preferensi lain?
4. Telegram atau Slack untuk approval?
5. Repo publik atau privat? (Publik lebih bagus untuk portofolio, tapi pastikan tidak ada secret yang ikut ter-commit.)
6. Batas biaya API per bulan untuk agent dan eval, supaya batas turn/timeout bisa disetel.

---

## 10. Cara kerja yang diharapkan dari Claude Code

- Kerjakan per fase. Di akhir tiap fase, tampilkan ringkasan perubahan dan cara memverifikasinya, lalu tunggu konfirmasi user sebelum lanjut.
- Untuk langkah yang harus dijalankan user (setup VPS, membuat Sentry Internal Integration, bot Telegram, GitHub secrets), tulis checklist langkah demi langkah di `docs/setup.md`.
- Commit kecil-kecil dengan pesan yang jelas (Conventional Commits).
