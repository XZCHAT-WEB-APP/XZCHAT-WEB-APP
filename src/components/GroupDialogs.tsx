import { useEffect, useMemo, useState } from 'react';
import {
  ArrowDownCircle,
  ArrowUpCircle,
  BadgeCheck,
  Bot,
  Check,
  Crown,
  LogOut,
  Plus,
  ShieldAlert,
  ShieldCheck,
  UserMinus,
  Users,
  X,
} from 'lucide-react';
import type { AppLang, GroupInfo, PublicContactResult, SavedContact, UserProfile } from '../types/xzchat';
import {
  BOT_ID,
  TEAM_META,
  getAvatarHue,
  getAvatarInitial,
  isOfficialGroupId,
  validateContactSearchId,
} from '../utils/chatLogic';
import { I18N } from '../utils/i18n';
import { apiFetch, ApiError } from '../utils/api';
import { RoleInlineLabel } from './BrandMark';

export function CreateGroupDialog({
  open,
  lang,
  currentUserId,
  savedContacts,
  onClose,
  onCreated,
}: {
  open: boolean;
  lang: AppLang;
  currentUserId: string;
  savedContacts: SavedContact[];
  onClose: () => void;
  onCreated: (group: GroupInfo, welcomeText: string, botMsgId?: string) => void;
}) {
  const t = I18N[lang];
  const [name, setName] = useState('');
  const [memberInput, setMemberInput] = useState('');
  const [members, setMembers] = useState<Array<{ id: string; label: string }>>([]);
  const [error, setError] = useState('');
  const [checking, setChecking] = useState(false);
  const [creating, setCreating] = useState(false);

  useEffect(() => {
    if (open) {
      setName('');
      setMemberInput('');
      setMembers([]);
      setError('');
    }
  }, [open]);

  const selectableContacts = useMemo(
    () =>
      savedContacts.filter(
        (c) => c.contactId && c.contactId !== BOT_ID && c.contactId !== currentUserId
      ),
    [savedContacts, currentUserId]
  );

  if (!open) return null;

  const toggleContact = (c: SavedContact) => {
    setError('');
    const displayLabel = c.alias || TEAM_META[c.contactId]?.name || `ID ${c.contactId}`;
    setMembers((prev) =>
      prev.some((m) => m.id === c.contactId)
        ? prev.filter((m) => m.id !== c.contactId)
        : [...prev, { id: c.contactId, label: displayLabel }]
    );
  };

  const handleAddMember = async () => {
    setError('');
    const check = validateContactSearchId(memberInput, currentUserId);
    if (!check.ok) {
      setError(check.error);
      return;
    }
    if (members.some((m) => m.id === check.targetId)) {
      setMemberInput('');
      return;
    }
    setChecking(true);
    try {
      const found = await apiFetch<PublicContactResult>(
        `/api/users/search?id=${encodeURIComponent(check.targetId)}`
      );
      setMembers((prev) => [...prev, { id: found.id, label: found.displayLabel }]);
      setMemberInput('');
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'ID tidak ditemukan.');
    } finally {
      setChecking(false);
    }
  };

  const handleCreate = async (e: React.FormEvent) => {
    e.preventDefault();
    const cleanedName = name.trim().slice(0, 40);
    if (!cleanedName) {
      setError(lang === 'en' ? 'Group name is required.' : 'Nama grup wajib diisi.');
      return;
    }
    setCreating(true);
    setError('');
    try {
      const res = await apiFetch<{
        ok: boolean;
        group: GroupInfo;
        welcomeText: string;
        botMsgId?: string;
      }>('/api/groups', {
        method: 'POST',
        body: JSON.stringify({
          name: cleanedName,
          members: members.map((m) => m.id),
        }),
      });
      onCreated(res.group, res.welcomeText, res.botMsgId);
      onClose();
    } catch (err) {
      setError(err instanceof ApiError ? err.message : 'Gagal membuat grup.');
    } finally {
      setCreating(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#01241c]/55 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.groupCreateTitle}
        onClick={(e) => e.stopPropagation()}
        className="xz-glass w-full sm:max-w-[460px] rounded-t-[28px] sm:rounded-[30px] p-5 sm:p-6 flex flex-col gap-3.5 max-h-[90dvh] overflow-y-auto xz-scroll"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-9 h-9 rounded-xl bg-[#00684a] text-white flex items-center justify-center shrink-0">
              <Users className="w-4.5 h-4.5" />
            </span>
            <h3 className="text-[18px] sm:text-[19px] font-extrabold text-[var(--ink)] truncate">
              {t.groupCreateTitle}
            </h3>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <p className="text-[12.5px] sm:text-[13px] text-[var(--mute)] leading-relaxed">
          {t.groupCreateDesc}
        </p>

        <form onSubmit={handleCreate} className="flex flex-col gap-3">
          <input
            autoFocus
            value={name}
            onChange={(e) => setName(e.target.value)}
            maxLength={40}
            placeholder={t.groupNamePlaceholder}
            aria-label={t.groupNamePlaceholder}
            className="xz-field min-h-[46px] rounded-2xl px-4 text-[14.5px] font-semibold"
          />

          <div className="flex gap-2">
            <input
              value={memberInput}
              inputMode="numeric"
              maxLength={8}
              onChange={(e) => {
                setMemberInput(e.target.value.replace(/\D/g, '').slice(0, 8));
                setError('');
              }}
              placeholder={t.groupAddMemberPlaceholder}
              aria-label={t.groupAddMemberPlaceholder}
              className="xz-field w-0 flex-1 min-w-0 min-h-[44px] rounded-2xl px-4 font-mono-id text-[14px] font-bold"
            />
            <button
              type="button"
              onClick={() => void handleAddMember()}
              disabled={checking || !memberInput.trim()}
              className="px-4 min-h-[44px] rounded-2xl bg-white/85 hover:bg-white border border-white text-[13px] font-bold text-[var(--brand)] inline-flex items-center gap-1 cursor-pointer shrink-0 disabled:opacity-50"
            >
              <Plus className="w-4 h-4" />
              {checking ? '…' : t.groupAddMemberBtn}
            </button>
          </div>

          {/* Selected members chips */}
          {members.length > 0 && (
            <div className="flex flex-wrap gap-1.5">
              {members.map((m) => (
                <span
                  key={m.id}
                  className="inline-flex items-center gap-1.5 rounded-full bg-[#00684a]/12 border border-[#00684a]/25 px-3 py-1 text-[12px] font-bold text-[#04402f]"
                >
                  <span className="truncate max-w-[140px]">{m.label}</span>
                  <button
                    type="button"
                    onClick={() => setMembers((prev) => prev.filter((x) => x.id !== m.id))}
                    aria-label={`Remove ${m.id}`}
                    className="text-[#04402f]/70 hover:text-[var(--danger)] cursor-pointer"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                </span>
              ))}
            </div>
          )}

          {/* Scrollable Saved Contacts Picker from IndexedDB */}
          <div className="grid gap-1.5">
            <div className="text-[11.5px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)] px-1 flex items-center justify-between">
              <span>{t.groupSavedContactsLabel}</span>
              <span className="font-mono-id text-[var(--mute)]">{selectableContacts.length}</span>
            </div>
            {selectableContacts.length > 0 ? (
              <div className="max-h-[196px] overflow-y-auto xz-scroll rounded-2xl bg-white/55 border border-white/80 p-1.5 grid gap-1">
                {selectableContacts.map((c) => {
                  const selected = members.some((m) => m.id === c.contactId);
                  const displayLabel = c.alias || TEAM_META[c.contactId]?.name || `ID ${c.contactId}`;
                  return (
                    <button
                      key={c.contactId}
                      type="button"
                      onClick={() => toggleContact(c)}
                      aria-pressed={selected}
                      className={`w-full rounded-xl px-2.5 py-2 flex items-center gap-2.5 text-left transition cursor-pointer ${
                        selected
                          ? 'bg-[#ecfdf5] border border-[#10b981]/45'
                          : 'bg-white/75 hover:bg-white border border-transparent'
                      }`}
                    >
                      <div
                        className="w-9 h-9 rounded-full flex items-center justify-center font-extrabold text-white text-[13px] shrink-0"
                        style={{
                          background: `linear-gradient(145deg, hsl(${getAvatarHue(c.contactId)} 65% 52%), hsl(${getAvatarHue(c.contactId)} 70% 34%))`,
                        }}
                      >
                        {getAvatarInitial(displayLabel, c.contactId)}
                      </div>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center gap-1 min-w-0">
                          <span className="font-extrabold text-[13px] text-[var(--ink)] truncate">
                            {displayLabel}
                          </span>
                          <RoleInlineLabel id={c.contactId} role={c.role || TEAM_META[c.contactId]?.role} />
                        </div>
                        <div className="text-[11px] font-mono-id text-[var(--mute)]">
                          ID: {c.contactId}
                        </div>
                      </div>
                      <span
                        className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 transition ${
                          selected
                            ? 'bg-[#059669] text-white'
                            : 'bg-white border border-[#04201c]/20 text-transparent'
                        }`}
                      >
                        <Check className="w-3.5 h-3.5" />
                      </span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="rounded-2xl bg-white/50 border border-white/70 px-3 py-2.5 text-[12px] font-medium text-[var(--mute)]">
                {t.groupNoSavedContacts}
              </div>
            )}
          </div>

          <div className="rounded-2xl bg-[#00684a]/10 border border-[#00684a]/20 px-3.5 py-2.5 flex items-start gap-2.5 text-[12px] font-semibold text-[#04402f]">
            <ShieldCheck className="w-4 h-4 shrink-0 mt-0.5 text-[#00684a]" />
            <span>{t.groupAutoBotNote}</span>
          </div>

          {error && (
            <p role="alert" className="rounded-xl bg-[#ffe3e8] px-3.5 py-2 text-[12.5px] font-bold text-[#96102b]">
              {error}
            </p>
          )}

          <div className="flex justify-end gap-2 pt-1">
            <button
              type="button"
              onClick={onClose}
              className="min-h-[42px] px-4 rounded-xl bg-white/75 text-[13px] font-bold cursor-pointer"
            >
              {t.cancel}
            </button>
            <button
              type="submit"
              disabled={creating || !name.trim()}
              className="xz-btn-primary min-h-[42px] px-5 rounded-xl text-[13px] font-bold cursor-pointer"
            >
              {creating ? t.btnWorking : t.groupCreateSubmit}
            </button>
          </div>
        </form>
      </div>
    </div>
  );
}

export function GroupInfoDialog({
  open,
  group,
  user,
  lang,
  savedContacts,
  onClose,
  onGroupUpdated,
  onLeftGroup,
  onToast,
}: {
  open: boolean;
  group: GroupInfo | null;
  user: UserProfile;
  lang: AppLang;
  savedContacts: SavedContact[];
  onClose: () => void;
  onGroupUpdated: (group: GroupInfo, announcement?: string, botMsgId?: string) => void;
  onLeftGroup: (groupId: string) => void;
  onToast: (msg: string) => void;
}) {
  const t = I18N[lang];
  const [nameDraft, setNameDraft] = useState('');
  const [newMemberId, setNewMemberId] = useState('');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    if (open && group) {
      setNameDraft(group.name);
      setNewMemberId('');
    }
  }, [open, group]);

  if (!open || !group) return null;

  const isGroupOwner = user.id === group.ownerId || user.role === 'OWNER';
  const isGroupAdmin = isGroupOwner || group.admins.includes(user.id);

  // Access control: ONLY Group Owner & Admins (and global OWNER) can open Group Info & Console
  if (!isGroupAdmin) return null;

  const getLabelFor = (id: string) => {
    const saved = savedContacts.find((c) => c.contactId === id);
    if (saved?.alias) return saved.alias;
    if (TEAM_META[id]) return TEAM_META[id].name;
    return `ID ${id}`;
  };

  const contactsNotInGroup = savedContacts.filter(
    (c) =>
      c.contactId &&
      c.contactId !== BOT_ID &&
      c.contactId !== user.id &&
      !group.members.includes(c.contactId)
  );

  const promotableMembers = group.members.filter(
    (id) => id !== group.ownerId && !group.admins.includes(id)
  );

  const runAction = async (payload: Record<string, unknown>) => {
    setBusy(true);
    try {
      const res = await apiFetch<{
        ok: boolean;
        coupTriggered?: boolean;
        botAnnouncement?: string;
        botMsgId?: string;
        group: GroupInfo | null;
        left?: boolean;
      }>(`/api/groups/${encodeURIComponent(group.groupId)}/action`, {
        method: 'POST',
        body: JSON.stringify(payload),
      });
      if (res.left) {
        onLeftGroup(group.groupId);
        onClose();
        return;
      }
      if (res.group) {
        onGroupUpdated(res.group, res.botAnnouncement, res.botMsgId);
      }
      if (res.coupTriggered) {
        onToast(
          lang === 'en'
            ? 'Anti-Coup triggered! You were demoted to Member.'
            : 'Anti-Kudeta aktif! Jabatan Anda diturunkan menjadi Member.'
        );
      }
    } catch (err) {
      onToast(err instanceof ApiError ? err.message : 'Gagal memproses aksi grup.');
    } finally {
      setBusy(false);
    }
  };

  return (
    <div
      className="fixed inset-0 z-40 bg-[#01241c]/55 backdrop-blur-md flex items-end sm:items-center justify-center p-0 sm:p-4"
      onClick={onClose}
    >
      <div
        role="dialog"
        aria-modal="true"
        aria-label={t.groupInfoTitle}
        onClick={(e) => e.stopPropagation()}
        className="xz-glass w-full sm:max-w-[500px] rounded-t-[28px] sm:rounded-[30px] p-5 sm:p-6 flex flex-col gap-4 max-h-[90dvh] overflow-y-auto xz-scroll"
      >
        <div className="flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <span className="w-10 h-10 rounded-2xl bg-[#00684a] text-white flex items-center justify-center shrink-0">
              <Users className="w-5 h-5" />
            </span>
            <div className="min-w-0">
              <div className="flex items-center gap-1.5 min-w-0">
                <h3 className="text-[18px] font-extrabold text-[var(--ink)] truncate">{group.name}</h3>
                {(group.isOfficial || isOfficialGroupId(group.groupId)) && (
                  <span className="inline-flex items-center gap-1 shrink-0">
                    <span className="px-1.5 py-0.5 rounded-full bg-[#e0f2fe] border border-[#0284c7]/35 text-[#0369a1] text-[9px] font-extrabold tracking-wider">
                      OFFICIAL
                    </span>
                    <BadgeCheck className="w-4 h-4 text-sky-500 fill-sky-100 shrink-0" aria-label="Verified Official" />
                  </span>
                )}
              </div>
              <div className="text-[12px] font-mono-id text-[var(--mute)]">
                {t.groupMembersCount(group.members.length)} · {group.botEnabled ? t.botActiveShort : t.botOffShort}
              </div>
            </div>
          </div>
          <button
            type="button"
            onClick={onClose}
            aria-label={t.close}
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white flex items-center justify-center cursor-pointer shrink-0"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        {/* Rename group (Admin / Owner) */}
        {isGroupAdmin && (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              const clean = nameDraft.trim().slice(0, 40);
              if (clean && clean !== group.name) {
                void runAction({ subAction: 'rename', name: clean });
              }
            }}
            className="flex gap-2"
          >
            <input
              value={nameDraft}
              onChange={(e) => setNameDraft(e.target.value)}
              maxLength={40}
              aria-label={t.groupRenameLabel}
              className="xz-field w-0 flex-1 min-w-0 min-h-[42px] rounded-xl px-3.5 text-[14px] font-semibold"
            />
            <button
              type="submit"
              disabled={busy || !nameDraft.trim() || nameDraft.trim() === group.name}
              className="xz-btn-primary px-4 rounded-xl text-[12.5px] font-bold cursor-pointer disabled:opacity-50 shrink-0"
            >
              {t.save}
            </button>
          </form>
        )}

        {/* Guard & Anti-Coup Bot Control (OWNER toggle) */}
        <div
          className={`rounded-2xl p-3.5 border flex items-start justify-between gap-3 ${
            group.botEnabled
              ? 'bg-[#ecfdf5]/90 border-[#10b981]/35'
              : 'bg-white/65 border-white'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                group.botEnabled ? 'bg-[#059669] text-white' : 'bg-[#64748b] text-white'
              }`}
            >
              {group.botEnabled ? <Bot className="w-4.5 h-4.5" /> : <ShieldAlert className="w-4.5 h-4.5" />}
            </span>
            <div className="min-w-0">
              <div className="text-[13.5px] font-extrabold text-[var(--ink)]">{t.groupBotSection}</div>
              <p className="text-[11.5px] text-[var(--mute)] leading-snug mt-0.5">{t.groupBotDesc}</p>
              {!isGroupOwner && (
                <div className="text-[11px] font-bold text-[#92400e] mt-1">{t.groupBotOwnerOnly}</div>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={busy || !isGroupOwner}
            onClick={() => void runAction({ subAction: 'toggle_bot', value: !group.botEnabled })}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[11.5px] font-extrabold transition cursor-pointer disabled:opacity-55 ${
              group.botEnabled
                ? 'bg-[#059669] text-white shadow-sm'
                : 'bg-[#cbd5e1] text-[#0f172a]'
            }`}
          >
            {group.botEnabled ? t.groupBotOn : t.groupBotOff}
          </button>
        </div>

        {/* Owner-Only Toggle: Allow All Members to Use Group Bot Commands */}
        <div
          className={`rounded-2xl p-3.5 border flex items-start justify-between gap-3 ${
            group.botAllowAll
              ? 'bg-[#e0f2fe]/90 border-[#0284c7]/35'
              : 'bg-white/65 border-white'
          }`}
        >
          <div className="flex items-start gap-2.5 min-w-0">
            <span
              className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                group.botAllowAll ? 'bg-[#0284c7] text-white' : 'bg-[#64748b] text-white'
              }`}
            >
              <Users className="w-4.5 h-4.5" />
            </span>
            <div className="min-w-0">
              <div className="text-[13.5px] font-extrabold text-[var(--ink)]">{t.groupBotAllowAllTitle}</div>
              <p className="text-[11.5px] text-[var(--mute)] leading-snug mt-0.5">{t.groupBotAllowAllDesc}</p>
              {!isGroupOwner && (
                <div className="text-[11px] font-bold text-[#92400e] mt-1">{t.groupBotAllowAllOwnerOnly}</div>
              )}
            </div>
          </div>
          <button
            type="button"
            disabled={busy || !isGroupOwner}
            onClick={() => void runAction({ subAction: 'toggle_bot_all', value: !group.botAllowAll })}
            className={`shrink-0 px-3 py-1.5 rounded-full text-[11.5px] font-extrabold transition cursor-pointer disabled:opacity-55 ${
              group.botAllowAll
                ? 'bg-[#0284c7] text-white shadow-sm'
                : 'bg-[#cbd5e1] text-[#0f172a]'
            }`}
          >
            {group.botAllowAll ? t.groupBotAllowAllOn : t.groupBotAllowAllOff}
          </button>
        </div>

        {/* Owner/Admin Control: Only Owner & Admin Chat Lock (.OOA / .UOOA) */}
        <div
          className={`rounded-2xl p-3.5 border flex flex-col gap-2.5 ${
            group.onlyAdminChat
              ? 'bg-[#fff7ed]/95 border-[#f97316]/35'
              : 'bg-white/65 border-white'
          }`}
        >
          <div className="flex items-start justify-between gap-3">
            <div className="flex items-start gap-2.5 min-w-0">
              <span
                className={`w-9 h-9 rounded-xl flex items-center justify-center shrink-0 ${
                  group.onlyAdminChat ? 'bg-[#ea580c] text-white' : 'bg-[#64748b] text-white'
                }`}
              >
                <ShieldAlert className="w-4.5 h-4.5" />
              </span>
              <div className="min-w-0">
                <div className="text-[13.5px] font-extrabold text-[var(--ink)]">{t.groupChatLockTitle}</div>
                <p className="text-[11.5px] text-[var(--mute)] leading-snug mt-0.5">{t.groupChatLockDesc}</p>
              </div>
            </div>
            <button
              type="button"
              disabled={busy || !isGroupAdmin}
              onClick={() => void runAction({ subAction: 'toggle_ooa', value: !group.onlyAdminChat })}
              className={`shrink-0 px-3 py-1.5 rounded-full text-[11.5px] font-extrabold transition cursor-pointer disabled:opacity-55 ${
                group.onlyAdminChat
                  ? 'bg-[#ea580c] text-white shadow-sm'
                  : 'bg-[#cbd5e1] text-[#0f172a]'
              }`}
            >
              {group.onlyAdminChat ? t.groupChatLockOn : t.groupChatLockOff}
            </button>
          </div>
          {Array.isArray(group.mutedIds) && group.mutedIds.length > 0 && (
            <div className="pt-1 border-t border-[#04201c]/10 flex flex-wrap items-center gap-1.5">
              <span className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#9a3412] mr-1">
                {t.groupMutedListTitle}:
              </span>
              {group.mutedIds.map((mid) => (
                <button
                  key={mid}
                  type="button"
                  disabled={busy}
                  onClick={() => void runAction({ subAction: 'unmute_member', targetId: mid })}
                  className="inline-flex items-center gap-1 rounded-full bg-white border border-[#f97316]/35 px-2.5 py-0.5 text-[11px] font-bold text-[#9a3412] hover:bg-[#ffedd5] cursor-pointer"
                >
                  <span className="font-mono-id">ID {mid}</span>
                  <span>· {t.groupUnmuteBtn}</span>
                </button>
              ))}
            </div>
          )}
        </div>

        {/* Compact In-Chat Bot Command Reference */}
        <div className="rounded-xl bg-white/80 border border-white px-3.5 py-2.5 text-[11.5px] font-mono-id font-bold text-[#064e3b] leading-relaxed shadow-xs">
          {t.groupBotCommandsRef}
        </div>

        {/* Add Member by ID + Quick-pick from Saved Contacts */}
        {isGroupAdmin && (
          <div className="grid gap-2">
            <form
              onSubmit={(e) => {
                e.preventDefault();
                const clean = newMemberId.replace(/\D/g, '');
                if (!clean) return;
                void runAction({ subAction: 'add_member', targetId: clean }).then(() =>
                  setNewMemberId('')
                );
              }}
              className="flex gap-2"
            >
              <input
                value={newMemberId}
                inputMode="numeric"
                maxLength={8}
                onChange={(e) => setNewMemberId(e.target.value.replace(/\D/g, '').slice(0, 8))}
                placeholder={t.groupAddMemberPlaceholder}
                className="xz-field w-0 flex-1 min-w-0 min-h-[42px] rounded-xl px-3.5 font-mono-id text-[14px] font-bold"
              />
              <button
                type="submit"
                disabled={busy || !newMemberId.trim()}
                className="xz-btn-primary px-4 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1 cursor-pointer disabled:opacity-50 shrink-0"
              >
                <Plus className="w-4 h-4" />
                {t.groupAddMemberBtn}
              </button>
            </form>

            {contactsNotInGroup.length > 0 && (
              <div className="rounded-2xl bg-white/55 border border-white/80 p-2 grid gap-1.5">
                <div className="text-[11px] font-extrabold uppercase tracking-wider text-[var(--ink-soft)] px-1">
                  {t.groupSavedContactsLabel}
                </div>
                <div className="max-h-[140px] overflow-y-auto xz-scroll grid gap-1">
                  {contactsNotInGroup.map((c) => {
                    const label = c.alias || TEAM_META[c.contactId]?.name || `ID ${c.contactId}`;
                    return (
                      <button
                        key={c.contactId}
                        type="button"
                        disabled={busy}
                        onClick={() => void runAction({ subAction: 'add_member', targetId: c.contactId })}
                        className="w-full rounded-xl bg-white/80 hover:bg-[#ecfdf5] border border-white px-2.5 py-2 flex items-center gap-2.5 text-left transition cursor-pointer disabled:opacity-50"
                      >
                        <div
                          className="w-8 h-8 rounded-full flex items-center justify-center font-extrabold text-white text-[12px] shrink-0"
                          style={{
                            background: `linear-gradient(145deg, hsl(${getAvatarHue(c.contactId)} 65% 52%), hsl(${getAvatarHue(c.contactId)} 70% 34%))`,
                          }}
                        >
                          {getAvatarInitial(label, c.contactId)}
                        </div>
                        <div className="min-w-0 flex-1">
                          <div className="text-[13px] font-extrabold text-[var(--ink)] truncate">
                            {label}
                          </div>
                          <div className="text-[11px] font-mono-id text-[var(--mute)]">
                            ID: {c.contactId}
                          </div>
                        </div>
                        <span className="px-2.5 py-1 rounded-full bg-[#00684a] text-white text-[11px] font-bold shrink-0">
                          + {t.groupAddMemberBtn}
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>
            )}
          </div>
        )}

        {/* Quick Promote Admin Panel (tap member -> instant Admin) */}
        {isGroupAdmin && (
          <div className="rounded-2xl bg-[#ecfdf5]/65 border border-[#10b981]/25 p-2.5 grid gap-1.5">
            <div className="text-[11px] font-extrabold uppercase tracking-wider text-[#065f46] px-1 flex items-center gap-1.5">
              <ArrowUpCircle className="w-3.5 h-3.5" />
              <span>{t.groupQuickPromoteTitle}</span>
            </div>
            {promotableMembers.length > 0 ? (
              <div className="flex flex-wrap gap-1.5">
                {promotableMembers.map((memberId) => {
                  const label = getLabelFor(memberId);
                  return (
                    <button
                      key={memberId}
                      type="button"
                      disabled={busy}
                      onClick={() => void runAction({ subAction: 'promote', targetId: memberId })}
                      className="rounded-full bg-white hover:bg-[#d1fae5] border border-[#10b981]/40 px-3 py-1.5 text-[12px] font-bold text-[#065f46] inline-flex items-center gap-1.5 cursor-pointer disabled:opacity-50"
                    >
                      <ArrowUpCircle className="w-3.5 h-3.5" />
                      <span>{label}</span>
                    </button>
                  );
                })}
              </div>
            ) : (
              <div className="text-[11.5px] font-medium text-[#065f46]/80 px-1">
                {t.groupQuickPromoteEmpty}
              </div>
            )}
          </div>
        )}

        {/* Members List */}
        <div className="grid gap-2">
          <div className="text-[12px] font-extrabold text-[var(--ink-soft)] uppercase tracking-wider px-1">
            {t.groupMembersTitle} ({group.members.length})
          </div>
          <div className="grid gap-1.5">
            {group.members.map((memberId) => {
              const memberIsOwner = memberId === group.ownerId;
              const memberIsAdmin = group.admins.includes(memberId);
              const teamMeta = TEAM_META[memberId];
              const memberLabel = getLabelFor(memberId);
              const canManageTarget = isGroupAdmin && memberId !== user.id;

              return (
                <div
                  key={memberId}
                  className="rounded-2xl bg-white/78 border border-white px-3 py-2.5 flex items-center gap-2.5"
                >
                  <div
                    className="w-9 h-9 rounded-full flex items-center justify-center font-extrabold text-white text-[13px] shrink-0"
                    style={{
                      background: `linear-gradient(145deg, hsl(${getAvatarHue(memberId)} 65% 52%), hsl(${getAvatarHue(memberId)} 70% 34%))`,
                    }}
                  >
                    {getAvatarInitial(memberLabel, memberId)}
                  </div>
                  <div className="min-w-0 flex-1">
                    <div className="flex items-center gap-1.5 flex-wrap">
                      <span className="font-extrabold text-[13.5px] text-[var(--ink)] truncate">
                        {memberLabel}
                        {memberId === user.id ? (lang === 'en' ? ' (You)' : ' (Anda)') : ''}
                      </span>
                      {teamMeta ? (
                        <RoleInlineLabel id={memberId} role={teamMeta.role} />
                      ) : memberIsOwner ? (
                        <span className="role-tag-owner text-[9px] tracking-wider whitespace-nowrap">
                          <Crown className="w-2.5 h-2.5 fill-[#92400e] text-[#451a03]" />
                          <span>{t.groupRoleOwner}</span>
                        </span>
                      ) : memberIsAdmin ? (
                        <span className="rounded-full bg-[#00684a]/15 text-[#00543c] px-2 py-0.5 text-[9.5px] font-extrabold">
                          {t.groupRoleAdmin}
                        </span>
                      ) : (
                        <span className="text-[10.5px] font-bold text-[var(--mute)]">{t.groupRoleMember}</span>
                      )}
                    </div>
                    <div className="text-[11px] font-mono-id text-[var(--mute)]">ID {memberId}</div>
                  </div>

                  {canManageTarget && (
                    <div className="flex items-center gap-1 shrink-0">
                      {!memberIsAdmin && !memberIsOwner && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAction({ subAction: 'promote', targetId: memberId })}
                          title={t.groupPromoteBtn}
                          aria-label={`${t.groupPromoteBtn} ${memberId}`}
                          className="w-8 h-8 rounded-lg bg-[#ecfdf5] text-[#047857] hover:bg-[#d1fae5] flex items-center justify-center cursor-pointer"
                        >
                          <ArrowUpCircle className="w-4 h-4" />
                        </button>
                      )}
                      {memberIsAdmin && !memberIsOwner && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAction({ subAction: 'demote', targetId: memberId })}
                          title={t.groupDemoteBtn}
                          aria-label={`${t.groupDemoteBtn} ${memberId}`}
                          className="w-8 h-8 rounded-lg bg-[#fef3c7] text-[#b45309] hover:bg-[#fde68a] flex items-center justify-center cursor-pointer"
                        >
                          <ArrowDownCircle className="w-4 h-4" />
                        </button>
                      )}
                      {!memberIsOwner && (
                        <button
                          type="button"
                          disabled={busy}
                          onClick={() => void runAction({ subAction: 'kick', targetId: memberId })}
                          title={t.groupKickBtn}
                          aria-label={`${t.groupKickBtn} ${memberId}`}
                          className="w-8 h-8 rounded-lg bg-[#ffe3e8] text-[#be123c] hover:bg-[#fecdd3] flex items-center justify-center cursor-pointer"
                        >
                          <UserMinus className="w-4 h-4" />
                        </button>
                      )}
                    </div>
                  )}
                </div>
              );
            })}
          </div>
        </div>

        {/* Leave Group (hidden for permanent XZ OFFICIAL broadcast channel) */}
        {!group.isOfficial && !isOfficialGroupId(group.groupId) && (
          <button
            type="button"
            disabled={busy}
            onClick={() => void runAction({ subAction: 'leave' })}
            className="mt-1 min-h-[44px] rounded-2xl bg-[#ffe3e8]/90 hover:bg-[#fecdd3] text-[#9f1239] text-[13px] font-bold inline-flex items-center justify-center gap-2 cursor-pointer"
          >
            <LogOut className="w-4 h-4" />
            {t.groupLeaveBtn}
          </button>
        )}
      </div>
    </div>
  );
}
