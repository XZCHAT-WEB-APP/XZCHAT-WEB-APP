import type { AppLang, TeamRole } from '../types/xzchat';

export const MANUAL_LANG_KEY = 'app_manual_lang';

export function isCoreTeamRole(role?: TeamRole | null): boolean {
  return role === 'OWNER' || role === 'TANGAN_KANAN' || role === 'TANGAN_KIRI';
}

export function getStoredManualLanguage(): AppLang | null {
  try {
    const val = localStorage.getItem(MANUAL_LANG_KEY);
    return val === 'id' || val === 'en' ? val : null;
  } catch {
    return null;
  }
}

export function saveManualLanguage(lang: AppLang): void {
  try {
    localStorage.setItem(MANUAL_LANG_KEY, lang);
  } catch {
    // ignore storage errors
  }
}

/**
 * Role-based automatic default language:
 * - If user manually picked a language before, honor it.
 * - Core Team (OWNER, TANGAN_KANAN, TANGAN_KIRI) defaults to English ('en').
 * - Regular MEMBER defaults to Indonesian ('id').
 */
export function resolveDefaultLanguage(role?: TeamRole | null): AppLang {
  const manual = getStoredManualLanguage();
  if (manual) return manual;
  return isCoreTeamRole(role) ? 'en' : 'id';
}

export interface TranslationDict {
  // Brand & Auth
  heroPill: string;
  heroTitle: string;
  heroDesc: string;
  featIdTitle: string;
  featIdDesc: string;
  featAiTitle: string;
  featAiDesc: string;
  featBotTitle: string;
  featBotDesc: string;
  featApkTitle: string;
  featApkDesc: string;
  loginSub: string;
  registerSub: string;
  tabSignIn: string;
  tabSignUp: string;
  usernamePlaceholder: string;
  passwordPlaceholder: string;
  confirmPasswordPlaceholder: string;
  btnSignIn: string;
  btnSignUp: string;
  btnWorking: string;
  footerSaved: string;
  teamAccess: string;
  teamPortalTag: string;
  teamPortalTitle: string;
  teamPortalDesc: string;
  teamPortalClaimDesc: string;
  teamUserPlaceholder: string;
  teamPwPlaceholder: string;
  teamPwClaimPlaceholder: string;
  btnTeamLogin: string;
  btnTeamClaim: string;
  backToUserLogin: string;
  orWithAccount: string;

  // WhatsApp Card
  waLoginTitle: string;
  waLoginSub: string;
  waLoginBtn: string;
  waSideTitle: string;
  waSideSub: string;
  waSideBtn: string;

  // Sidebar & Workspace
  quotaLabel: string;
  searchPlaceholder: string;
  searchAndConnect: (id: string) => string;
  filterAll: string;
  filterUnread: string;
  filterFav: string;
  filterGroups: string;
  emptyContacts: string;
  newGroupBtn: string;
  findIdBtn: string;
  settingsBtn: string;
  markAllRead: string;
  logoutBtn: string;
  welcomeDesc: string;
  openAiBtn: string;

  // Room header & status
  onlineVault: string;
  typing: string;
  aiSubtitle: (rem: number, lim: number, role?: TeamRole) => string;
  aiGreeting: string;
  draftPrefix: string;
  groupMembersCount: (n: number) => string;
  botActiveShort: string;
  botOffShort: string;
  e2eAiNotice: string;
  e2eP2pNotice: string;
  e2eGroupNotice: string;
  msgPlaceholder: string;
  aiPlaceholder: string;
  aiPlaceholderTeam: string;
  saveBtn: string;
  clearChatBtn: string;
  closeChatBtn: string;

  // Context & Contact Menu
  openChat: string;
  renameContact: string;
  saveContact: string;
  addFav: string;
  removeFav: string;
  deleteContact: string;
  deleteContactSub: string;
  editMsg: string;
  editMsgSub: string;
  delMe: string;
  delMeSub: string;
  delAll: string;
  delAllSub: string;
  pinMsg: string;
  unpinMsg: string;
  pinnedBanner: string;

  // Dialogs
  cancel: string;
  confirm: string;
  save: string;
  close: string;
  copyId: string;
  copiedId: (id: string) => string;
  modalAddTitle: string;
  modalAddDesc: string;
  modalAddPlaceholder: string;
  searchBtn: string;
  startChatBtn: string;
  myIdPrefix: string;

  // Full-Screen Settings
  settingsFullTitle: string;
  settingsProfileSection: string;
  settingsProfileName: string;
  settingsTeamReadonly: string;
  settingsLangSection: string;
  settingsLangHint: string;
  settingsLangId: string;
  settingsLangEn: string;
  settingsAiSection: string;
  settingsAiModel: string;
  settingsEnterToSend: string;
  settingsSecuritySection: string;
  settingsVaultActive: string;
  settingsSecurityDesc: string;

  // Groups & Anti-Kudeta
  groupCreateTitle: string;
  groupCreateDesc: string;
  groupNamePlaceholder: string;
  groupAddMemberPlaceholder: string;
  groupAddMemberBtn: string;
  groupCreateSubmit: string;
  groupAutoBotNote: string;
  groupInfoTitle: string;
  groupRenameLabel: string;
  groupMembersTitle: string;
  groupRoleOwner: string;
  groupRoleAdmin: string;
  groupRoleMember: string;
  groupPromoteBtn: string;
  groupDemoteBtn: string;
  groupKickBtn: string;
  groupBotSection: string;
  groupBotDesc: string;
  groupBotOwnerOnly: string;
  groupBotOn: string;
  groupBotOff: string;
  groupLeaveBtn: string;
  groupLeaveConfirm: string;
  groupSavedContactsLabel: string;
  groupNoSavedContacts: string;
  groupQuickPromoteTitle: string;
  groupQuickPromoteEmpty: string;
  groupBotAllowAllTitle: string;
  groupBotAllowAllDesc: string;
  groupBotAllowAllOn: string;
  groupBotAllowAllOff: string;
  groupBotAllowAllOwnerOnly: string;
  groupBotCommandsRef: string;
  groupChatLockTitle: string;
  groupChatLockDesc: string;
  groupChatLockOn: string;
  groupChatLockOff: string;
  groupChatMutedBanner: string;
  groupChatOnlyAdminBanner: string;
  groupMutedListTitle: string;
  groupUnmuteBtn: string;
  e2eLockTitle: string;
  e2eLockDescPeer: (peerLabel: string) => string;
  e2eLockDescGroup: string;
  e2eLockDescAi: string;
  e2eFingerprintLabel: string;
  maxFileToast: string;
  settingsFrameSection: string;
  settingsFrameHint: string;
  settingsFrameSavedBadge: string;
  settingsFrameLocked: string;
  settingsWallpaperSection: string;
  settingsWallpaperHint: string;
  settingsWallpaperUpload: string;
  settingsWallpaperReset: string;
  settingsWallpaperDim: string;
  callVoiceTitle: string;
  callVideoTitle: string;
  locTitle: string;
  locOpenApp: string;
  locOpenWeb: string;
  pinViewFullHint: string;
}

export const I18N: Record<AppLang, TranslationDict> = {
  id: {
    heroPill: 'Messenger terenkripsi · Penyimpanan lokal AES-256',
    heroTitle: 'Obrolanmu, sejernih langit pagi.',
    heroDesc:
      'Kirim pesan, foto, video, stiker audio sekali putar yang dapat diputar ulang, grup anti-kudeta otomatis, lokasi, polling, dan tanya XZURE AI.',
    featIdTitle: 'Pencarian Khusus ID',
    featIdDesc: 'Privasi nomor tanpa ekspos email',
    featAiTitle: 'XZURE AI Terintegrasi',
    featAiDesc: 'Analisis teks & foto dengan kuota rapi',
    featBotTitle: 'Grup & Bot Anti-Kudeta',
    featBotDesc: 'Proteksi admin otomatis di server',
    featApkTitle: 'Siap PWA & APK',
    featApkDesc: 'Responsif mulus di Android & desktop',
    loginSub: 'Masuk ke akun pengguna',
    registerSub: 'Buat akun pengguna baru',
    tabSignIn: 'Masuk',
    tabSignUp: 'Daftar',
    usernamePlaceholder: 'Nama pengguna',
    passwordPlaceholder: 'Kata sandi',
    confirmPasswordPlaceholder: 'Konfirmasi kata sandi',
    btnSignIn: 'Masuk',
    btnSignUp: 'Daftar Akun',
    btnWorking: 'Memproses…',
    footerSaved: 'Data tersimpan aman di server',
    teamAccess: 'Akses khusus Tim',
    teamPortalTag: 'Portal Internal',
    teamPortalTitle: 'Login Tim',
    teamPortalDesc: 'Khusus akun Tim resmi terverifikasi',
    teamPortalClaimDesc: 'Aktivasi perdana: buat kata sandi aman untuk akun Tim resmi Anda.',
    teamUserPlaceholder: 'Username Tim',
    teamPwPlaceholder: 'Kata sandi Tim',
    teamPwClaimPlaceholder: 'Buat kata sandi Tim (min. 6)',
    btnTeamLogin: 'Masuk sebagai Tim',
    btnTeamClaim: 'Aktifkan & Masuk Tim',
    backToUserLogin: 'Kembali ke Masuk Pengguna',
    orWithAccount: 'atau dengan akun XZChat',

    waLoginTitle: 'Saluran WhatsApp Resmi',
    waLoginSub: 'Ikuti untuk info update APK & pengumuman',
    waLoginBtn: 'Ikuti',
    waSideTitle: 'Info & Pembaruan APK',
    waSideSub: 'Saluran resmi info & update APK',
    waSideBtn: 'Buka',

    quotaLabel: 'Kuota AI',
    searchPlaceholder: 'Cari ID pengguna (6 atau 8 digit)',
    searchAndConnect: (id) => `Cari & Hubungi ID ${id}`,
    filterAll: 'Semua',
    filterUnread: 'Belum dibaca',
    filterFav: 'Favorit',
    filterGroups: 'Grup',
    emptyContacts: 'Tidak ada kontak atau grup ditemukan. Tekan tombol + untuk menambah.',
    newGroupBtn: 'Buat Grup Baru',
    findIdBtn: 'Cari ID Baru',
    settingsBtn: 'Setelan',
    markAllRead: 'Tandai semua dibaca',
    logoutBtn: 'Keluar',
    welcomeDesc:
      'Pilih percakapan di sebelah kiri, buat Grup dengan Bot Anti-Kudeta, cari ID pengguna lain, atau buka XZURE AI.',
    openAiBtn: 'Buka XZURE AI',

    onlineVault: 'online • enkripsi lokal aktif',
    typing: 'sedang mengetik...',
    aiSubtitle: (rem, lim, role) =>
      role === 'OWNER' || lim === -1 ? 'Asisten AI · Kuota ∞' : `Asisten AI · Kuota ${rem}/${lim}`,
    aiGreeting:
      'Saya adalah asisten AI resmi yang dikembangkan oleh [XZURE]. Tanyakan apa saja, minta bantuan menulis, menjelaskan kode, menerjemahkan, atau kirim foto untuk dianalisis.',
    draftPrefix: 'Belum disimpan · ',
    groupMembersCount: (n) => `${n} anggota`,
    botActiveShort: 'Bot Anti-Kudeta Aktif',
    botOffShort: 'Bot Nonaktif',
    e2eAiNotice: 'Percakapan XZURE AI dienkripsi AES-256-GCM dan hanya disimpan di perangkat Anda.',
    e2eP2pNotice: 'Pesan ke ID ini dikirim lewat relay sementara dan dihapus dari server setelah diterima.',
    e2eGroupNotice: 'Grup dilindungi Bot Penjaga & Anti-Kudeta otomatis di server.',
    msgPlaceholder: 'Ketik pesan…',
    aiPlaceholder: 'Tanya XZURE AI…',
    aiPlaceholderTeam: 'Tanya XZURE AI atau ketik /status…',
    saveBtn: 'Simpan',
    clearChatBtn: 'Bersihkan Chat',
    closeChatBtn: 'Tutup Chat',

    openChat: 'Buka Chat',
    renameContact: 'Ubah Nama Kontak',
    saveContact: 'Simpan Kontak',
    addFav: 'Jadikan Favorit',
    removeFav: 'Hapus dari Favorit',
    deleteContact: 'Hapus Kontak',
    deleteContactSub: 'Hapus dari daftar chat',
    editMsg: 'Edit Pesan',
    editMsgSub: 'Ubah isi pesan ini',
    delMe: 'Hapus untuk Saya',
    delMeSub: 'Hanya hilang di layar Anda',
    delAll: 'Hapus untuk Semua',
    delAllSub: 'Hapus di pengirim & penerima',
    pinMsg: 'Sematkan Pesan',
    unpinMsg: 'Lepas Sematan',
    pinnedBanner: 'Pesan Disematkan',

    cancel: 'Batal',
    confirm: 'Konfirmasi',
    save: 'Simpan',
    close: 'Tutup',
    copyId: 'Salin ID',
    copiedId: (id) => `ID ${id} disalin!`,
    modalAddTitle: 'Cari ID Pengguna Lain',
    modalAddDesc:
      'Demi privasi, Anda hanya dapat mencari ID pengguna lain (6 atau 8 digit angka). Identitas internal, email, dan daftar pengguna tidak pernah ditampilkan.',
    modalAddPlaceholder: 'Masukkan ID lain…',
    searchBtn: 'Cari',
    startChatBtn: 'Mulai Chat',
    myIdPrefix: 'ID Saya',

    settingsFullTitle: 'Setelan Akun & Keamanan',
    settingsProfileSection: 'Profil & Identitas',
    settingsProfileName: 'Nama profil',
    settingsTeamReadonly: 'Nama akun Tim resmi dikunci oleh server.',
    settingsLangSection: 'Bahasa Aplikasi',
    settingsLangHint:
      'Member bawaan Bahasa Indonesia; Owner, Tangan Kanan, dan Tangan Kiri bawaan English. Pilihan manual tersimpan di perangkat ini.',
    settingsLangId: 'Bahasa Indonesia',
    settingsLangEn: 'English',
    settingsAiSection: 'Preferensi XZURE AI & Pesan',
    settingsAiModel: 'Model XZURE AI',
    settingsEnterToSend: 'Enter untuk kirim pesan (keyboard desktop)',
    settingsSecuritySection: 'Enkripsi & Keamanan Lokal',
    settingsVaultActive: 'Brankas Lokal Terenkripsi Aktif (AES-256-GCM)',
    settingsSecurityDesc:
      'Riwayat obrolan disimpan terenkripsi AES-256-GCM terisolasi per akun di perangkat Anda. Server memverifikasi peran, aturan Anti-Kudeta grup, CAPTCHA, dan kuota AI.',

    groupCreateTitle: 'Buat Grup Baru',
    groupCreateDesc:
      'Tambahkan anggota menggunakan ID Nomor (6 atau 8 digit). Bot Penjaga & Anti-Kudeta langsung aktif otomatis saat grup dibuat.',
    groupNamePlaceholder: 'Nama grup (maks. 40 karakter)',
    groupAddMemberPlaceholder: 'Tambah ID anggota…',
    groupAddMemberBtn: 'Tambah',
    groupCreateSubmit: 'Buat Grup',
    groupAutoBotNote: 'Bot Penjaga Grup & proteksi Anti-Kudeta otomatis menyala sejak awal.',
    groupInfoTitle: 'Info & Pengaturan Grup',
    groupRenameLabel: 'Nama Grup',
    groupMembersTitle: 'Daftar Anggota',
    groupRoleOwner: 'OWNER',
    groupRoleAdmin: 'ADMIN',
    groupRoleMember: 'MEMBER',
    groupPromoteBtn: 'Jadikan Admin',
    groupDemoteBtn: 'Turunkan',
    groupKickBtn: 'Keluarkan',
    groupBotSection: 'Bot Penjaga & Anti-Kudeta',
    groupBotDesc:
      'Menyapa otomatis anggota baru dan langsung mencopot Admin (bukan Owner) yang mencoba menurunkan atau mengeluarkan Admin lain.',
    groupBotOwnerOnly: 'Hanya Owner grup yang dapat menyalakan atau mematikan Bot.',
    groupBotOn: 'Aktif',
    groupBotOff: 'Nonaktif',
    groupLeaveBtn: 'Keluar dari Grup',
    groupLeaveConfirm: 'Apakah Anda yakin ingin keluar dari grup ini?',
    groupSavedContactsLabel: 'Pilih dari Kontak Tersimpan',
    groupNoSavedContacts: 'Belum ada kontak tersimpan di perangkat ini. Anda tetap bisa mengetik ID secara manual di atas.',
    groupQuickPromoteTitle: 'Angkat Admin Cepat (Pilih Member)',
    groupQuickPromoteEmpty: 'Semua anggota sudah menjadi Admin atau belum ada Member.',
    groupBotAllowAllTitle: 'Izinkan Semua Anggota Pakai Bot',
    groupBotAllowAllDesc:
      'Chat grup terbuka untuk semua anggota secara bawaan (kecuali dikunci dengan .OOA). Pengaturan ini hanya mengizinkan anggota memakai .MENU, .BRAT, dan .DARKTP.',
    groupBotAllowAllOn: 'Semua',
    groupBotAllowAllOff: 'Admin Saja',
    groupBotAllowAllOwnerOnly: 'Hanya Owner yang dapat mengubah izin ini.',
    groupBotCommandsRef:
      'Perintah Bot (ID 0, dukung ALL & tumpuk ID 3 ID 2): .MENU · .BRAT · .DARKTP · .HO · .AD · .ADM · .RADM · .RGB GB · .OOA · .UOOA · .RAC',
    groupChatLockTitle: 'Mode Chat Khusus Owner & Admin (.OOA)',
    groupChatLockDesc:
      'Saat aktif, anggota biasa tidak bisa kirim pesan tetapi tetap berada di grup dan dapat melihat semua aktivitas.',
    groupChatLockOn: 'Terkunci',
    groupChatLockOff: 'Terbuka',
    groupChatMutedBanner: 'Anda sedang dibisukan sementara di grup ini oleh Owner/Admin.',
    groupChatOnlyAdminBanner:
      'Mode Owner & Admin saja (.OOA ALL). Anda tetap dapat melihat semua aktivitas grup.',
    groupMutedListTitle: 'Anggota Dibisukan (.OOA ID)',
    groupUnmuteBtn: 'Buka Bisu',
    e2eLockTitle: 'Terkunci Privat (Hanya Peserta)',
    e2eLockDescPeer: (peerLabel) =>
      `Percakapan ini dikunci dengan enkripsi AES-256-GCM sehingga hanya Anda dan ${peerLabel} yang dapat membacanya. Server menghapus pesan relay segera setelah terkirim.`,
    e2eLockDescGroup:
      'Pesan grup dienkripsi secara lokal (AES-256-GCM) di perangkat tiap anggota dan dilindungi Bot Anti-Kudeta di server.',
    e2eLockDescAi:
      'Riwayat obrolan Anda dengan XZURE AI disimpan terenkripsi AES-256-GCM khusus di brankas lokal perangkat Anda.',
    e2eFingerprintLabel: 'Kode Keamanan Ruang Chat',
    maxFileToast: 'Ukuran berkas maksimal 300 MB.',
    settingsFrameSection: 'Bingkai Avatar & Border Profil HD',
    settingsFrameHint:
      'Royal Gold khusus Owner, Futuristic Elite Biru/Merah khusus Tangan Kanan & Kiri (tersimpan permanen walau ganti border). 10 border baru bebas dipakai semua member.',
    settingsFrameSavedBadge: 'Tersimpan Permanen',
    settingsFrameLocked: 'Terkunci',
    settingsWallpaperSection: 'Latar Belakang Chat Kustom',
    settingsWallpaperHint:
      'Pilih gambar pribadi sebagai wallpaper ruang chat. Disimpan aman secara lokal terenkripsi di perangkat Anda.',
    settingsWallpaperUpload: 'Pilih Gambar',
    settingsWallpaperReset: 'Reset Default',
    settingsWallpaperDim: 'Redup latar belakang',
    callVoiceTitle: 'Panggilan Suara',
    callVideoTitle: 'Panggilan Video',
    locTitle: 'Lokasi',
    locOpenApp: 'Buka di aplikasi',
    locOpenWeb: 'Buka di web',
    pinViewFullHint: 'Klik untuk lihat pesan penuh',
  },
  en: {
    heroPill: 'Encrypted messenger · Local AES-256 vault',
    heroTitle: 'Your chats, as clear as morning sky.',
    heroDesc:
      'Send messages, photos, videos, single-shot replayable audio stickers, anti-coup protected groups, locations, polls, and ask XZURE AI.',
    featIdTitle: 'ID-Only Search',
    featIdDesc: 'Private numeric IDs without exposing email',
    featAiTitle: 'Built-in XZURE AI',
    featAiDesc: 'Text & photo analysis with fair quotas',
    featBotTitle: 'Anti-Coup Group Bot',
    featBotDesc: 'Server-enforced admin protection',
    featApkTitle: 'PWA & APK Ready',
    featApkDesc: 'Responsive on Android & desktop',
    loginSub: 'Sign in to your account',
    registerSub: 'Create a new account',
    tabSignIn: 'Sign In',
    tabSignUp: 'Register',
    usernamePlaceholder: 'Username',
    passwordPlaceholder: 'Password',
    confirmPasswordPlaceholder: 'Confirm password',
    btnSignIn: 'Sign In',
    btnSignUp: 'Create Account',
    btnWorking: 'Processing…',
    footerSaved: 'Data saved securely on server',
    teamAccess: 'Team Portal',
    teamPortalTag: 'Internal Portal',
    teamPortalTitle: 'Team Login',
    teamPortalDesc: 'Verified official Team accounts only',
    teamPortalClaimDesc: 'First-time setup: create a strong password for your official Team account.',
    teamUserPlaceholder: 'Team Username',
    teamPwPlaceholder: 'Team Password',
    teamPwClaimPlaceholder: 'Create Team Password (min. 6)',
    btnTeamLogin: 'Sign In as Team',
    btnTeamClaim: 'Activate & Sign In',
    backToUserLogin: 'Back to User Login',
    orWithAccount: 'or with XZChat account',

    waLoginTitle: 'Official WhatsApp Channel',
    waLoginSub: 'Follow for APK updates & announcements',
    waLoginBtn: 'Follow',
    waSideTitle: 'APK Updates & News',
    waSideSub: 'Official WhatsApp channel',
    waSideBtn: 'Open',

    quotaLabel: 'AI Quota',
    searchPlaceholder: 'Find user ID (6 or 8 digits)',
    searchAndConnect: (id) => `Find & Chat ID ${id}`,
    filterAll: 'All',
    filterUnread: 'Unread',
    filterFav: 'Favorites',
    filterGroups: 'Groups',
    emptyContacts: 'No contacts or groups found. Tap + to add.',
    newGroupBtn: 'New Group',
    findIdBtn: 'Find New ID',
    settingsBtn: 'Settings',
    markAllRead: 'Mark all read',
    logoutBtn: 'Logout',
    welcomeDesc:
      'Pick a chat on the left, create a Group with Anti-Coup Bot, look up another ID, or open XZURE AI.',
    openAiBtn: 'Open XZURE AI',

    onlineVault: 'online • encrypted local vault',
    typing: 'typing...',
    aiSubtitle: (rem, lim, role) =>
      role === 'OWNER' || lim === -1 ? 'AI Assistant · Quota ∞' : `AI Assistant · Quota ${rem}/${lim}`,
    aiGreeting:
      'I am the official AI assistant developed by [XZURE]. Ask me anything, draft messages, explain code, translate, or send a photo to analyze.',
    draftPrefix: 'Unsaved · ',
    groupMembersCount: (n) => `${n} members`,
    botActiveShort: 'Anti-Coup Bot On',
    botOffShort: 'Bot Off',
    e2eAiNotice: 'This AI conversation is encrypted with AES-256-GCM and stored solely on your device.',
    e2eP2pNotice: 'Messages to this ID pass through a temporary relay and are wiped from the server upon delivery.',
    e2eGroupNotice: 'This group is protected by the server-side Guard & Anti-Coup Bot.',
    msgPlaceholder: 'Type a message…',
    aiPlaceholder: 'Ask XZURE AI…',
    aiPlaceholderTeam: 'Ask XZURE AI or type /status…',
    saveBtn: 'Save',
    clearChatBtn: 'Clear Chat',
    closeChatBtn: 'Close Chat',

    openChat: 'Open Chat',
    renameContact: 'Rename Contact',
    saveContact: 'Save Contact',
    addFav: 'Add to Favorites',
    removeFav: 'Remove Favorite',
    deleteContact: 'Delete Contact',
    deleteContactSub: 'Remove from chat list',
    editMsg: 'Edit Message',
    editMsgSub: 'Update this message',
    delMe: 'Delete for Me',
    delMeSub: 'Only removed on your device',
    delAll: 'Delete for Everyone',
    delAllSub: 'Delete on both sender & receiver',
    pinMsg: 'Pin Message',
    unpinMsg: 'Unpin',
    pinnedBanner: 'Pinned Message',

    cancel: 'Cancel',
    confirm: 'Confirm',
    save: 'Save',
    close: 'Close',
    copyId: 'Copy ID',
    copiedId: (id) => `ID ${id} copied!`,
    modalAddTitle: 'Connect Number ID',
    modalAddDesc:
      'For privacy, you can only search other numeric IDs (6 or 8 digits). Internal IDs, emails, and user lists are never exposed.',
    modalAddPlaceholder: 'Enter another ID…',
    searchBtn: 'Search',
    startChatBtn: 'Start Chat',
    myIdPrefix: 'My ID',

    settingsFullTitle: 'Account & Security Settings',
    settingsProfileSection: 'Profile & Identity',
    settingsProfileName: 'Display name',
    settingsTeamReadonly: 'Official Team display name is locked by server.',
    settingsLangSection: 'App Language',
    settingsLangHint:
      'Regular members default to Indonesian; Owner, Right Hand, and Left Hand default to English. Manual choice is saved on this device.',
    settingsLangId: 'Bahasa Indonesia',
    settingsLangEn: 'English',
    settingsAiSection: 'XZURE AI & Messaging',
    settingsAiModel: 'XZURE AI Model',
    settingsEnterToSend: 'Press Enter to send (desktop keyboard)',
    settingsSecuritySection: 'Local Encryption & Security',
    settingsVaultActive: 'Local Encrypted Vault Active (AES-256-GCM)',
    settingsSecurityDesc:
      'Chat history is stored encrypted with AES-256-GCM isolated per account on your device. Server enforces roles, group Anti-Coup rules, CAPTCHA, and AI quotas.',

    groupCreateTitle: 'Create New Group',
    groupCreateDesc:
      'Add members by numeric ID (6 or 8 digits). Guard & Anti-Coup Bot turns on automatically upon creation.',
    groupNamePlaceholder: 'Group name (max 40 chars)',
    groupAddMemberPlaceholder: 'Add member ID…',
    groupAddMemberBtn: 'Add',
    groupCreateSubmit: 'Create Group',
    groupAutoBotNote: 'Guard Bot & Anti-Coup protection start enabled automatically.',
    groupInfoTitle: 'Group Info & Controls',
    groupRenameLabel: 'Group Name',
    groupMembersTitle: 'Members',
    groupRoleOwner: 'OWNER',
    groupRoleAdmin: 'ADMIN',
    groupRoleMember: 'MEMBER',
    groupPromoteBtn: 'Make Admin',
    groupDemoteBtn: 'Demote',
    groupKickBtn: 'Remove',
    groupBotSection: 'Guard & Anti-Coup Bot',
    groupBotDesc:
      'Automatically greets new members and immediately demotes any non-Owner Admin who attempts to demote or kick another Admin.',
    groupBotOwnerOnly: 'Only the group Owner can enable or disable the Bot.',
    groupBotOn: 'Enabled',
    groupBotOff: 'Disabled',
    groupLeaveBtn: 'Leave Group',
    groupLeaveConfirm: 'Are you sure you want to leave this group?',
    groupSavedContactsLabel: 'Pick from Saved Contacts',
    groupNoSavedContacts: 'No saved contacts on this device yet. You can still type an ID manually above.',
    groupQuickPromoteTitle: 'Quick Promote Admin (Pick Member)',
    groupQuickPromoteEmpty: 'All current members are already Admins or no Members available.',
    groupBotAllowAllTitle: 'Allow All Members to Use Bot',
    groupBotAllowAllDesc:
      'Group chat is open for all members by default (unless locked with .OOA). This setting only lets members run .MENU, .BRAT, and .DARKTP.',
    groupBotAllowAllOn: 'Everyone',
    groupBotAllowAllOff: 'Admin Only',
    groupBotAllowAllOwnerOnly: 'Only the group Owner can change this permission.',
    groupBotCommandsRef:
      'Bot Commands (ID 0, supports ALL & stacked ID 3 ID 2): .MENU · .BRAT · .DARKTP · .HO · .AD · .ADM · .RADM · .RGB GB · .OOA · .UOOA · .RAC',
    groupChatLockTitle: 'Owner & Admin Only Chat (.OOA)',
    groupChatLockDesc:
      'When locked, regular members cannot send messages but stay in the group and can still view all activity.',
    groupChatLockOn: 'Locked',
    groupChatLockOff: 'Open',
    groupChatMutedBanner: 'You are temporarily muted in this group by Owner/Admin.',
    groupChatOnlyAdminBanner:
      'Owner & Admin Only mode (.OOA ALL). You can still view all group activity.',
    groupMutedListTitle: 'Muted Members (.OOA ID)',
    groupUnmuteBtn: 'Unmute',
    e2eLockTitle: 'Privately Locked (Participants Only)',
    e2eLockDescPeer: (peerLabel) =>
      `This conversation is locked with AES-256-GCM encryption so only you and ${peerLabel} can read it. The relay server wipes delivered messages immediately.`,
    e2eLockDescGroup:
      'Group messages are encrypted locally (AES-256-GCM) on each member device and protected by the server-side Anti-Coup Bot.',
    e2eLockDescAi:
      'Your XZURE AI conversation is stored encrypted with AES-256-GCM solely in this device’s local vault.',
    e2eFingerprintLabel: 'Chat Security Code',
    maxFileToast: 'Maximum file size is 300 MB.',
    settingsFrameSection: 'HD Avatar Borders & Profile Frames',
    settingsFrameHint:
      'Royal Gold is exclusive to Owner, Futuristic Elite Blue/Red to Right & Left Hand (permanently unlocked even when switching). 10 new crownless borders are open for everyone.',
    settingsFrameSavedBadge: 'Permanently Saved',
    settingsFrameLocked: 'Locked',
    settingsWallpaperSection: 'Custom Chat Wallpaper',
    settingsWallpaperHint:
      'Pick any personal image as your chat background. Stored privately and encrypted locally on this device.',
    settingsWallpaperUpload: 'Choose Image',
    settingsWallpaperReset: 'Reset Default',
    settingsWallpaperDim: 'Background dim',
    callVoiceTitle: 'Voice Call',
    callVideoTitle: 'Video Call',
    locTitle: 'Location',
    locOpenApp: 'Open in app',
    locOpenWeb: 'Open on web',
    pinViewFullHint: 'Tap to read full message',
  },
};
