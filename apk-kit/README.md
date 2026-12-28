# XZChat — Panduan Deploy Web (Cloudflare) & Build APK

Folder ini berisi berkas lengkap untuk menjalankan **XZChat** di **Cloudflare Pages + Cloudflare Workers** maupun membungkusnya menjadi APK Android tanpa menaruh API Key di dalam kode.

## 1. Variabel Environment / Secrets
### Wajib (di **Cloudflare Workers > Settings > Variables and Secrets** atau AI Studio **Settings > Secrets**):
- `GEMINI_API_KEY` — API Key Gemini utama
- `GEMINI_API_KEY_2` — API Key Gemini cadangan (opsional untuk failover)

### Opsional (aktifkan hanya jika dipakai):
- `SESSION_SECRET` / `APP_SECRET` — kunci rahasia acak untuk tanda tangan sesi & CAPTCHA (wajib acak kuat di produksi)
- `GOOGLE_CLIENT_ID` & `VITE_GOOGLE_CLIENT_ID` — OAuth Web Client ID dari Google Cloud Console untuk Login Google
- `TURNSTILE_SECRET_KEY` & `VITE_TURNSTILE_SITE_KEY` — Cloudflare Turnstile CAPTCHA (jika kosong, aplikasi otomatis memakai CAPTCHA SVG bawaan)
- `TEAM_OWNER_EMAILS`, `TEAM_KANAN_EMAILS`, `TEAM_KIRI_EMAILS` — daftar email Google yang otomatis mendapat peran Tim
- `PORTAL_PASSCODE` — kata sandi kunci akses awal sebelum membuka Login Tim (`#tim`)
- `TEAM_OWNER_PASSCODE`, `TEAM_KANAN_PASSCODE`, `TEAM_KIRI_PASSCODE` — kata sandi masing-masing akun Portal Tim
- `ALLOWED_ORIGINS` — origin frontend Cloudflare Pages yang diizinkan, contoh: `https://xzchat.pages.dev`
- `VITE_API_BASE_URL` — (di **Cloudflare Pages**) isi dengan URL HTTPS Worker Anda, contoh: `https://xzchat-api-worker.subdomain.workers.dev`

## 2. Deploy Backend Cloudflare Worker (`apk-kit/worker.js`)
1. Buat Worker baru di Cloudflare (atau jalankan `npx wrangler deploy` di folder `apk-kit/`).
2. Buat **KV Namespace** bernama `LIMIT_KV`, lalu hubungkan di **Settings > Bindings**.
3. Masukkan Secrets di atas pada **Settings > Variables and Secrets**.
4. Catat URL HTTPS Worker Anda.

## 3. Deploy Frontend di Cloudflare Pages
1. Hubungkan repository GitHub ini ke **Cloudflare Pages**.
2. Pengaturan build:
   - **Build command:** `npm run build`
   - **Build output directory:** `dist`
3. Tambahkan Environment Variable `VITE_API_BASE_URL` berisi URL HTTPS Worker Anda (dan opsional `VITE_GOOGLE_CLIENT_ID` / `VITE_TURNSTILE_SITE_KEY`).
4. Deploy! Cloudflare Pages otomatis menangani SPA routing tanpa berkas `_redirects` (di Workers Static Assets, aktifkan `Single-page application` pada pengaturan `not_found_handling` bila diperlukan).

## 4. Build APK Android (Android Studio)
1. Buat proyek Android baru (**Empty Views Activity**, package `com.xzchat.app`).
2. Salin `MainActivity.java`, `build.gradle`, dan `proguard-rules.pro` dari folder ini.
3. Ganti `APP_URL` di `MainActivity.java` dengan domain HTTPS tempat XZChat berjalan.
4. Tambahkan izin `INTERNET`, `CAMERA`, `RECORD_AUDIO`, dan `ACCESS_FINE_LOCATION` di `AndroidManifest.xml`.
5. Build APK melalui **Build > Generate Signed App Bundle / APK > APK (Release)**.
