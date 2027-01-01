import { useCallback, useEffect, useState } from 'react';
import {
  Ban,
  Check,
  CheckCircle2,
  Copy,
  Crown,
  Eye,
  EyeOff,
  RefreshCw,
  ShieldCheck,
  UserPlus,
  Users,
  Wrench,
  X,
} from 'lucide-react';
import type { AppLang, MaintenanceInfo, TeamMemberSummary, UserProfile } from '../types/xzchat';
import { getAvatarHue, getAvatarInitial } from '../utils/chatLogic';
import { apiFetch, ApiError } from '../utils/api';
import { RoleInlineLabel } from './BrandMark';

interface XPanelDialogProps {
  open: boolean;
  user: UserProfile;
  lang: AppLang;
  onClose: () => void;
  onToast: (msg: string) => void;
}

interface BannedEntry {
  id: string;
  username: string;
  displayName: string;
  role: string;
  roleLabel: string;
  banUntil: number;
  banReason: string;
  bannedBy: string;
}

function formatBanDuration(banUntil?: number | null): string {
  if (!banUntil) return '';
  if (banUntil === -1) return 'Permanen';
  return `s.d. ${new Date(banUntil).toLocaleString('id-ID', { dateStyle: 'medium', timeStyle: 'short' })}`;
}

export function XPanelDialog({ open, user, lang, onClose, onToast }: XPanelDialogProps) {
  const isOwner = user.role === 'OWNER';
  const isTeam = isOwner || user.role === 'TANGAN_KANAN' || user.role === 'TANGAN_KIRI';

  const [tab, setTab] = useState<'create' | 'ban' | 'users' | 'maintenance'>('create');

  // Create Account State (Available to OWNER, TANGAN_KANAN, TANGAN_KIRI)
  const [username, setUsername] = useState('');
  const [password, setPassword] = useState('');
  const [displayName, setDisplayName] = useState('');
  const [showPw, setShowPw] = useState(false);
  const [creating, setCreating] = useState(false);
  const [error, setError] = useState('');
  const [createdMember, setCreatedMember] = useState<TeamMemberSummary | null>(null);
  const [copiedKey, setCopiedKey] = useState('');

  // Owner-only Ban / Unban State
  const [banTargetId, setBanTargetId] = useState('');
  const [banValue, setBanValue] = useState('1');
  const [banUnit, setBanUnit] = useState<'day' | 'week' | 'month' | 'permanent'>('day');
  const [banReason, setBanReason] = useState('');
  const [banBusy, setBanBusy] = useState(false);
  const [unbanInput, setUnbanInput] = useState('');
  const [unbanBusy, setUnbanBusy] = useState(false);
  const [bans, setBans] = useState<BannedEntry[]>([]);

  // Directory State (Owner-only tab)
  const [members, setMembers] = useState<TeamMemberSummary[]>([]);
  const [total, setTotal] = useState(0);
  const [loadingMembers, setLoadingMembers] = useState(false);

  // Maintenance State (Owner-only tab)
  const [maintenance, setMaintenance] = useState<MaintenanceInfo | null>(null);
  const [maintenanceMsg, setMaintenanceMsg] = useState('');
  const [maintenanceBusy, setMaintenanceBusy] = useState(false);

  const loadOwnerData = useCallback(async () => {
    if (!isOwner) return;
    setLoadingMembers(true);
    try {
      const [mRes, bRes, mtRes] = await Promise.all([
        apiFetch<{ ok: boolean; total: number; members: TeamMemberSummary[] }>('/api/team/members'),
        apiFetch<{ ok: boolean; bans: BannedEntry[] }>('/api/owner/bans'),
        apiFetch<MaintenanceInfo>('/api/maintenance/status', { cache: 'no-store' }),
      ]);
      setMembers(Array.isArray(mRes.members) ? mRes.members : []);
      setTotal(typeof mRes.total === 'number' ? mRes.total : mRes.members?.length || 0);
      setBans(Array.isArray(bRes.bans) ? bRes.bans : []);
      setMaintenance(mtRes);
      setMaintenanceMsg(mtRes.message || '');
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Gagal memuat data X Panel.');
    } finally {
      setLoadingMembers(false);
    }
  }, [isOwner, onToast]);

  const handleToggleMaintenance = async (nextEnabled: boolean) => {
    if (!isOwner) return;
    setMaintenanceBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; maintenance: MaintenanceInfo }>(
        '/api/owner/maintenance',
        {
          method: 'POST',
          body: JSON.stringify({
            enabled: nextEnabled,
            message: maintenanceMsg.trim(),
          }),
        }
      );
      setMaintenance(res.maintenance);
      setMaintenanceMsg(res.maintenance.message || '');
      onToast(
        res.maintenance.enabled
          ? 'Mode Maintenance DIAKTIFKAN. Semua member dikunci sementara.'
          : 'Mode Maintenance DIMATIKAN. XZChat kembali normal untuk semua pengguna.'
      );
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Gagal mengubah status maintenance.');
    } finally {
      setMaintenanceBusy(false);
    }
  };

  useEffect(() => {
    if (open && isTeam) {
      setTab('create');
      setError('');
      setCreatedMember(null);
      setUsername('');
      setPassword('');
      setDisplayName('');
      setShowPw(false);
      if (isOwner) void loadOwnerData();
    }
  }, [open, isTeam, isOwner, loadOwnerData]);

  if (!open || !isTeam) return null;

  const copyText = async (value: string, key: string, toastMsg: string) => {
    try {
      await navigator.clipboard.writeText(value);
      setCopiedKey(key);
      window.setTimeout(() => setCopiedKey((prev) => (prev === key ? '' : prev)), 1800);
      onToast(toastMsg);
    } catch {
      onToast(value);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    setError('');
    const cleanUser = username.trim();
    if (cleanUser.length < 2) {
      setError('Username wajib diisi (minimal 2 karakter).');
      return;
    }
    if (password.length < 6) {
      setError('Kata sandi wajib diisi (minimal 6 karakter).');
      return;
    }
    setCreating(true);
    try {
      const res = await apiFetch<{ ok: boolean; member: TeamMemberSummary }>('/api/team/create-member', {
        method: 'POST',
        body: JSON.stringify({
          username: cleanUser,
          password,
          ...(displayName.trim() ? { displayName: displayName.trim() } : {}),
        }),
      });
      setCreatedMember(res.member);
      setUsername('');
      setPassword('');
      setDisplayName('');
      setShowPw(false);
      onToast(`Akun ID ${res.member.id} dibuat & otomatis masuk XZ OFFICIAL.`);
      if (isOwner) void loadOwnerData();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat akun pengguna.');
    } finally {
      setCreating(false);
    }
  };

  const handleBan = async (e: React.FormEvent) => {
    e.preventDefault();
    if (!isOwner) return;
    const target = banTargetId.replace(/\s+/g, '');
    if (!target) {
      onToast('Masukkan ID target yang ingin diban.');
      return;
    }
    if (target === user.id) {
      onToast('Owner tidak dapat memban dirinya sendiri.');
      return;
    }
    setBanBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; banned: { id: string; banUntil: number } }>('/api/owner/ban', {
        method: 'POST',
        body: JSON.stringify({
          targetId: target,
          durationUnit: banUnit,
          durationValue: banUnit === 'permanent' ? 1 : Math.max(1, Number(banValue) || 1),
          reason: banReason.trim(),
        }),
      });
      onToast(`ID ${res.banned.id} berhasil diban (${formatBanDuration(res.banned.banUntil)}).`);
      setBanTargetId('');
      setBanReason('');
      void loadOwnerData();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Gagal memban akun.');
    } finally {
      setBanBusy(false);
    }
  };

  const handleUnban = async (targetRaw: string) => {
    if (!isOwner) return;
    const cleaned = targetRaw.trim();
    if (!cleaned) {
      onToast('Masukkan ID target atau ketik ALL untuk unban semua.');
      return;
    }
    setUnbanBusy(true);
    try {
      const res = await apiFetch<{ ok: boolean; count: number; unbannedIds: string[] }>('/api/owner/unban', {
        method: 'POST',
        body: JSON.stringify({ target: cleaned }),
      });
      if (cleaned.toUpperCase() === 'ALL') {
        onToast(`Semua ban dibuka (${res.count} akun di-unban).`);
      } else {
        onToast(res.count > 0 ? `Unban berhasil: ${res.unbannedIds.join(', ')}` : 'Tidak ada akun terban pada ID tersebut.');
      }
      setUnbanInput('');
      void loadOwnerData();
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Gagal unban akun.');
    } finally {
      setUnbanBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-[#01241c]/65 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label="X Panel"
        onClick={(e) => e.stopPropagation()}
        className="xz-glass w-full sm:max-w-[580px] rounded-t-[28px] sm:rounded-[30px] p-5 sm:p-6 flex flex-col gap-4 max-h-[92dvh] overflow-y-auto xz-scroll"
      >
        {/* Header */}
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span
              className={`w-10 h-10 rounded-2xl text-white flex items-center justify-center shadow-sm shrink-0 ${
                isOwner
                  ? 'bg-gradient-to-br from-amber-500 via-yellow-500 to-amber-700'
                  : 'bg-gradient-to-br from-[#0284c7] to-[#00543c]'
              }`}
            >
              {isOwner ? <Crown className="w-5 h-5" /> : <ShieldCheck className="w-5 h-5" />}
            </span>
            <div className="min-w-0">
              <h3 className="text-[19px] font-extrabold text-[var(--ink)] tracking-tight truncate">
                {isOwner ? 'X Panel — Owner Control' : 'X Panel — Buat Akun'}
              </h3>
              <p className="text-[11.5px] font-semibold text-[var(--mute)] truncate">
                {isOwner
                  ? 'Konsol Kekuasaan Lengkap Owner · Buat Akun, Ban/Unban & Direktori'
                  : 'Panel Khusus Tangan Kanan & Kiri · Hanya Buat Akun Member Baru'}
              </p>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={lang === 'en' ? 'Close X Panel' : 'Tutup X Panel'}
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Owner-ONLY Tabs (Tangan Kanan / Kiri strictly see Create Account only!) */}
        {isOwner && (
          <div className="grid grid-cols-2 sm:grid-cols-4 gap-1.5 bg-white/60 p-1 rounded-2xl border border-white">
            {(
              [
                ['create', 'Buat Akun', UserPlus],
                ['ban', `Ban (${bans.length})`, Ban],
                ['users', `User (${total})`, Users],
                ['maintenance', maintenance?.enabled ? 'Maint. ON' : 'Maintenance', Wrench],
              ] as const
            ).map(([k, label, Icon]) => (
              <button
                key={k}
                type="button"
                onClick={() => setTab(k)}
                className={`min-h-[38px] rounded-xl text-[11.5px] font-extrabold inline-flex items-center justify-center gap-1.5 transition cursor-pointer px-2 ${
                  tab === k
                    ? k === 'maintenance' && maintenance?.enabled
                      ? 'bg-amber-600 text-white shadow-sm'
                      : 'bg-[#00684a] text-white shadow-sm'
                    : k === 'maintenance' && maintenance?.enabled
                      ? 'bg-amber-100 text-amber-800 hover:bg-amber-200'
                      : 'text-[var(--ink-soft)] hover:bg-white/80'
                }`}
              >
                <Icon className="w-3.5 h-3.5 shrink-0" />
                <span className="truncate">{label}</span>
              </button>
            ))}
          </div>
        )}

        {/* TAB 4: OWNER-ONLY MAINTENANCE CONTROL */}
        {isOwner && tab === 'maintenance' && (
          <div className="flex flex-col gap-3.5">
            <div
              className={`rounded-2xl border p-4 flex flex-col gap-3 ${
                maintenance?.enabled
                  ? 'bg-amber-50 border-amber-300'
                  : 'bg-white/80 border-white'
              }`}
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2 text-[13.5px] font-extrabold text-[var(--ink)]">
                  <Wrench
                    className={`w-4.5 h-4.5 ${
                      maintenance?.enabled ? 'text-amber-600' : 'text-[#00684a]'
                    }`}
                  />
                  <span>Mode Maintenance XZChat</span>
                </div>
                <span
                  className={`text-[10.5px] font-extrabold uppercase tracking-wider px-2.5 py-1 rounded-full ${
                    maintenance?.enabled
                      ? 'bg-amber-500 text-white'
                      : 'bg-emerald-100 text-emerald-800'
                  }`}
                >
                  {maintenance?.enabled ? 'AKTIF' : 'NONAKTIF'}
                </span>
              </div>

              <p className="text-[12px] text-[var(--ink-soft)] leading-relaxed">
                Saat <b>Maintenance AKTIF</b>, seluruh pengguna Member tidak dapat mengakses chat, panggilan, story, maupun AI dan otomatis diarahkan ke layar <b>MAINTENANCE</b>. Owner, Tangan Kanan, dan Tangan Kiri tetap bisa masuk melalui Portal Tim.
              </p>

              <div>
                <label className="block text-[10.5px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)] mb-1">
                  Pesan Maintenance
                </label>
                <textarea
                  rows={2}
                  maxLength={220}
                  value={maintenanceMsg}
                  onChange={(e) => setMaintenanceMsg(e.target.value)}
                  placeholder="System sedang maintenance. Tunggu info di saluran WhatsApp resmi."
                  className="xz-field w-full rounded-xl px-3.5 py-2.5 text-[13px] font-semibold resize-none"
                />
              </div>

              {maintenance?.updatedAt && (
                <div className="text-[11px] font-semibold text-[var(--mute)]">
                  Diperbarui:{' '}
                  {new Date(maintenance.updatedAt).toLocaleString('id-ID', {
                    dateStyle: 'medium',
                    timeStyle: 'short',
                  })}
                </div>
              )}

              <button
                type="button"
                disabled={maintenanceBusy}
                onClick={() => void handleToggleMaintenance(!maintenance?.enabled)}
                className={`min-h-[46px] rounded-xl text-[13.5px] font-extrabold inline-flex items-center justify-center gap-2 shadow-sm transition cursor-pointer disabled:opacity-60 ${
                  maintenance?.enabled
                    ? 'bg-emerald-600 hover:bg-emerald-700 text-white'
                    : 'bg-amber-600 hover:bg-amber-700 text-white'
                }`}
              >
                <Wrench className="w-4 h-4" />
                <span>
                  {maintenanceBusy
                    ? 'Menyimpan…'
                    : maintenance?.enabled
                      ? 'Matikan Maintenance (Buka Akses)'
                      : 'Aktifkan Maintenance (Kunci Semua)'}
                </span>
              </button>
            </div>
          </div>
        )}

        {/* TAB 1: Create Member Account (Owner + Tangan Kanan/Kiri) */}
        {(!isOwner || tab === 'create') && (
          <>
            <form
              onSubmit={(e) => void handleCreate(e)}
              className="rounded-2xl bg-white/75 border border-white p-4 flex flex-col gap-3 shadow-xs"
            >
              <div className="flex items-center gap-2 text-[13px] font-extrabold text-[var(--ink)]">
                <UserPlus className="w-4 h-4 text-[#00684a]" />
                <span>Buat Akun User / Member Baru</span>
              </div>

              <div className="grid gap-2.5">
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)] mb-1">
                    Username (Wajib)
                  </label>
                  <input
                    value={username}
                    onChange={(e) => {
                      setUsername(e.target.value);
                      setError('');
                    }}
                    maxLength={24}
                    required
                    autoComplete="off"
                    placeholder="cth: member_alpha"
                    className="xz-field w-full min-h-[44px] rounded-xl px-3.5 text-[14px] font-semibold"
                  />
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)] mb-1">
                    Kata Sandi / PW (Wajib, min. 6)
                  </label>
                  <div className="relative">
                    <input
                      type={showPw ? 'text' : 'password'}
                      value={password}
                      onChange={(e) => {
                        setPassword(e.target.value);
                        setError('');
                      }}
                      required
                      minLength={6}
                      autoComplete="new-password"
                      placeholder="Minimal 6 karakter"
                      className="xz-field w-full min-h-[44px] rounded-xl pl-3.5 pr-11 text-[14px] font-semibold"
                    />
                    <button
                      type="button"
                      onClick={() => setShowPw((s) => !s)}
                      aria-label={showPw ? 'Sembunyikan' : 'Lihat'}
                      className="absolute right-2 top-1/2 -translate-y-1/2 w-8 h-8 rounded-lg hover:bg-black/5 flex items-center justify-center text-[var(--mute)] cursor-pointer"
                    >
                      {showPw ? <EyeOff className="w-4 h-4" /> : <Eye className="w-4 h-4" />}
                    </button>
                  </div>
                </div>
                <div>
                  <label className="block text-[11px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)] mb-1">
                    Nama Tampilan (Opsional)
                  </label>
                  <input
                    value={displayName}
                    onChange={(e) => setDisplayName(e.target.value)}
                    maxLength={32}
                    autoComplete="off"
                    placeholder="Kosongkan untuk pakai username"
                    className="xz-field w-full min-h-[42px] rounded-xl px-3.5 text-[13.5px] font-semibold"
                  />
                </div>
              </div>

              <p className="text-[11.5px] font-medium text-[#065f46] bg-[#ecfdf5] border border-[#10b981]/25 rounded-xl px-3 py-2">
                Akun baru otomatis langsung bergabung ke grup global <b>XZ OFFICIAL</b> (hanya baca).
              </p>

              {error && (
                <p role="alert" className="rounded-xl bg-[#ffe3e8] px-3.5 py-2 text-[12.5px] font-bold text-[#96102b]">
                  {error}
                </p>
              )}

              <button
                type="submit"
                disabled={creating || username.trim().length < 2 || password.length < 6}
                className="xz-btn-primary min-h-[44px] rounded-xl text-[13.5px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <UserPlus className="w-4 h-4" />
                {creating ? 'Membuat akun…' : 'Buat Akun Member'}
              </button>
            </form>

            {createdMember && (
              <div className="rounded-2xl bg-[#ecfdf5] border border-[#10b981]/45 p-3.5 flex flex-col gap-2">
                <div className="flex items-center justify-between gap-2">
                  <div className="text-[12px] font-extrabold uppercase tracking-wider text-[#047857]">
                    Akun Berhasil Dibuat
                  </div>
                  <button
                    type="button"
                    onClick={() =>
                      void copyText(
                        `ID: ${createdMember.id}\nUsername: ${createdMember.username}`,
                        'created',
                        'ID & Username disalin!'
                      )
                    }
                    className="inline-flex items-center gap-1 rounded-full bg-white border border-[#10b981]/35 px-3 py-1 text-[11.5px] font-bold text-[#065f46] cursor-pointer"
                  >
                    {copiedKey === 'created' ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                    Salin
                  </button>
                </div>
                <div className="grid grid-cols-2 gap-2 text-[12.5px]">
                  <div className="rounded-xl bg-white/85 px-3 py-2">
                    <div className="text-[10.5px] font-bold text-[var(--mute)]">ID</div>
                    <div className="font-mono-id font-extrabold text-[var(--ink)]">{createdMember.id}</div>
                  </div>
                  <div className="rounded-xl bg-white/85 px-3 py-2 min-w-0">
                    <div className="text-[10.5px] font-bold text-[var(--mute)]">Username</div>
                    <div className="font-extrabold text-[var(--ink)] truncate">{createdMember.username}</div>
                  </div>
                </div>
              </div>
            )}
          </>
        )}

        {/* TAB 2: OWNER-ONLY BAN / UNBAN */}
        {isOwner && tab === 'ban' && (
          <div className="flex flex-col gap-3.5">
            {/* Ban Form */}
            <form
              onSubmit={(e) => void handleBan(e)}
              className="rounded-2xl bg-rose-50/90 border border-rose-200 p-4 flex flex-col gap-3"
            >
              <div className="flex items-center gap-2 text-[13px] font-extrabold text-rose-900">
                <Ban className="w-4 h-4 text-rose-600" />
                <span>Ban Akun (Member / Tangan Kanan / Tangan Kiri)</span>
              </div>
              <p className="text-[11.5px] text-rose-800/85">
                Owner kebal dan tidak dapat memban dirinya sendiri.
              </p>

              <div className="grid grid-cols-1 sm:grid-cols-2 gap-2.5">
                <div>
                  <label className="block text-[10.5px] font-extrabold uppercase tracking-wider text-rose-900 mb-1">
                    ID Target
                  </label>
                  <input
                    value={banTargetId}
                    onChange={(e) => setBanTargetId(e.target.value.replace(/\D/g, ''))}
                    placeholder="Masukkan ID…"
                    inputMode="numeric"
                    className="xz-field w-full min-h-[42px] rounded-xl px-3 font-mono-id text-[14px] font-bold"
                  />
                </div>
                <div className="flex gap-2">
                  {banUnit !== 'permanent' && (
                    <div className="w-20">
                      <label className="block text-[10.5px] font-extrabold uppercase tracking-wider text-rose-900 mb-1">
                        Jumlah
                      </label>
                      <input
                        type="number"
                        min={1}
                        max={365}
                        value={banValue}
                        onChange={(e) => setBanValue(e.target.value)}
                        className="xz-field w-full min-h-[42px] rounded-xl px-2.5 font-mono-id text-[14px] font-bold"
                      />
                    </div>
                  )}
                  <div className="flex-1">
                    <label className="block text-[10.5px] font-extrabold uppercase tracking-wider text-rose-900 mb-1">
                      Durasi
                    </label>
                    <select
                      value={banUnit}
                      onChange={(e) => setBanUnit(e.target.value as 'day' | 'week' | 'month' | 'permanent')}
                      className="xz-field w-full min-h-[42px] rounded-xl px-2.5 text-[13px] font-bold cursor-pointer"
                    >
                      <option value="day">Hari</option>
                      <option value="week">Minggu</option>
                      <option value="month">Bulan</option>
                      <option value="permanent">Permanen</option>
                    </select>
                  </div>
                </div>
              </div>

              <input
                value={banReason}
                onChange={(e) => setBanReason(e.target.value)}
                maxLength={160}
                placeholder="Alasan ban (opsional)…"
                className="xz-field w-full min-h-[40px] rounded-xl px-3 text-[13px]"
              />

              <button
                type="submit"
                disabled={banBusy || !banTargetId.trim()}
                className="min-h-[42px] rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[13px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer disabled:opacity-50"
              >
                <Ban className="w-4 h-4" />
                {banBusy ? 'Memproses Ban…' : 'Terapkan Ban Sekarang'}
              </button>
            </form>

            {/* Unban Form (1 / multiple / ALL) */}
            <div className="rounded-2xl bg-emerald-50/90 border border-emerald-200 p-4 flex flex-col gap-2.5">
              <div className="flex items-center gap-2 text-[13px] font-extrabold text-emerald-900">
                <CheckCircle2 className="w-4 h-4 text-emerald-600" />
                <span>Unban Akun (1 ID / Beberapa ID / ALL)</span>
              </div>
              <div className="flex gap-2">
                <input
                  value={unbanInput}
                  onChange={(e) => setUnbanInput(e.target.value)}
                  placeholder="cth: 123456, 654321 atau ALL"
                  className="xz-field flex-1 min-h-[42px] rounded-xl px-3 font-mono-id text-[13.5px] font-bold"
                />
                <button
                  type="button"
                  disabled={unbanBusy || !unbanInput.trim()}
                  onClick={() => void handleUnban(unbanInput)}
                  className="xz-btn-primary px-4 rounded-xl text-[12.5px] font-extrabold cursor-pointer disabled:opacity-50 shrink-0"
                >
                  Unban
                </button>
                <button
                  type="button"
                  disabled={unbanBusy || bans.length === 0}
                  onClick={() => void handleUnban('ALL')}
                  className="px-3.5 rounded-xl bg-slate-900 hover:bg-slate-800 text-white text-[12px] font-extrabold cursor-pointer disabled:opacity-45 shrink-0"
                >
                  ALL
                </button>
              </div>
            </div>

            {/* Active Bans List */}
            <div className="flex flex-col gap-1.5">
              <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)] px-1">
                Daftar Akun Sedang Diban ({bans.length})
              </div>
              <div className="max-h-[190px] overflow-y-auto xz-scroll rounded-2xl bg-white/65 border border-white p-2 grid gap-1.5">
                {bans.length === 0 ? (
                  <div className="py-4 text-center text-[12.5px] font-semibold text-[var(--mute)]">
                    Tidak ada akun yang sedang diban.
                  </div>
                ) : (
                  bans.map((b) => (
                    <div
                      key={b.id}
                      className="rounded-xl bg-white/90 border border-rose-200/80 px-3 py-2 flex items-center gap-2.5"
                    >
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1.5">
                          <span className="font-extrabold text-[13px] text-[var(--ink)] truncate">{b.username}</span>
                          <span className="font-mono-id text-[11px] font-bold text-rose-700">ID {b.id}</span>
                        </div>
                        <div className="text-[11px] text-rose-700 font-semibold truncate">
                          {formatBanDuration(b.banUntil)}
                          {b.banReason ? ` · ${b.banReason}` : ''}
                        </div>
                      </div>
                      <button
                        type="button"
                        onClick={() => void handleUnban(b.id)}
                        className="px-3 py-1.5 rounded-lg bg-emerald-600 hover:bg-emerald-700 text-white text-[11.5px] font-bold cursor-pointer shrink-0"
                      >
                        Unban
                      </button>
                    </div>
                  ))
                )}
              </div>
            </div>
          </div>
        )}

        {/* TAB 3: OWNER-ONLY FULL DIRECTORY */}
        {isOwner && tab === 'users' && (
          <div className="flex flex-col gap-2">
            <div className="flex items-center justify-between px-1">
              <div className="flex items-center gap-1.5 text-[12px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)]">
                <Users className="w-3.5 h-3.5" />
                <span>Semua Pengguna ({total})</span>
              </div>
              <button
                type="button"
                onClick={() => void loadOwnerData()}
                disabled={loadingMembers}
                className="inline-flex items-center gap-1 text-[11.5px] font-bold text-[#00684a] hover:underline cursor-pointer disabled:opacity-50"
              >
                <RefreshCw className={`w-3.5 h-3.5 ${loadingMembers ? 'animate-spin' : ''}`} />
                Muat ulang
              </button>
            </div>
            <div className="max-h-[340px] overflow-y-auto xz-scroll rounded-2xl bg-white/65 border border-white p-2 grid gap-1.5">
              {loadingMembers && members.length === 0 ? (
                <div className="py-6 text-center text-[12.5px] font-semibold text-[var(--mute)]">
                  Memuat daftar pengguna…
                </div>
              ) : (
                members.map((m) => (
                  <div
                    key={m.id}
                    className={`rounded-xl border px-3 py-2 flex items-center gap-2.5 ${
                      m.isBanned ? 'bg-rose-50/90 border-rose-200' : 'bg-white/90 border-white'
                    }`}
                  >
                    <div
                      className="w-8 h-8 rounded-full flex items-center justify-center font-extrabold text-white text-[12px] shrink-0"
                      style={{
                        background: `linear-gradient(145deg, hsl(${getAvatarHue(m.id)} 65% 52%), hsl(${getAvatarHue(m.id)} 70% 34%))`,
                      }}
                    >
                      {getAvatarInitial(m.displayName || m.username, m.id)}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center gap-1.5 flex-wrap">
                        <span className="font-extrabold text-[13px] text-[var(--ink)] truncate">{m.username}</span>
                        <RoleInlineLabel id={m.id} role={m.role} />
                        {m.isBanned && (
                          <span className="px-1.5 py-0.5 rounded-md bg-rose-600 text-white text-[9.5px] font-extrabold">
                            TERBAN
                          </span>
                        )}
                      </div>
                      <div className="text-[11px] font-mono-id text-[var(--mute)]">
                        ID {m.id}
                        {m.isBanned ? ` · ${formatBanDuration(m.banUntil)}` : ''}
                      </div>
                    </div>
                    <div className="flex items-center gap-1 shrink-0">
                      {m.id !== user.id && m.role !== 'OWNER' && (
                        m.isBanned ? (
                          <button
                            type="button"
                            onClick={() => void handleUnban(m.id)}
                            className="px-2.5 py-1 rounded-lg bg-emerald-600 text-white text-[11px] font-bold cursor-pointer"
                          >
                            Unban
                          </button>
                        ) : (
                          <button
                            type="button"
                            onClick={() => {
                              setBanTargetId(m.id);
                              setTab('ban');
                            }}
                            className="px-2.5 py-1 rounded-lg bg-rose-100 hover:bg-rose-200 text-rose-700 text-[11px] font-bold cursor-pointer"
                          >
                            Ban
                          </button>
                        )
                      )}
                      <button
                        type="button"
                        onClick={() => void copyText(m.id, `id_${m.id}`, `ID ${m.id} disalin!`)}
                        aria-label={`Copy ID ${m.id}`}
                        className="w-8 h-8 rounded-lg bg-[#ecfdf5] hover:bg-[#d1fae5] text-[#047857] flex items-center justify-center cursor-pointer"
                      >
                        {copiedKey === `id_${m.id}` ? <Check className="w-3.5 h-3.5" /> : <Copy className="w-3.5 h-3.5" />}
                      </button>
                    </div>
                  </div>
                ))
              )}
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
