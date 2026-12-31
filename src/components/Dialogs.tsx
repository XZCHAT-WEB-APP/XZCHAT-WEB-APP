import { useEffect, useRef, useState } from 'react';
import { ArrowLeft, Check, Copy, Globe, ImagePlus, Lock, LogOut, Palette, Plus, RotateCcw, Search, ShieldCheck, Sparkles, X } from 'lucide-react';
import type { AiModelId, AppLang, AvatarFrameId, ChatColorThemeId, PublicContactResult, SavedContact, UserProfile } from '../types/xzchat';
import {
  AI_MODELS,
  AVATAR_FRAMES,
  BOT_ID,
  CHAT_COLOR_THEMES,
  WHATSAPP_CHANNEL_URL,
  canUseAvatarFrame,
  getAvatarHue,
  getAvatarInitial,
  resolveEffectiveAvatarFrame,
  validateContactSearchId,
} from '../utils/chatLogic';
import { I18N } from '../utils/i18n';
import { apiFetch, ApiError } from '../utils/api';
import { AvatarFrame } from './AvatarFrame';
import { RoleInlineLabel } from './BrandMark';
import { WhatsAppChannelCard } from './WhatsAppChannelCard';

interface ModalShellProps {
  title: string;
  onClose: () => void;
  children: React.ReactNode;
}

function ModalShell({ title, onClose, children }: ModalShellProps) {
  return (
    <div
      className="fixed inset-0 z-40 bg-[#01241c]/55 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={title}
        onClick={(e) => e.stopPropagation()}
        className="xz-glass w-full sm:max-w-[430px] rounded-t-[30px] sm:rounded-[30px] p-6 grid gap-4 max-h-[88dvh] overflow-y-auto xz-scroll"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[19px] font-extrabold text-[var(--ink)]">{title}</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label={`Tutup ${title}`}
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>
        {children}
      </div>
    </div>
  );
}

/* Search Other ID Only Dialog */
export function AddContactDialog({
  open,
  currentUserId,
  onClose,
  onStartChat,
  onCopyId,
}: {
  open: boolean;
  currentUserId: string;
  onClose: () => void;
  onStartChat: (found: PublicContactResult) => void;
  onCopyId: () => void;
}) {
  const [query, setQuery] = useState('');
  const [searching, setSearching] = useState(false);
  const [error, setError] = useState('');
  const [result, setResult] = useState<PublicContactResult | null>(null);

  useEffect(() => {
    if (open) {
      setQuery('');
      setError('');
      setResult(null);
    }
  }, [open]);

  if (!open) return null;

  const handleSearch = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    setResult(null);
    const check = validateContactSearchId(query, currentUserId);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    setSearching(true);
    try {
      const data = await apiFetch<PublicContactResult>(
        `/api/users/search?id=${encodeURIComponent(check.targetId)}`
      );
      setResult(data);
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal mencari ID.');
    } finally {
      setSearching(false);
    }
  };

  return (
    <ModalShell title="Cari ID Pengguna Lain" onClose={onClose}>
      <p className="text-[13px] text-[var(--mute)] leading-relaxed">
        Demi privasi, Anda hanya dapat mencari dan menghubungi <b>ID pengguna lain</b> (6 atau 8 digit angka). Identitas internal, email, dan daftar pengguna tidak pernah ditampilkan.
      </p>

      <form onSubmit={handleSearch} className="flex gap-2">
        <input
          autoFocus
          inputMode="numeric"
          maxLength={8}
          value={query}
          onChange={(e) => {
            setQuery(e.target.value.replace(/\D/g, '').slice(0, 8));
            setError('');
            setResult(null);
          }}
          placeholder="Masukkan ID lain…"
          aria-label="ID pengguna lain"
          className="xz-field flex-1 min-h-[48px] rounded-2xl px-4 font-mono-id text-[16px] font-bold tracking-wider"
        />
        <button
          type="submit"
          disabled={searching}
          className="xz-btn-primary px-4 rounded-2xl text-[13px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
        >
          <Search className="w-4 h-4" />
          {searching ? 'Cari…' : 'Cari'}
        </button>
      </form>

      {error && (
        <p role="alert" className="rounded-xl bg-[#ffe3e8] px-3.5 py-2.5 text-[12.5px] font-bold text-[#96102b]">
          {error}
        </p>
      )}

      {result && (
        <div className="rounded-2xl bg-white/85 border border-white p-3.5 flex items-center justify-between gap-3">
          <div className="min-w-0">
            <div className="flex items-center gap-1.5">
              <span className="font-extrabold text-[15px] font-mono-id truncate">{result.displayLabel}</span>
              <RoleInlineLabel id={result.id} role={result.role} />
            </div>
            <div className="text-[12px] text-[var(--mute)] font-mono-id">ID {result.id}</div>
          </div>
          <button
            type="button"
            onClick={() => {
              onStartChat(result);
              onClose();
            }}
            className="xz-btn-primary px-4 min-h-[40px] rounded-xl text-[13px] font-bold cursor-pointer shrink-0"
          >
            Mulai Chat
          </button>
        </div>
      )}

      <button
        type="button"
        onClick={onCopyId}
        className="min-h-[44px] rounded-2xl bg-white/75 hover:bg-white border border-white text-[13px] font-bold text-[var(--ink-soft)] inline-flex items-center justify-center gap-2 cursor-pointer"
      >
        <Copy className="w-4 h-4" />
        ID saya: <span className="font-mono-id">{currentUserId}</span> (Salin)
      </button>
    </ModalShell>
  );
}

/* Save / Rename Contact Dialog */
export function SaveContactDialog({
  open,
  contactId,
  initialAlias,
  onClose,
  onSave,
}: {
  open: boolean;
  contactId: string;
  initialAlias: string;
  onClose: () => void;
  onSave: (alias: string) => void;
}) {
  const [alias, setAlias] = useState(initialAlias);
  useEffect(() => {
    setAlias(initialAlias);
  }, [initialAlias, open]);
  if (!open) return null;

  return (
    <ModalShell title={`Simpan Kontak ID ${contactId}`} onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          onSave(alias.trim().slice(0, 24));
          onClose();
        }}
        className="grid gap-3"
      >
        <input
          autoFocus
          value={alias}
          onChange={(e) => setAlias(e.target.value)}
          maxLength={24}
          placeholder="Nama panggilan (kosongkan untuk tetap ID)"
          aria-label="Nama kontak"
          className="xz-field min-h-[48px] rounded-2xl px-4 text-[14.5px]"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl bg-white/75 text-[13px] font-bold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            className="xz-btn-primary min-h-[42px] px-5 rounded-xl text-[13px] font-bold cursor-pointer"
          >
            Simpan
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/* Full-Screen Account & Security Settings View (100vw x 100dvh) */
export function SettingsDialog({
  open,
  user,
  lang,
  aiModel,
  enterToSend,
  wallpaperUrl,
  wallpaperDim,
  chatColorTheme = 'emerald',
  onChangeChatColorTheme,
  whatsappUrl,
  onClose,
  onSave,
  onChangeLang,
  onSelectWallpaper,
  onResetWallpaper,
  onChangeWallpaperDim,
  onCopyId,
  onLogout,
}: {
  open: boolean;
  user: UserProfile;
  lang: AppLang;
  aiModel: AiModelId;
  enterToSend: boolean;
  wallpaperUrl?: string;
  wallpaperDim?: number;
  chatColorTheme?: ChatColorThemeId;
  onChangeChatColorTheme?: (theme: ChatColorThemeId) => void;
  whatsappUrl?: string;
  onClose: () => void;
  onSave: (next: { name: string; aiModel: AiModelId; enterToSend: boolean; avatarFrame: AvatarFrameId }) => void;
  onChangeLang: (next: AppLang) => void;
  onSelectWallpaper?: (file: File) => void;
  onResetWallpaper?: () => void;
  onChangeWallpaperDim?: (dim: number) => void;
  onCopyId: () => void;
  onLogout?: () => void;
}) {
  const t = I18N[lang];
  const isTeam = user.role !== 'MEMBER';
  const [name, setName] = useState(user.name);
  const [model, setModel] = useState<AiModelId>(aiModel);
  const [enter, setEnter] = useState(enterToSend);
  const [frame, setFrame] = useState<AvatarFrameId>(resolveEffectiveAvatarFrame(user.role, user.avatarFrame));
  const [frameTab, setFrameTab] = useState<'all' | 'exclusive' | 'cowo' | 'cewe'>('all');
  const wallpaperInputRef = useRef<HTMLInputElement | null>(null);

  useEffect(() => {
    setName(user.name);
    setModel(aiModel);
    setEnter(enterToSend);
    setFrame(resolveEffectiveAvatarFrame(user.role, user.avatarFrame));
  }, [open, user.name, user.role, user.avatarFrame, aiModel, enterToSend]);

  if (!open) return null;

  return (
    <div
      id="settingsFullView"
      role="dialog"
      aria-modal="true"
      aria-label={t.settingsFullTitle}
      className="fixed inset-0 z-50 w-screen h-dvh flex flex-col overflow-hidden"
      style={{
        background:
          'linear-gradient(180deg, #012a20 0%, #04503a 20%, #0a8a62 42%, #22b7c4 66%, #7fd0ff 100%)',
      }}
    >
      {/* Full-Screen Top Navigation Bar */}
      <header className="shrink-0 w-full max-w-[900px] mx-auto px-4 sm:px-6 pt-4 pb-3 flex items-center gap-3">
        <button
          type="button"
          onClick={onClose}
          aria-label={t.close}
          className="xz-btn-icon w-11 h-11 rounded-full flex items-center justify-center text-[var(--ink)] cursor-pointer shrink-0"
        >
          <ArrowLeft className="w-5 h-5" />
        </button>
        <div className="min-w-0 flex-1">
          <h2 className="text-[20px] sm:text-[24px] font-extrabold text-white tracking-tight truncate">
            {t.settingsFullTitle}
          </h2>
          <p className="text-[12.5px] font-medium text-white/85 truncate">{t.settingsVaultActive}</p>
        </div>
        <button
          type="button"
          onClick={() => {
            onSave({
              name: name.trim().slice(0, 24) || user.name,
              aiModel: model,
              enterToSend: enter,
              avatarFrame: frame,
            });
            onClose();
          }}
          className="xz-btn-primary px-5 min-h-[42px] rounded-2xl text-[13.5px] font-bold cursor-pointer shrink-0"
        >
          {t.save}
        </button>
      </header>

      {/* Scrollable Full-Screen Body */}
      <div className="flex-1 overflow-y-auto xz-scroll px-4 sm:px-6 pb-10 pt-2">
        <div className="w-full max-w-[900px] mx-auto flex flex-col gap-4">
          {/* Profile Card */}
          <section className="xz-glass rounded-[28px] p-5 sm:p-6 flex flex-col gap-4">
            <div className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">
              {t.settingsProfileSection}
            </div>
            <div className="flex flex-wrap items-center justify-between gap-3">
              <div className="flex items-center gap-5 min-w-0 py-2 pl-2">
                <AvatarFrame frameId={frame} size={62}>
                  <div
                    className="w-[62px] h-[62px] rounded-full flex items-center justify-center font-extrabold text-white text-[22px] border-2 border-white shadow-md shrink-0"
                    style={{
                      background: `linear-gradient(145deg, hsl(${getAvatarHue(user.id)} 65% 52%), hsl(${getAvatarHue(user.id)} 70% 34%))`,
                    }}
                  >
                    {getAvatarInitial(user.name, user.id)}
                  </div>
                </AvatarFrame>
                <div className="min-w-0">
                  <div className="flex items-center gap-2 flex-wrap">
                    <span className="font-extrabold text-[19px] text-[var(--ink)] truncate">{user.name}</span>
                    <RoleInlineLabel id={user.id} role={user.role} />
                  </div>
                  <div className="text-[13px] text-[var(--mute)] font-mono-id mt-0.5">
                    {t.myIdPrefix}: {user.id}
                  </div>
                </div>
              </div>
              <button
                type="button"
                onClick={onCopyId}
                aria-label={t.copyId}
                className="px-4 min-h-[42px] rounded-2xl bg-white hover:bg-[#edf8f6] text-[13px] font-bold text-[var(--brand)] border border-[#00684a]/20 inline-flex items-center gap-2 cursor-pointer shrink-0 shadow-sm"
              >
                <Copy className="w-4 h-4" />
                {t.copyId}
              </button>
            </div>

            <label className="grid gap-1.5 text-[13px] font-bold text-[var(--ink-soft)]">
              {t.settingsProfileName}
              <input
                disabled={isTeam}
                value={name}
                onChange={(e) => setName(e.target.value)}
                maxLength={24}
                className="xz-field min-h-[48px] rounded-2xl px-4 text-[15px] font-semibold disabled:opacity-65"
              />
              {isTeam && <span className="text-[11.5px] font-medium text-[var(--mute)]">{t.settingsTeamReadonly}</span>}
            </label>
          </section>

          {/* HD Animated Avatar Border / Frame Picker */}
          <section className="xz-glass rounded-[28px] p-5 sm:p-6 flex flex-col gap-3.5">
            <div className="flex flex-wrap items-center justify-between gap-2">
              <div className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">
                <Sparkles className="w-4 h-4" />
                {t.settingsFrameSection}
              </div>
              <div className="flex flex-wrap gap-1.5">
                {(
                  [
                    ['all', lang === 'en' ? 'All' : 'Semua'],
                    ['exclusive', lang === 'en' ? 'Exclusive' : 'Eksklusif'],
                    ['cowo', 'Cowo'],
                    ['cewe', 'Cewe'],
                  ] as const
                ).map(([tabKey, tabLabel]) => (
                  <button
                    key={tabKey}
                    type="button"
                    onClick={() => setFrameTab(tabKey)}
                    className={`px-3 py-1 rounded-full text-[11px] font-extrabold transition cursor-pointer ${
                      frameTab === tabKey
                        ? 'bg-[#00684a] text-white shadow-sm'
                        : 'bg-white/75 text-[var(--ink-soft)] hover:bg-white'
                    }`}
                  >
                    {tabLabel}
                  </button>
                ))}
              </div>
            </div>
            <p className="text-[12.5px] text-[var(--mute)] leading-relaxed">{t.settingsFrameHint}</p>
            <div className="grid grid-cols-2 sm:grid-cols-3 md:grid-cols-4 gap-3 pt-1">
              {AVATAR_FRAMES.filter((def) => {
                if (frameTab === 'all') return true;
                if (frameTab === 'exclusive') return def.category === 'exclusive' || def.category === 'none';
                return def.gender === frameTab;
              }).map((def) => {
                const allowed = canUseAvatarFrame(user.role, def.id);
                const selected = frame === def.id;
                const isExclusiveOwned = allowed && def.category === 'exclusive';
                return (
                  <button
                    key={def.id}
                    type="button"
                    disabled={!allowed}
                    aria-pressed={selected}
                    onClick={() => allowed && setFrame(def.id)}
                    className={`relative rounded-2xl p-3 pt-6 flex flex-col items-center gap-3 border transition text-center ${
                      selected
                        ? 'bg-[#ecfdf5] border-[#00684a] ring-2 ring-[#00684a]/30 shadow-md cursor-pointer'
                        : allowed
                          ? 'bg-white/80 hover:bg-white border-white cursor-pointer'
                          : 'bg-slate-200/55 border-slate-300/60 opacity-60 cursor-not-allowed'
                    }`}
                  >
                    {selected && (
                      <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-[#00684a] text-white flex items-center justify-center shadow">
                        <Check className="w-3 h-3" />
                      </span>
                    )}
                    {!allowed && (
                      <span className="absolute top-2 right-2 w-5 h-5 rounded-full bg-slate-700/85 text-white flex items-center justify-center shadow">
                        <Lock className="w-3 h-3" />
                      </span>
                    )}
                    {def.gender && (
                      <span
                        className={`absolute top-2 left-2 px-1.5 py-0.5 rounded-full text-[9px] font-extrabold uppercase tracking-wider ${
                          def.gender === 'cowo'
                            ? 'bg-sky-100 text-sky-800 border border-sky-200'
                            : 'bg-pink-100 text-pink-800 border border-pink-200'
                        }`}
                      >
                        {def.gender}
                      </span>
                    )}
                    <div className="py-2">
                      <AvatarFrame frameId={def.id} size={46}>
                        <div
                          className="w-[46px] h-[46px] rounded-full flex items-center justify-center text-white font-extrabold text-[15px] shadow-inner border border-white/70"
                          style={{
                            background: `linear-gradient(145deg, hsl(${getAvatarHue(user.id)} 65% 52%), hsl(${getAvatarHue(user.id)} 70% 34%))`,
                          }}
                        >
                          {getAvatarInitial(user.name, user.id)}
                        </div>
                      </AvatarFrame>
                    </div>
                    <div className="min-w-0 w-full">
                      <div className="text-[12px] font-extrabold text-[var(--ink)] truncate">{def.label}</div>
                      <div className="text-[10.5px] font-semibold text-[var(--mute)] truncate mt-0.5">
                        {isExclusiveOwned
                          ? t.settingsFrameSavedBadge
                          : !allowed
                            ? def.exclusiveRole === 'OWNER'
                              ? 'OWNER'
                              : 'KANAN/KIRI'
                            : lang === 'en'
                              ? def.subtitleEn
                              : def.subtitleId}
                      </div>
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* Chat Bubble Color Theme Picker */}
          {onChangeChatColorTheme && (
            <section className="xz-glass rounded-[28px] p-5 sm:p-6 flex flex-col gap-3.5">
              <div className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">
                <Palette className="w-4 h-4" />
                {lang === 'en' ? 'Chat Bubble Color Theme' : 'Warna Gelembung Chat'}
              </div>
              <p className="text-[12.5px] text-[var(--mute)] leading-relaxed">
                {lang === 'en'
                  ? 'Personalize your outgoing chat bubbles with your favorite gradient color.'
                  : 'Ganti warna gelembung pesan keluar agar tampilan obrolan tidak hanya hijau.'}
              </p>
              <div className="grid grid-cols-2 sm:grid-cols-4 gap-2.5">
                {CHAT_COLOR_THEMES.map((th) => {
                  const active = chatColorTheme === th.id;
                  return (
                    <button
                      key={th.id}
                      type="button"
                      onClick={() => onChangeChatColorTheme(th.id as ChatColorThemeId)}
                      className={`flex items-center gap-2.5 px-3 py-2.5 rounded-2xl border transition cursor-pointer ${
                        active
                          ? 'bg-[#ecfdf5] border-[#00684a] ring-2 ring-[#00684a]/25 shadow-sm'
                          : 'bg-white/75 hover:bg-white border-white'
                      }`}
                    >
                      <span
                        className="w-7 h-7 rounded-full shrink-0 border border-white shadow flex items-center justify-center text-white"
                        style={{ background: th.swatch }}
                      >
                        {active && <Check className="w-3.5 h-3.5" />}
                      </span>
                      <span className="text-[12.5px] font-extrabold text-[var(--ink)] truncate">{th.label}</span>
                    </button>
                  );
                })}
              </div>
            </section>
          )}

          {/* Custom Chat Wallpaper Section */}
          <section className="xz-glass rounded-[28px] p-5 sm:p-6 flex flex-col gap-3.5">
            <div className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">
              <ImagePlus className="w-4 h-4" />
              {t.settingsWallpaperSection}
            </div>
            <p className="text-[12.5px] text-[var(--mute)] leading-relaxed">{t.settingsWallpaperHint}</p>
            <div className="flex flex-col sm:flex-row gap-4 items-stretch sm:items-center">
              <div
                className="relative w-full sm:w-44 h-28 rounded-2xl overflow-hidden border border-white shadow-inner shrink-0"
                style={{
                  background: wallpaperUrl
                    ? `url(${wallpaperUrl}) center / cover no-repeat`
                    : 'linear-gradient(180deg, #0b5d47 0%, #22b7c4 62%, #b6e3ff 100%)',
                }}
              >
                {wallpaperUrl && (
                  <div
                    className="absolute inset-0 bg-[#041d17]"
                    style={{ opacity: Math.min(0.75, Math.max(0, wallpaperDim ?? 0.25)) }}
                  />
                )}
              </div>
              <div className="flex-1 flex flex-col gap-3">
                <div className="flex flex-wrap gap-2">
                  <input
                    ref={wallpaperInputRef}
                    type="file"
                    accept="image/*"
                    className="hidden"
                    onChange={(e) => {
                      const file = e.target.files?.[0];
                      e.target.value = '';
                      if (file && onSelectWallpaper) onSelectWallpaper(file);
                    }}
                  />
                  <button
                    type="button"
                    onClick={() => wallpaperInputRef.current?.click()}
                    className="xz-btn-primary px-4 min-h-[42px] rounded-2xl text-[13px] font-bold inline-flex items-center gap-2 cursor-pointer"
                  >
                    <ImagePlus className="w-4 h-4" />
                    {t.settingsWallpaperUpload}
                  </button>
                  {wallpaperUrl && onResetWallpaper && (
                    <button
                      type="button"
                      onClick={onResetWallpaper}
                      className="px-4 min-h-[42px] rounded-2xl bg-white/80 hover:bg-white text-[13px] font-bold text-[var(--ink-soft)] inline-flex items-center gap-2 cursor-pointer border border-white"
                    >
                      <RotateCcw className="w-4 h-4" />
                      {t.settingsWallpaperReset}
                    </button>
                  )}
                </div>
                {wallpaperUrl && onChangeWallpaperDim && (
                  <label className="grid gap-1 text-[12px] font-bold text-[var(--ink-soft)]">
                    <span>
                      {t.settingsWallpaperDim}: {Math.round((wallpaperDim ?? 0.25) * 100)}%
                    </span>
                    <input
                      type="range"
                      min={0}
                      max={75}
                      value={Math.round((wallpaperDim ?? 0.25) * 100)}
                      onChange={(e) => onChangeWallpaperDim(Number(e.target.value) / 100)}
                      className="accent-[#00684a] cursor-pointer"
                    />
                  </label>
                )}
              </div>
            </div>
          </section>

          {/* Language Switcher Section */}
          <section className="xz-glass rounded-[28px] p-5 sm:p-6 flex flex-col gap-3">
            <div className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">
              <Globe className="w-4 h-4" />
              {t.settingsLangSection}
            </div>
            <p className="text-[13px] text-[var(--mute)] leading-relaxed">{t.settingsLangHint}</p>
            <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
              {(
                [
                  ['id', t.settingsLangId, 'ID · Bahasa default Member'],
                  ['en', t.settingsLangEn, 'EN · Default for Core Team'],
                ] as const
              ).map(([code, label, desc]) => {
                const active = lang === code;
                return (
                  <button
                    key={code}
                    type="button"
                    aria-pressed={active}
                    onClick={() => onChangeLang(code)}
                    className={`rounded-2xl p-4 text-left border transition cursor-pointer ${
                      active
                        ? 'xz-btn-primary border-transparent'
                        : 'bg-white/75 hover:bg-white border-white text-[var(--ink)]'
                    }`}
                  >
                    <div className="text-[15px] font-extrabold">{label}</div>
                    <div className={`text-[12px] mt-0.5 ${active ? 'text-white/85' : 'text-[var(--mute)]'}`}>
                      {desc}
                    </div>
                  </button>
                );
              })}
            </div>
          </section>

          {/* AI & Composer Section */}
          <section className="xz-glass rounded-[28px] p-5 sm:p-6 flex flex-col gap-3.5">
            <div className="text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">
              {t.settingsAiSection}
            </div>
            <label className="grid gap-1.5 text-[13px] font-bold text-[var(--ink-soft)]">
              {t.settingsAiModel}
              <select
                value={model}
                onChange={(e) => setModel(e.target.value as AiModelId)}
                className="xz-field min-h-[48px] rounded-2xl px-4 text-[14.5px] font-semibold cursor-pointer"
              >
                {AI_MODELS.map((m) => (
                  <option key={m.id} value={m.id}>
                    {m.label} — {m.desc}
                  </option>
                ))}
              </select>
            </label>

            <label className="flex items-center gap-3 text-[14px] font-semibold text-[var(--ink)] cursor-pointer select-none pt-1">
              <input
                type="checkbox"
                checked={enter}
                onChange={(e) => setEnter(e.target.checked)}
                className="w-4.5 h-4.5 accent-[#00684a]"
              />
              {t.settingsEnterToSend}
            </label>
          </section>

          {/* Encryption & Official WhatsApp Channel */}
          <section className="xz-glass rounded-[28px] p-5 sm:p-6 flex flex-col gap-4">
            <div className="flex items-center gap-2 text-[12px] font-extrabold uppercase tracking-[0.1em] text-[var(--brand)]">
              <ShieldCheck className="w-4 h-4" />
              {t.settingsSecuritySection}
            </div>
            <div className="rounded-2xl bg-[#00684a]/10 border border-[#00684a]/20 p-4 text-[13px] font-medium text-[#043628] leading-relaxed">
              <div className="font-extrabold mb-1">{t.settingsVaultActive}</div>
              {t.settingsSecurityDesc}
            </div>

            <div className="-mx-3">
              <WhatsAppChannelCard
                variant="sidebar"
                href={whatsappUrl || WHATSAPP_CHANNEL_URL}
                title={t.waLoginTitle}
                subtitle={t.waLoginSub}
                actionLabel={t.waLoginBtn}
              />
            </div>

            {onLogout && (
              <button
                type="button"
                onClick={() => {
                  onClose();
                  onLogout();
                }}
                className="min-h-[48px] rounded-2xl bg-[#ffe3e8] hover:bg-[#fecdd3] text-[#9f1239] text-[14px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
              >
                <LogOut className="w-4 h-4" />
                {t.logoutBtn}
              </button>
            )}
          </section>
        </div>
      </div>
    </div>
  );
}

/* Poll Creator Dialog */
export function PollDialog({
  open,
  onClose,
  onSubmit,
}: {
  open: boolean;
  onClose: () => void;
  onSubmit: (question: string, opts: string[], multi: boolean) => void;
}) {
  const [question, setQuestion] = useState('');
  const [opts, setOpts] = useState(['', '']);
  const [multi, setMulti] = useState(true);

  useEffect(() => {
    if (open) {
      setQuestion('');
      setOpts(['', '']);
      setMulti(true);
    }
  }, [open]);

  if (!open) return null;

  const updateOpt = (idx: number, val: string) => {
    const next = [...opts];
    next[idx] = val;
    setOpts(next);
  };

  return (
    <ModalShell title="Buat Polling" onClose={onClose}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const cleanedOpts = opts.map((o) => o.trim().slice(0, 80)).filter(Boolean);
          const q = question.trim().slice(0, 200);
          if (!q || cleanedOpts.length < 2) return;
          onSubmit(q, cleanedOpts, multi);
          onClose();
        }}
        className="grid gap-3"
      >
        <input
          autoFocus
          value={question}
          onChange={(e) => setQuestion(e.target.value)}
          maxLength={200}
          placeholder="Ajukan pertanyaan polling…"
          className="xz-field min-h-[46px] rounded-2xl px-4 text-[14px]"
        />
        <div className="grid gap-2">
          {opts.map((o, i) => (
            <input
              key={i}
              value={o}
              onChange={(e) => updateOpt(i, e.target.value)}
              maxLength={80}
              placeholder={`Opsi ${i + 1}`}
              className="xz-field min-h-[42px] rounded-xl px-3.5 text-[14px]"
            />
          ))}
          {opts.length < 6 && (
            <button
              type="button"
              onClick={() => setOpts([...opts, ''])}
              className="inline-flex items-center justify-center gap-1.5 min-h-[38px] rounded-xl bg-white/60 hover:bg-white text-[12.5px] font-bold text-[var(--brand)] cursor-pointer"
            >
              <Plus className="w-3.5 h-3.5" />
              Tambah opsi
            </button>
          )}
        </div>
        <label className="flex items-center gap-2.5 text-[13px] font-semibold cursor-pointer">
          <input
            type="checkbox"
            checked={multi}
            onChange={(e) => setMulti(e.target.checked)}
            className="w-4 h-4 accent-[#00684a]"
          />
          Izinkan banyak jawaban
        </label>
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onClose}
            className="min-h-[42px] px-4 rounded-xl bg-white/75 text-[13px] font-bold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            disabled={!question.trim() || opts.filter((o) => o.trim()).length < 2}
            className="xz-btn-primary min-h-[42px] px-5 rounded-xl text-[13px] font-bold cursor-pointer"
          >
            Kirim Polling
          </button>
        </div>
      </form>
    </ModalShell>
  );
}

/* Share Contact Dialog */
export function ShareContactDialog({
  open,
  contacts,
  excludeId,
  onClose,
  onSelect,
}: {
  open: boolean;
  contacts: SavedContact[];
  excludeId: string;
  onClose: () => void;
  onSelect: (contactId: string) => void;
}) {
  if (!open) return null;
  const available = contacts.filter((c) => c.contactId !== BOT_ID && c.contactId !== excludeId);
  return (
    <ModalShell title="Bagikan Kontak ID" onClose={onClose}>
      {available.length === 0 ? (
        <p className="text-[13px] text-[var(--mute)] py-4 text-center">
          Belum ada kontak tersimpan lain untuk dibagikan.
        </p>
      ) : (
        <div className="grid gap-2">
          {available.map((c) => (
            <button
              key={c.contactId}
              type="button"
              onClick={() => {
                onSelect(c.contactId);
                onClose();
              }}
              className="w-full rounded-2xl bg-white/75 hover:bg-white border border-white px-4 py-3 text-left flex items-center justify-between cursor-pointer"
            >
              <span className="font-bold text-[14px]">{c.alias || `ID ${c.contactId}`}</span>
              <span className="font-mono-id text-[12px] text-[var(--mute)]">ID {c.contactId}</span>
            </button>
          ))}
        </div>
      )}
    </ModalShell>
  );
}

/* Confirm Danger Action Dialog */
export function ConfirmDialog({
  open,
  title,
  message,
  confirmLabel,
  onCancel,
  onConfirm,
}: {
  open: boolean;
  title: string;
  message: string;
  confirmLabel: string;
  onCancel: () => void;
  onConfirm: () => void;
}) {
  if (!open) return null;
  return (
    <ModalShell title={title} onClose={onCancel}>
      <p className="text-[13.5px] text-[var(--mute)] leading-relaxed">{message}</p>
      <div className="flex justify-end gap-2">
        <button
          type="button"
          onClick={onCancel}
          className="min-h-[42px] px-4 rounded-xl bg-white/75 text-[13px] font-bold cursor-pointer"
        >
          Batal
        </button>
        <button
          type="button"
          onClick={() => {
            onConfirm();
            onCancel();
          }}
          className="min-h-[42px] px-5 rounded-xl bg-gradient-to-b from-[#e03b58] to-[#b81834] text-white text-[13px] font-bold shadow cursor-pointer"
        >
          {confirmLabel}
        </button>
      </div>
    </ModalShell>
  );
}

/* Edit Text Message Dialog */
export function EditMessageDialog({
  open,
  initialText,
  onCancel,
  onSave,
}: {
  open: boolean;
  initialText: string;
  onCancel: () => void;
  onSave: (nextText: string) => void;
}) {
  const [val, setVal] = useState(initialText);
  useEffect(() => {
    setVal(initialText);
  }, [initialText, open]);
  if (!open) return null;
  return (
    <ModalShell title="Edit Pesan" onClose={onCancel}>
      <form
        onSubmit={(e) => {
          e.preventDefault();
          const cleaned = val.trim().slice(0, 4000);
          if (!cleaned) return;
          onSave(cleaned);
          onCancel();
        }}
        className="grid gap-3"
      >
        <textarea
          autoFocus
          rows={3}
          maxLength={4000}
          value={val}
          onChange={(e) => setVal(e.target.value)}
          className="xz-field rounded-2xl px-4 py-3 text-[14.5px] resize-none"
        />
        <div className="flex justify-end gap-2">
          <button
            type="button"
            onClick={onCancel}
            className="min-h-[42px] px-4 rounded-xl bg-white/75 text-[13px] font-bold cursor-pointer"
          >
            Batal
          </button>
          <button
            type="submit"
            className="xz-btn-primary min-h-[42px] px-5 rounded-xl text-[13px] font-bold cursor-pointer"
          >
            Simpan
          </button>
        </div>
      </form>
    </ModalShell>
  );
}
