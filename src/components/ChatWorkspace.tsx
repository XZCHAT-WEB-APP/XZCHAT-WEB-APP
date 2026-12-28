import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  Bot,
  Camera,
  CheckCheck,
  Edit3,
  FileText,
  Headphones,
  Image as ImageIcon,
  Lock,
  LogOut,
  MapPin,
  MoreVertical,
  Paperclip,
  Pin,
  Plus,
  Search,
  Send,
  Settings,
  ShieldCheck,
  Smile,
  Star,
  Trash2,
  UserPlus,
  Users,
  BarChart3,
  X,
} from 'lucide-react';
import type {
  AiModelId,
  AppLang,
  ChatMessage,
  ClientConfig,
  GroupInfo,
  PublicContactResult,
  RelayEvent,
  SavedContact,
  StickerLibraryItem,
  UserProfile,
} from '../types/xzchat';
import {
  AI_GREETING,
  AI_MODELS,
  BOT_ID,
  DEFAULT_AI_MODEL,
  DEFAULT_BOT_NAME,
  MAX_FILE_BYTES,
  SYSTEM_BOT_ID,
  TEAM_META,
  canSendInGroup,
  formatDateDivider,
  formatTimeShort,
  generateUid,
  getAvatarHue,
  getAvatarInitial,
  getMaxCharsForRole,
  inferMime,
  isGroupId,
  isVideoFile,
  parseGroupBotCommand,
  validateContactSearchId,
} from '../utils/chatLogic';
import { I18N } from '../utils/i18n';
import { apiFetch, ApiError } from '../utils/api';
import { blobToDataUrl, compressImageBlob, ensureStarterStickers, generateBratStickerBlob } from '../utils/demoSticker';
import {
  computeChatSafetyCode,
  decryptRelayEnvelope,
  deleteThreadMessages,
  encryptRelayEnvelope,
  loadAllThreads,
  loadContactsCache,
  loadMediaBlob,
  loadPref,
  loadStickerLibrary,
  saveContactsCache,
  saveMediaBlob,
  savePref,
  saveStickerItem,
  saveThreadMessages,
} from '../utils/vault';
import { AiSparkIcon, RoleInlineLabel, XZLogo } from './BrandMark';
import { CameraOverlay } from './CameraOverlay';
import {
  AddContactDialog,
  ConfirmDialog,
  EditMessageDialog,
  PollDialog,
  SaveContactDialog,
  SettingsDialog,
  ShareContactDialog,
} from './Dialogs';
import { CreateGroupDialog, GroupInfoDialog } from './GroupDialogs';
import { MediaViewer } from './MediaViewer';
import { MessageBubble } from './MessageBubble';
import { StickerDrawer } from './StickerDrawer';
import { WhatsAppChannelCard } from './WhatsAppChannelCard';

interface ChatWorkspaceProps {
  user: UserProfile;
  config: ClientConfig;
  lang: AppLang;
  onChangeLang: (next: AppLang) => void;
  onUserUpdate: (next: UserProfile) => void;
  onLogout: () => void;
}

interface FloatingMenuState {
  x: number;
  y: number;
  items: Array<{
    label: string;
    sub?: string;
    icon: React.ReactNode;
    danger?: boolean;
    onClick: () => void;
  }>;
}

interface FocusedMessageAnchor {
  msg: ChatMessage;
  rect: {
    top: number;
    left: number;
    right: number;
    bottom: number;
    width: number;
    height: number;
  };
}

function previewMessage(m?: ChatMessage): string {
  if (!m) return 'Mulai chat';
  switch (m.kind) {
    case 'text':
      return m.text || '';
    case 'image':
      return 'Foto';
    case 'video':
      return 'Video';
    case 'audio':
      return 'Audio';
    case 'sticker':
      return m.bratText
        ? `Stiker: ${m.bratText}`
        : m.sticker?.snd
          ? 'Stiker Audio'
          : m.sticker?.vid
            ? 'Stiker Video'
            : 'Stiker';
    case 'file':
      return m.name || 'Berkas';
    case 'loc':
      return 'Lokasi';
    case 'contact':
      return `Kontak ID ${m.cid || ''}`;
    case 'poll':
      return `Polling: ${m.text || ''}`;
  }
}

export function ChatWorkspace({
  user,
  config,
  lang,
  onChangeLang,
  onUserUpdate,
  onLogout,
}: ChatWorkspaceProps) {
  const t = I18N[lang];
  const [contacts, setContacts] = useState<SavedContact[]>([]);
  const [groups, setGroups] = useState<GroupInfo[]>([]);
  const [draftIds, setDraftIds] = useState<string[]>([]);
  const [threads, setThreads] = useState<Record<string, ChatMessage[]>>({});
  const [unreadMap, setUnreadMap] = useState<Record<string, number>>({});
  const [stickers, setStickers] = useState<StickerLibraryItem[]>([]);
  const [typingPeers, setTypingPeers] = useState<string[]>([]);
  const [groupTyping, setGroupTyping] = useState<Record<string, string[]>>({});

  const [currentPeerId, setCurrentPeerId] = useState<string | null>(null);
  const [filter, setFilter] = useState<'all' | 'unread' | 'fav' | 'groups'>('all');
  const [searchQuery, setSearchQuery] = useState('');
  const [composerText, setComposerText] = useState('');
  const [aiModel, setAiModel] = useState<AiModelId>(DEFAULT_AI_MODEL);
  const [enterToSend, setEnterToSend] = useState(true);
  const [aiBusy, setAiBusy] = useState(false);

  // Dialogs & overlays
  const [floatingMenu, setFloatingMenu] = useState<FloatingMenuState | null>(null);
  const [focusedAnchor, setFocusedAnchor] = useState<FocusedMessageAnchor | null>(null);
  const [securityDialogOpen, setSecurityDialogOpen] = useState(false);
  const [safetyCode, setSafetyCode] = useState('');
  const [addContactOpen, setAddContactOpen] = useState(false);
  const [createGroupOpen, setCreateGroupOpen] = useState(false);
  const [groupInfoOpen, setGroupInfoOpen] = useState(false);
  const [saveContactTarget, setSaveContactTarget] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [stickerOpen, setStickerOpen] = useState(false);
  const [pollOpen, setPollOpen] = useState(false);
  const [shareContactOpen, setShareContactOpen] = useState(false);
  const [cameraOpen, setCameraOpen] = useState(false);
  const [mediaViewer, setMediaViewer] = useState<{ kind: 'image' | 'video'; src: string; name: string } | null>(null);
  const [editTarget, setEditTarget] = useState<ChatMessage | null>(null);
  const [confirmState, setConfirmState] = useState<{
    title: string;
    message: string;
    confirmLabel: string;
    onConfirm: () => void;
  } | null>(null);

  const [toast, setToast] = useState('');
  const toastTimerRef = useRef<number | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingFileKindRef = useRef<'media' | 'audio' | 'file'>('media');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const contactLongPressRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const typingClearTimerRef = useRef<number | null>(null);
  const currentPeerRef = useRef<string | null>(null);
  currentPeerRef.current = currentPeerId;

  const showToast = useCallback((msg: string) => {
    setToast(msg);
    if (toastTimerRef.current !== null) window.clearTimeout(toastTimerRef.current);
    toastTimerRef.current = window.setTimeout(() => setToast(''), 3000);
  }, []);

  const refreshStickers = useCallback(async () => {
    const lib = await loadStickerLibrary(user.id);
    setStickers(lib);
  }, [user.id]);

  // Initial load of server contacts, local encrypted threads, prefs, and starter audio stickers
  useEffect(() => {
    let cancelled = false;
    (async () => {
      const [loadedThreads, cachedContacts, savedModel, savedEnter, starterLib] = await Promise.all([
        loadAllThreads(user.id),
        loadContactsCache(user.id),
        loadPref<AiModelId>(user.id, 'aiModel', DEFAULT_AI_MODEL),
        loadPref<boolean>(user.id, 'enterToSend', true),
        ensureStarterStickers(user.id),
      ]);
      if (cancelled) return;

      if (cachedContacts.length > 0) {
        setContacts(cachedContacts);
      }

      if (!loadedThreads[BOT_ID] || loadedThreads[BOT_ID].length === 0) {
        const welcome: ChatMessage[] = [
          {
            id: 'ai-welcome',
            kind: 'text',
            text: I18N[lang].aiGreeting || AI_GREETING,
            at: Date.now(),
            mine: false,
            ok: true,
          },
        ];
        loadedThreads[BOT_ID] = welcome;
        await saveThreadMessages(user.id, BOT_ID, welcome);
      }

      setThreads(loadedThreads);
      setAiModel(savedModel);
      setEnterToSend(savedEnter);
      setStickers(starterLib);

      try {
        const [contactsRes, groupsRes] = await Promise.all([
          apiFetch<{ contacts: SavedContact[] }>('/api/contacts'),
          apiFetch<{ groups: GroupInfo[] }>('/api/groups'),
        ]);
        if (!cancelled) {
          const nextContacts = contactsRes.contacts || [];
          setContacts(nextContacts);
          void saveContactsCache(user.id, nextContacts);
          setGroups(groupsRes.groups || []);
        }
      } catch {
        // ignore offline fallback using cachedContacts
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  // Apply incoming relay messages (1:1 and group + SYSTEM_BOT) from server
  const applyIncomingEvents = useCallback(
    async (events: RelayEvent[]) => {
      if (events.length === 0) return;

      // Decrypt any E2EE relay envelopes & materialize incoming .BRAT sticker PNGs before mutating state
      const resolved = await Promise.all(
        events.map(async (ev) => {
          const threadKey = ev.isGroup && ev.groupId ? ev.groupId : ev.fromId;
          if (ev.kind === 'sticker' && ev.bratText) {
            const mediaKey = `msg:${threadKey}:${ev.msgId}`;
            try {
              const blob = await generateBratStickerBlob(ev.bratText);
              await saveMediaBlob(user.id, mediaKey, blob);
            } catch {
              // ignore storage fallback
            }
            return { ...ev, mediaKey };
          }
          if (ev.enc && typeof ev.enc.iv === 'string' && typeof ev.enc.ct === 'string') {
            const plain = await decryptRelayEnvelope(ev.enc, user.id, threadKey, Boolean(ev.isGroup));
            if (plain !== null) {
              return { ...ev, text: plain };
            }
            if (!ev.text) {
              return { ...ev, text: '🔒 [Pesan terenkripsi]' };
            }
          }
          return ev;
        })
      );

      // Handle deleted groups (.RGB GB) cleanly before updating threads
      const deletedGroupIds = new Set<string>();
      for (const ev of resolved) {
        if (ev.p2pType === 'group_deleted' && ev.groupId) {
          deletedGroupIds.add(ev.groupId);
        }
      }
      if (deletedGroupIds.size > 0) {
        setGroups((prev) => prev.filter((g) => !deletedGroupIds.has(g.groupId)));
        setThreads((prev) => {
          const copy = { ...prev };
          for (const gid of deletedGroupIds) {
            delete copy[gid];
            void deleteThreadMessages(user.id, gid);
          }
          return copy;
        });
        if (currentPeerRef.current && deletedGroupIds.has(currentPeerRef.current)) {
          setCurrentPeerId(null);
        }
        showToast(lang === 'en' ? 'Group was deleted by Owner.' : 'Grup telah dihapus oleh Owner.');
      }

      // Update group metadata snapshots embedded in relay events
      const metaUpdates = new Map<string, GroupInfo>();
      for (const ev of resolved) {
        if (ev.isGroup && ev.groupId && ev.groupMeta && !deletedGroupIds.has(ev.groupId)) {
          metaUpdates.set(ev.groupId, ev.groupMeta);
        }
      }
      if (metaUpdates.size > 0) {
        setGroups((prev) => {
          const map = new Map(prev.map((g) => [g.groupId, g]));
          for (const [gid, meta] of metaUpdates.entries()) {
            if (meta.members.includes(user.id)) map.set(gid, meta);
            else map.delete(gid);
          }
          return Array.from(map.values());
        });
      }

      let hasNonSelfMsg = false;
      setThreads((prev) => {
        const next = { ...prev };
        for (const ev of resolved) {
          const threadKey = ev.isGroup && ev.groupId ? ev.groupId : ev.fromId;
          if (ev.p2pType === 'group_deleted' || deletedGroupIds.has(threadKey)) continue;
          const isBotSystem = ev.fromId === SYSTEM_BOT_ID;
          const isFromMe = ev.fromId === user.id;
          const existing = [...(next[threadKey] || [])];

          if (ev.p2pType === 'delete') {
            const filtered = existing.filter((m) => m.id !== ev.msgId);
            next[threadKey] = filtered;
            void saveThreadMessages(user.id, threadKey, filtered);
            continue;
          }

          if (ev.p2pType === 'edit' && ev.text) {
            const updated = existing.map((m) =>
              m.id === ev.msgId ? { ...m, text: ev.text, edited: true } : m
            );
            next[threadKey] = updated;
            void saveThreadMessages(user.id, threadKey, updated);
            continue;
          }

          if (ev.p2pType === 'vote' && ev.poll?.sel) {
            const updated = existing.map((m) =>
              m.kind === 'poll' && m.id === ev.msgId && m.poll
                ? { ...m, poll: { ...m.poll, votesPeer: ev.poll!.sel! } }
                : m
            );
            next[threadKey] = updated;
            void saveThreadMessages(user.id, threadKey, updated);
            continue;
          }

          if (existing.some((m) => m.id === ev.msgId)) continue;
          if (!isFromMe) hasNonSelfMsg = true;

          const evWithMedia = ev as RelayEvent & { mediaKey?: string };
          const newMsg: ChatMessage = {
            id: ev.msgId,
            kind: ev.kind || 'text',
            at: ev.at || Date.now(),
            mine: isFromMe,
            ok: true,
            fromId: ev.fromId,
            isSystemBot: isBotSystem,
            text: ev.kind === 'sticker' && ev.bratText ? undefined : ev.text,
            bratText: ev.bratText,
            mediaKey: evWithMedia.mediaKey,
            sticker:
              ev.kind === 'sticker' && ev.bratText
                ? { vid: false, snd: false, mime: 'image/png', loop: false }
                : undefined,
            lat: ev.lat,
            lon: ev.lon,
            cid: ev.cid,
            poll:
              ev.kind === 'poll' && ev.poll
                ? { opts: ev.poll.opts, multi: ev.poll.multi, votesMe: [], votesPeer: [] }
                : undefined,
          };
          existing.push(newMsg);
          next[threadKey] = existing;
          void saveThreadMessages(user.id, threadKey, existing);

          if (currentPeerRef.current !== threadKey && !isFromMe) {
            setUnreadMap((u) => ({ ...u, [threadKey]: (u[threadKey] || 0) + 1 }));
          }
          if (!ev.isGroup && !isBotSystem && !isFromMe) {
            setDraftIds((d) => (d.includes(threadKey) ? d : [...d, threadKey]));
          }
        }
        return next;
      });
      if (hasNonSelfMsg) {
        showToast(lang === 'en' ? 'New message received.' : 'Pesan baru diterima.');
      }
    },
    [lang, showToast, user.id]
  );

  // Sync incoming relay messages, groups & ephemeral typing status periodically
  useEffect(() => {
    let active = true;
    const syncNow = async () => {
      if (document.hidden || !active) return;
      try {
        const peerParam = encodeURIComponent(currentPeerRef.current || '');
        const res = await apiFetch<{
          incoming: RelayEvent[];
          typingPeers?: string[];
          groupTyping?: Record<string, string[]>;
          groups?: GroupInfo[];
          user?: UserProfile;
        }>(`/api/messages/sync?activeChatWith=${peerParam}`);
        if (!active) return;
        if (res.user) onUserUpdate(res.user);
        if (Array.isArray(res.groups)) setGroups(res.groups);

        const nextTypingPeers = Array.isArray(res.typingPeers) ? res.typingPeers : [];
        const nextGroupTyping = res.groupTyping && typeof res.groupTyping === 'object' ? res.groupTyping : {};
        setTypingPeers(nextTypingPeers);
        setGroupTyping(nextGroupTyping);

        if (typingClearTimerRef.current !== null) {
          window.clearTimeout(typingClearTimerRef.current);
          typingClearTimerRef.current = null;
        }
        if (nextTypingPeers.length > 0 || Object.keys(nextGroupTyping).length > 0) {
          typingClearTimerRef.current = window.setTimeout(() => {
            setTypingPeers([]);
            setGroupTyping({});
          }, 5000);
        }

        if (Array.isArray(res.incoming) && res.incoming.length > 0) {
          void applyIncomingEvents(res.incoming);
        }
      } catch {
        // silent offline resilience
      }
    };
    void syncNow();
    const timer = window.setInterval(syncNow, 3000);
    return () => {
      active = false;
      window.clearInterval(timer);
      if (typingClearTimerRef.current !== null) {
        window.clearTimeout(typingClearTimerRef.current);
      }
    };
  }, [applyIncomingEvents, onUserUpdate]);

  // Auto-scroll active chat
  const activeMessages = useMemo(
    () => (currentPeerId ? (threads[currentPeerId] || []).filter((m) => !m.gone) : []),
    [currentPeerId, threads]
  );

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: 'smooth' });
  }, [currentPeerId, activeMessages.length, aiBusy]);

  // Compute deterministic SHA-256 E2EE safety code when viewing security lock modal
  useEffect(() => {
    if (!securityDialogOpen || !currentPeerId) return;
    let active = true;
    void computeChatSafetyCode(user.id, currentPeerId, isGroupId(currentPeerId)).then((code) => {
      if (active) setSafetyCode(code);
    });
    return () => {
      active = false;
    };
  }, [securityDialogOpen, currentPeerId, user.id]);

  // Keyboard Escape closes menus & overlays
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setFloatingMenu(null);
        setFocusedAnchor(null);
        setSecurityDialogOpen(false);
        setMediaViewer(null);
        setCameraOpen(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, []);

  const getContactRecord = useCallback(
    (id: string) => contacts.find((c) => c.contactId === id),
    [contacts]
  );

  const getGroupRecord = useCallback(
    (id: string) => groups.find((g) => g.groupId === id),
    [groups]
  );

  const getDisplayName = useCallback(
    (id: string) => {
      if (id === BOT_ID) return DEFAULT_BOT_NAME;
      if (id === SYSTEM_BOT_ID) return 'Bot Penjaga Grup · ID 0';
      if (isGroupId(id)) {
        return groups.find((g) => g.groupId === id)?.name || 'Group';
      }
      const saved = contacts.find((c) => c.contactId === id);
      if (saved?.alias) return saved.alias;
      if (TEAM_META[id]) return TEAM_META[id].name;
      return `ID ${id}`;
    },
    [contacts, groups]
  );

  const openMenuAt = (anchor: HTMLElement, items: FloatingMenuState['items']) => {
    setFocusedAnchor(null);
    const rect = anchor.getBoundingClientRect();
    const menuW = 248;
    const estH = items.length * 50 + 16;
    const x = Math.max(10, Math.min(rect.left, window.innerWidth - menuW - 10));
    const y = rect.bottom + estH > window.innerHeight ? Math.max(10, rect.top - estH - 6) : rect.bottom + 6;
    setFloatingMenu({ x, y, items });
  };

  const openChat = useCallback((peerId: string) => {
    setCurrentPeerId(peerId);
    setUnreadMap((u) => ({ ...u, [peerId]: 0 }));
    setComposerText('');
    setFloatingMenu(null);
    setFocusedAnchor(null);
    setSecurityDialogOpen(false);
  }, []);

  const handleDeleteContact = useCallback(
    (contactId: string) => {
      const label = getDisplayName(contactId);
      setConfirmState({
        title: `Hapus kontak ${label}?`,
        message: `Kontak ID ${contactId} akan dihapus dari daftar kontak Anda. Anda tetap dapat mencarinya lagi kapan saja lewat ID.`,
        confirmLabel: 'Hapus Kontak',
        onConfirm: async () => {
          try {
            await apiFetch(`/api/contacts/${encodeURIComponent(contactId)}`, { method: 'DELETE' });
          } catch {
            // proceed deleting locally even if offline
          }
          setContacts((prev) => {
            const next = prev.filter((c) => c.contactId !== contactId);
            void saveContactsCache(user.id, next);
            return next;
          });
          setDraftIds((prev) => prev.filter((id) => id !== contactId));
          setThreads((prev) => {
            const copy = { ...prev };
            delete copy[contactId];
            return copy;
          });
          await deleteThreadMessages(user.id, contactId);
          if (currentPeerRef.current === contactId) setCurrentPeerId(null);
          showToast(`Kontak ID ${contactId} telah dihapus.`);
        },
      });
    },
    [getDisplayName, showToast, user.id]
  );

  const handleSaveContact = async (contactId: string, alias: string, fav?: boolean) => {
    try {
      const res = await apiFetch<{ contact: SavedContact }>('/api/contacts', {
        method: 'POST',
        body: JSON.stringify({ contactId, alias, fav }),
      });
      setContacts((prev) => {
        const idx = prev.findIndex((c) => c.contactId === contactId);
        let next: SavedContact[];
        if (idx === -1) next = [res.contact, ...prev];
        else {
          next = [...prev];
          next[idx] = res.contact;
        }
        void saveContactsCache(user.id, next);
        return next;
      });
      setDraftIds((prev) => prev.filter((id) => id !== contactId));
      showToast(`Kontak ID ${contactId} disimpan.`);
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Gagal menyimpan kontak.');
    }
  };

  const openContactMenu = (contactId: string, anchor: HTMLElement) => {
    if (contactId === BOT_ID) return;
    const saved = getContactRecord(contactId);
    openMenuAt(anchor, [
      {
        label: 'Buka Chat',
        sub: `ID ${contactId}`,
        icon: <Users className="w-4 h-4" />,
        onClick: () => openChat(contactId),
      },
      {
        label: saved ? 'Ubah Nama Kontak' : 'Simpan Kontak',
        icon: <Edit3 className="w-4 h-4" />,
        onClick: () => setSaveContactTarget(contactId),
      },
      ...(saved
        ? [
            {
              label: saved.fav ? 'Hapus dari Favorit' : 'Jadikan Favorit',
              icon: <Star className="w-4 h-4" />,
              onClick: () => void handleSaveContact(contactId, saved.alias, !saved.fav),
            },
          ]
        : []),
      {
        label: 'Hapus Kontak',
        sub: 'Hapus dari daftar chat',
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        onClick: () => handleDeleteContact(contactId),
      },
    ]);
  };

  const appendMessage = useCallback(
    (peerId: string, msg: ChatMessage) => {
      setThreads((prev) => {
        const existing = prev[peerId] || [];
        if (existing.some((m) => m.id === msg.id)) return prev;
        const nextList = [...existing, msg].slice(-300);
        void saveThreadMessages(user.id, peerId, nextList);
        return { ...prev, [peerId]: nextList };
      });
    },
    [user.id]
  );

  const askXzureAi = async (msg: ChatMessage) => {
    setAiBusy(true);
    try {
      const history = (threads[BOT_ID] || [])
        .filter((m) => !m.gone && m.kind === 'text' && m.text)
        .slice(-20)
        .map((m) => ({ role: m.mine ? 'user' : 'assistant', text: m.text }));

      let imagePayload: { data: string; mimeType: string } | undefined;
      if (msg.kind === 'image' && msg.mediaKey) {
        const blob = await loadMediaBlob(user.id, msg.mediaKey);
        if (blob) {
          imagePayload = {
            data: await blobToDataUrl(blob),
            mimeType: inferMime(blob.type || msg.mime, msg.name, 'image'),
          };
        }
      }

      const data = await apiFetch<{
        reply: string;
        remainingToday?: number;
        dailyLimit?: number;
        isUnlimited?: boolean;
      }>('/api/ai/chat', {
        method: 'POST',
        body: JSON.stringify({
          message: msg.text || '',
          model: aiModel,
          lang,
          history,
          ...(imagePayload ? { image: imagePayload } : {}),
        }),
      });

      if (typeof data.remainingToday === 'number' || data.isUnlimited) {
        onUserUpdate({
          ...user,
          remainingToday: typeof data.remainingToday === 'number' ? data.remainingToday : user.remainingToday,
          dailyLimit: data.dailyLimit ?? user.dailyLimit,
          isUnlimited: data.isUnlimited ?? user.isUnlimited,
        });
      }

      appendMessage(BOT_ID, {
        id: generateUid('ai'),
        kind: 'text',
        text: data.reply,
        at: Date.now(),
        mine: false,
        ok: true,
      });
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Gagal menghubungi XZURE AI.');
    } finally {
      setAiBusy(false);
    }
  };

  const sendMessage = async (payload: Omit<ChatMessage, 'id' | 'at' | 'mine' | 'ok'> & { id?: string }) => {
    if (!currentPeerId) return;
    const peerId = currentPeerId;
    const msg: ChatMessage = {
      ...payload,
      id: payload.id || generateUid('m'),
      at: Date.now(),
      mine: true,
      ok: peerId === BOT_ID,
    };

    appendMessage(peerId, msg);

    if (peerId === BOT_ID) {
      if (msg.kind === 'text' || msg.kind === 'image') {
        await askXzureAi(msg);
      } else if (msg.kind === 'sticker') {
        window.setTimeout(() => {
          appendMessage(BOT_ID, {
            id: generateUid('ai'),
            kind: 'text',
            text: msg.sticker?.snd
              ? 'Stiker audio diterima! Tekan tombol **Putar / Ulang** kapan saja — audio berhenti otomatis setelah sekali putar dan tidak mengulang sendiri.'
              : 'Stiker diterima! Kamu bisa memutar ulang atau menyimpannya di koleksi favorit.',
            at: Date.now(),
            mine: false,
            ok: true,
          });
        }, 320);
      } else if (msg.kind === 'poll') {
        window.setTimeout(() => {
          setThreads((prev) => {
            const updated = (prev[BOT_ID] || []).map((x) =>
              x.id === msg.id && x.poll ? { ...x, poll: { ...x.poll, votesPeer: [0] } } : x
            );
            void saveThreadMessages(user.id, BOT_ID, updated);
            return { ...prev, [BOT_ID]: updated };
          });
        }, 420);
      } else {
        window.setTimeout(() => {
          appendMessage(BOT_ID, {
            id: generateUid('ai'),
            kind: 'text',
            text: 'Saat ini aku dapat menganalisis pesan teks dan foto. Kirim pertanyaan atau gambar untuk kubantu!',
            at: Date.now(),
            mine: false,
            ok: true,
          });
        }, 320);
      }
      return;
    }

    // Relay to group or other user ID via backend server with E2EE AES-256-GCM envelope
    try {
      const isGrp = isGroupId(peerId);
      const endpoint = isGrp
        ? `/api/groups/${encodeURIComponent(peerId)}/send`
        : '/api/messages/send';
      const plainText = msg.text || (msg.kind === 'sticker' ? 'Stiker' : undefined);
      const encEnvelope = plainText ? await encryptRelayEnvelope(plainText, user.id, peerId, isGrp) : null;
      const bodyPayload = isGrp
        ? {
            msgId: msg.id,
            p2pType: 'new',
            kind: msg.kind,
            ...(encEnvelope ? { enc: encEnvelope } : { text: plainText }),
            lat: msg.lat,
            lon: msg.lon,
            cid: msg.cid,
            poll: msg.poll ? { opts: msg.poll.opts, multi: msg.poll.multi } : undefined,
          }
        : {
            targetId: peerId,
            msgId: msg.id,
            p2pType: 'new',
            kind: msg.kind,
            ...(encEnvelope ? { enc: encEnvelope } : { text: plainText }),
            lat: msg.lat,
            lon: msg.lon,
            cid: msg.cid,
            poll: msg.poll ? { opts: msg.poll.opts, multi: msg.poll.multi } : undefined,
          };

      await apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
      });
      setThreads((prev) => {
        const updated = (prev[peerId] || []).map((m) => (m.id === msg.id ? { ...m, ok: true } : m));
        void saveThreadMessages(user.id, peerId, updated);
        return { ...prev, [peerId]: updated };
      });

      // Intercept in-chat Group Bot Commands (.MENU, .BRAT, .DARKTP, .HO, .AD, .ADM, .RADM, .RGB, .OOA, .UOOA)
      if (isGrp && msg.kind === 'text' && msg.text && parseGroupBotCommand(msg.text)) {
        try {
          const botRes = await apiFetch<{
            ok: boolean;
            cmd: 'menu' | 'brat' | 'darktp' | 'ho' | 'ad' | 'adm' | 'radm' | 'rgb' | 'ooa' | 'uooa';
            botMsgId?: string;
            stkMsgId?: string;
            bratText?: string;
            replyText?: string;
            deletedGroupId?: string;
            coupTriggered?: boolean;
            group?: GroupInfo;
          }>(`/api/groups/${encodeURIComponent(peerId)}/bot-command`, {
            method: 'POST',
            body: JSON.stringify({ text: msg.text, lang }),
          });

          if (botRes.cmd === 'rgb' && botRes.deletedGroupId) {
            const gid = botRes.deletedGroupId;
            setGroups((prev) => prev.filter((g) => g.groupId !== gid));
            setThreads((prev) => {
              const copy = { ...prev };
              delete copy[gid];
              return copy;
            });
            await deleteThreadMessages(user.id, gid);
            if (currentPeerRef.current === gid) setCurrentPeerId(null);
            showToast(lang === 'en' ? 'Group permanently deleted.' : 'Grup berhasil dihapus permanen.');
            return;
          }

          if (botRes.group) {
            setGroups((prev) => prev.map((g) => (g.groupId === peerId ? botRes.group! : g)));
          }

          if (botRes.cmd === 'brat' && botRes.bratText) {
            const stkId = botRes.stkMsgId || generateUid('brat');
            const mediaKey = `msg:${peerId}:${stkId}`;
            const blob = await generateBratStickerBlob(botRes.bratText);
            await saveMediaBlob(user.id, mediaKey, blob);
            appendMessage(peerId, {
              id: stkId,
              kind: 'sticker',
              name: `Brat: ${botRes.bratText.slice(0, 18)}`,
              at: Date.now(),
              mine: false,
              ok: true,
              fromId: SYSTEM_BOT_ID,
              isSystemBot: true,
              bratText: botRes.bratText,
              mediaKey,
              sticker: { vid: false, snd: false, mime: 'image/png', loop: false },
            });
          } else if (botRes.replyText) {
            appendMessage(peerId, {
              id: botRes.botMsgId || generateUid('bot'),
              kind: 'text',
              text: botRes.replyText,
              at: Date.now(),
              mine: false,
              ok: true,
              fromId: SYSTEM_BOT_ID,
              isSystemBot: true,
            });
          }

          if (botRes.coupTriggered) {
            showToast(
              lang === 'en'
                ? 'Anti-Coup triggered! You were demoted to Member.'
                : 'Anti-Kudeta aktif! Jabatan Anda diturunkan menjadi Member.'
            );
          }
        } catch (botErr) {
          if (botErr instanceof ApiError && botErr.status === 401) return;
          showToast(botErr instanceof ApiError ? botErr.message : 'Perintah bot gagal dijalankan.');
        }
      }
    } catch (err) {
      if (err instanceof ApiError && err.status === 401) return;
      showToast(err instanceof ApiError ? err.message : 'Gagal mengirim pesan.');
    }
  };

  const handleSendText = (e: React.FormEvent) => {
    e.preventDefault();
    const maxLen = getMaxCharsForRole(user.role);
    const trimmed = composerText.trim().slice(0, maxLen);
    if (!trimmed) return;
    setComposerText('');
    void sendMessage({ kind: 'text', text: trimmed });
  };

  const handleSendSticker = async (item: StickerLibraryItem) => {
    if (!currentPeerId) return;
    const msgId = generateUid('m');
    const mediaKey = `stk:${item.id}`;
    const audioKey = item.snd ? `stk:${item.id}:a` : undefined;
    await sendMessage({
      id: msgId,
      kind: 'sticker',
      name: item.name,
      mediaKey,
      audioKey,
      sticker: {
        vid: item.vid,
        snd: item.snd,
        mime: item.mime,
        amime: item.amime,
        loop: false,
      },
    });
  };

  const handleFileChange = async (e: React.ChangeEvent<HTMLInputElement>) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file || !currentPeerId) return;
    if (file.size > MAX_FILE_BYTES) {
      showToast(t.maxFileToast);
      return;
    }

    const rawKind = pendingFileKindRef.current;
    const finalKind: 'image' | 'video' | 'audio' | 'file' =
      rawKind === 'media' ? (isVideoFile(file) ? 'video' : 'image') : rawKind;

    try {
      const mime = inferMime(file.type, file.name, finalKind);
      const blob =
        finalKind === 'image' ? await compressImageBlob(file) : new Blob([file], { type: mime });
      const msgId = generateUid('m');
      const mediaKey = `msg:${currentPeerId}:${msgId}`;
      await saveMediaBlob(user.id, mediaKey, blob);
      await sendMessage({
        id: msgId,
        kind: finalKind,
        name: file.name,
        size: blob.size,
        mime: blob.type || mime,
        mediaKey,
      });
    } catch {
      showToast('Berkas tidak dapat dibaca.');
    }
  };

  const handleCameraCapture = async (blob: Blob) => {
    if (!currentPeerId) return;
    const msgId = generateUid('m');
    const mediaKey = `msg:${currentPeerId}:${msgId}`;
    await saveMediaBlob(user.id, mediaKey, blob);
    await sendMessage({
      id: msgId,
      kind: 'image',
      name: 'kamera.jpg',
      size: blob.size,
      mime: 'image/jpeg',
      mediaKey,
    });
  };

  const handleSendLocation = () => {
    if (!navigator.geolocation) {
      showToast('Geolokasi tidak didukung di browser ini.');
      return;
    }
    showToast('Mengambil lokasi…');
    navigator.geolocation.getCurrentPosition(
      (pos) => {
        void sendMessage({
          kind: 'loc',
          lat: pos.coords.latitude,
          lon: pos.coords.longitude,
        });
      },
      (err) =>
        showToast(
          err.code === 1
            ? 'Izin lokasi ditolak di browser.'
            : 'Lokasi tidak dapat diambil. Pastikan GPS aktif.'
        ),
      { enableHighAccuracy: true, timeout: 12000 }
    );
  };

  const handleVotePoll = (msg: ChatMessage, optionIndex: number) => {
    if (!currentPeerId || !msg.poll) return;
    const prevVotes = msg.poll.votesMe;
    const nextVotes = prevVotes.includes(optionIndex)
      ? prevVotes.filter((i) => i !== optionIndex)
      : msg.poll.multi
        ? [...prevVotes, optionIndex]
        : [optionIndex];

    setThreads((prev) => {
      const updated = (prev[currentPeerId] || []).map((m) =>
        m.id === msg.id && m.poll ? { ...m, poll: { ...m.poll, votesMe: nextVotes } } : m
      );
      void saveThreadMessages(user.id, currentPeerId, updated);
      return { ...prev, [currentPeerId]: updated };
    });

    if (currentPeerId !== BOT_ID) {
      const endpoint = isGroupId(currentPeerId)
        ? `/api/groups/${encodeURIComponent(currentPeerId)}/send`
        : '/api/messages/send';
      const bodyPayload = isGroupId(currentPeerId)
        ? {
            msgId: msg.id,
            p2pType: 'vote',
            poll: { opts: msg.poll.opts, multi: msg.poll.multi, sel: nextVotes },
          }
        : {
            targetId: currentPeerId,
            msgId: msg.id,
            p2pType: 'vote',
            poll: { opts: msg.poll.opts, multi: msg.poll.multi, sel: nextVotes },
          };
      void apiFetch(endpoint, {
        method: 'POST',
        body: JSON.stringify(bodyPayload),
      }).catch(() => {});
    }
  };

  const handleGroupPinAction = async (groupId: string, subAction: 'pin' | 'unpin', msg?: ChatMessage) => {
    try {
      const res = await apiFetch<{ ok: boolean; group: GroupInfo | null }>(
        `/api/groups/${encodeURIComponent(groupId)}/action`,
        {
          method: 'POST',
          body: JSON.stringify(
            subAction === 'pin' && msg
              ? { subAction: 'pin', msgId: msg.id, text: (msg.text || previewMessage(msg)).slice(0, 240) }
              : { subAction: 'unpin' }
          ),
        }
      );
      if (res.group) {
        setGroups((prev) => prev.map((g) => (g.groupId === groupId ? res.group! : g)));
      }
      showToast(
        subAction === 'pin'
          ? lang === 'en'
            ? 'Message pinned.'
            : 'Pesan disematkan.'
          : lang === 'en'
            ? 'Message unpinned.'
            : 'Sematan dilepas.'
      );
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'Gagal memperbarui sematan.');
    }
  };

  const handleMessageMenu = (msg: ChatMessage, anchor: HTMLElement) => {
    if (!currentPeerId || msg.isSystemBot) return;
    const peerId = currentPeerId;
    const activeGrp = isGroupId(peerId) ? getGroupRecord(peerId) : undefined;
    const canPin = Boolean(
      activeGrp && (user.id === activeGrp.ownerId || user.role === 'OWNER' || activeGrp.admins.includes(user.id))
    );
    if (!msg.mine && !canPin) return;

    const menuItems: FloatingMenuState['items'] = [];
    if (canPin && activeGrp) {
      const isPinned = activeGrp.pinnedMsg?.id === msg.id;
      menuItems.push({
        label: isPinned ? t.unpinMsg : t.pinMsg,
        icon: <Pin className="w-4 h-4" />,
        onClick: () => void handleGroupPinAction(peerId, isPinned ? 'unpin' : 'pin', msg),
      });
    }
    if (msg.mine && msg.kind === 'text') {
      menuItems.push({
        label: t.editMsg,
        sub: t.editMsgSub,
        icon: <Edit3 className="w-4 h-4" />,
        onClick: () => setEditTarget(msg),
      });
    }
    if (msg.mine) {
      menuItems.push({
        label: t.delMe,
        sub: t.delMeSub,
        icon: <Trash2 className="w-4 h-4" />,
        onClick: () => {
          setThreads((prev) => {
            const updated = (prev[peerId] || []).filter((m) => m.id !== msg.id);
            void saveThreadMessages(user.id, peerId, updated);
            return { ...prev, [peerId]: updated };
          });
        },
      });
    }
    if (msg.mine) {
      menuItems.push({
        label: t.delAll,
        sub:
          peerId === BOT_ID
            ? lang === 'en'
              ? 'Remove from this AI conversation'
              : 'Hapus dari percakapan AI ini'
            : t.delAllSub,
        icon: <Trash2 className="w-4 h-4" />,
        danger: true,
        onClick: () => {
          setConfirmState({
            title: lang === 'en' ? 'Delete for Everyone?' : 'Hapus untuk Semua Orang?',
            message:
              peerId === BOT_ID
                ? lang === 'en'
                  ? 'This message will be permanently removed from your XZURE AI chat.'
                  : 'Pesan ini akan dihapus permanen dari percakapan XZURE AI ini.'
                : lang === 'en'
                  ? 'This message will be removed for you and everyone in this chat.'
                  : 'Pesan ini akan dihapus di layar Anda dan di perangkat penerima.',
            confirmLabel: t.delAll,
            onConfirm: async () => {
              setThreads((prev) => {
                const updated = (prev[peerId] || []).filter((m) => m.id !== msg.id);
                void saveThreadMessages(user.id, peerId, updated);
                return { ...prev, [peerId]: updated };
              });
              if (peerId !== BOT_ID) {
                const endpoint = isGroupId(peerId)
                  ? `/api/groups/${encodeURIComponent(peerId)}/send`
                  : '/api/messages/send';
                await apiFetch(endpoint, {
                  method: 'POST',
                  body: JSON.stringify(
                    isGroupId(peerId)
                      ? { msgId: msg.id, p2pType: 'delete' }
                      : { targetId: peerId, msgId: msg.id, p2pType: 'delete' }
                  ),
                }).catch(() => {});
              }
            },
          });
        },
      });
    }
    if (menuItems.length > 0) {
      const r = anchor.getBoundingClientRect();
      openMenuAt(anchor, menuItems);
      setFocusedAnchor({
        msg,
        rect: {
          top: r.top,
          left: r.left,
          right: r.right,
          bottom: r.bottom,
          width: r.width,
          height: r.height,
        },
      });
    }
  };

  const handleCopyMyId = async () => {
    try {
      await navigator.clipboard.writeText(user.id);
      showToast(`ID ${user.id} disalin!`);
    } catch {
      showToast(`ID kamu: ${user.id}`);
    }
  };

  const handleStartChatFromResult = (found: PublicContactResult) => {
    if (!contacts.some((c) => c.contactId === found.id) && !draftIds.includes(found.id)) {
      setDraftIds((prev) => [found.id, ...prev]);
    }
    openChat(found.id);
  };

  const handleQuickSearchId = async (idStr: string) => {
    const check = validateContactSearchId(idStr, user.id);
    if (!check.ok) {
      showToast(check.error);
      return;
    }
    try {
      const found = await apiFetch<PublicContactResult>(
        `/api/users/search?id=${encodeURIComponent(check.targetId)}`
      );
      handleStartChatFromResult(found);
      setSearchQuery('');
    } catch (err) {
      showToast(err instanceof ApiError ? err.message : 'ID tidak ditemukan.');
    }
  };

  // Combine saved contacts + draft peer IDs + groups + pinned XZURE AI
  const sidebarItems = useMemo(() => {
    const savedIds = contacts.map((c) => c.contactId);
    const groupIds = groups.map((g) => g.groupId);
    const mergedIds = Array.from(new Set([BOT_ID, ...groupIds, ...savedIds, ...draftIds]));
    const q = searchQuery.trim().toLowerCase();

    return mergedIds
      .filter((id) => {
        const isGrp = isGroupId(id);
        const saved = contacts.find((c) => c.contactId === id);
        const label = getDisplayName(id);
        if (q && !(label + ' ' + id).toLowerCase().includes(q)) return false;
        if (filter === 'groups' && !isGrp) return false;
        if (filter === 'fav' && id !== BOT_ID && !saved?.fav) return false;
        if (filter === 'unread' && !(unreadMap[id] > 0)) return false;
        return true;
      })
      .sort((a, b) => {
        if (a === BOT_ID) return -1;
        if (b === BOT_ID) return 1;
        const lastA = (threads[a] || []).filter((m) => !m.gone).at(-1)?.at || 0;
        const lastB = (threads[b] || []).filter((m) => !m.gone).at(-1)?.at || 0;
        return lastB - lastA;
      });
  }, [contacts, draftIds, filter, getDisplayName, groups, searchQuery, threads, unreadMap]);

  const unreadCountTotal = Object.values(unreadMap).filter((n) => n > 0).length;
  const searchLooksLikeValidOtherId = validateContactSearchId(searchQuery, user.id);
  const activeGroup = currentPeerId && isGroupId(currentPeerId) ? getGroupRecord(currentPeerId) : undefined;
  const activeIsGroup = Boolean(activeGroup);
  const activeSaved = currentPeerId && !activeIsGroup ? getContactRecord(currentPeerId) : undefined;
  const activeIsDraft = Boolean(
    currentPeerId && currentPeerId !== BOT_ID && !activeIsGroup && !activeSaved
  );
  const activeIsTyping = Boolean(
    currentPeerId &&
      currentPeerId !== BOT_ID &&
      (activeIsGroup
        ? (groupTyping[currentPeerId] || []).length > 0
        : typingPeers.includes(currentPeerId))
  );
  const canManageActiveGroup = Boolean(
    activeGroup &&
      (user.id === activeGroup.ownerId || user.role === 'OWNER' || activeGroup.admins.includes(user.id))
  );
  const activeGroupSendCheck = activeGroup
    ? canSendInGroup({ userId: user.id, userRole: user.role, group: activeGroup })
    : { allowed: true as const };

  // Build message list with date dividers
  const messagesWithDividers = useMemo(() => {
    const out: Array<{ type: 'divider'; label: string; key: string } | { type: 'msg'; msg: ChatMessage }> = [];
    let lastDay = '';
    for (const m of activeMessages) {
      const day = formatDateDivider(m.at);
      if (day !== lastDay) {
        lastDay = day;
        out.push({ type: 'divider', label: day, key: `d_${day}` });
      }
      out.push({ type: 'msg', msg: m });
    }
    return out;
  }, [activeMessages]);

  return (
    <main className="relative z-10 h-dvh w-full max-w-[1680px] mx-auto p-2 sm:p-4 grid grid-cols-1 md:grid-cols-[minmax(320px,31%)_1fr] gap-3 sm:gap-4">
      {/* Sidebar */}
      <aside
        className={`xz-glass-sidebar rounded-[26px] sm:rounded-[32px] min-h-0 flex flex-col relative overflow-hidden ${
          currentPeerId ? 'hidden md:flex' : 'flex'
        }`}
      >
        <header className="flex items-center gap-1.5 px-3 sm:px-4 py-3 min-h-[60px]">
          <div className="flex items-center gap-2 flex-1 min-w-0">
            <XZLogo className="w-8 h-8 sm:w-9 sm:h-9 shrink-0" />
            <h1 className="text-[19px] sm:text-[21px] font-extrabold text-[var(--ink)] tracking-tight truncate">
              XZChat
            </h1>
          </div>
          <button
            type="button"
            onClick={() => setCreateGroupOpen(true)}
            aria-label={t.newGroupBtn}
            title={t.newGroupBtn}
            className="xz-btn-icon w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink)] cursor-pointer shrink-0"
          >
            <Users className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={() => setAddContactOpen(true)}
            aria-label={t.findIdBtn}
            title={t.findIdBtn}
            className="xz-btn-icon w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink)] cursor-pointer shrink-0"
          >
            <UserPlus className="w-4 h-4" />
          </button>
          <button
            type="button"
            onClick={(e) => {
              openMenuAt(e.currentTarget, [
                {
                  label: t.findIdBtn,
                  sub: lang === 'en' ? 'Connect another user ID' : 'Hubungi ID pengguna lain',
                  icon: <UserPlus className="w-4 h-4" />,
                  onClick: () => setAddContactOpen(true),
                },
                {
                  label: t.newGroupBtn,
                  sub: t.botActiveShort,
                  icon: <Users className="w-4 h-4" />,
                  onClick: () => setCreateGroupOpen(true),
                },
                {
                  label: t.settingsBtn,
                  sub: lang === 'en' ? 'Account, language & security' : 'Akun, bahasa & keamanan',
                  icon: <Settings className="w-4 h-4" />,
                  onClick: () => setSettingsOpen(true),
                },
                {
                  label: t.markAllRead,
                  icon: <CheckCheck className="w-4 h-4" />,
                  onClick: () => setUnreadMap({}),
                },
                {
                  label: t.logoutBtn,
                  icon: <LogOut className="w-4 h-4" />,
                  danger: true,
                  onClick: onLogout,
                },
              ]);
            }}
            aria-label="Menu utama"
            className="xz-btn-icon w-9 h-9 rounded-full flex items-center justify-center text-[var(--ink)] cursor-pointer shrink-0"
          >
            <MoreVertical className="w-4 h-4" />
          </button>
        </header>

        {/* Current User Profile Bar */}
        <button
          type="button"
          onClick={() => void handleCopyMyId()}
          className="mx-3 mb-2.5 px-3 py-2.5 rounded-2xl bg-white/65 hover:bg-white/85 border border-white/90 shadow-[inset_0_1px_0_#fff] flex items-center gap-3 text-left transition cursor-pointer"
          title="Ketuk untuk menyalin ID Anda"
        >
          <div
            className="w-10 h-10 rounded-full flex items-center justify-center font-extrabold text-white text-[15px] border-2 border-white/90 shadow shrink-0"
            style={{
              background: `linear-gradient(145deg, hsl(${getAvatarHue(user.id)} 65% 52%), hsl(${getAvatarHue(user.id)} 70% 34%))`,
            }}
          >
            {getAvatarInitial(user.name, user.id)}
          </div>
          <div className="min-w-0 flex-1">
            <div className="flex items-center gap-1.5 min-w-0">
              <span className="font-extrabold text-[14px] text-[var(--ink)] truncate">{user.name}</span>
              <RoleInlineLabel id={user.id} role={user.role} />
            </div>
            <div className="text-[12px] text-[var(--mute)] font-mono-id">
              ID {user.id}
            </div>
          </div>
        </button>

        {/* Search Bar + Filter Tabs */}
        <div className="px-3 pb-2.5 grid gap-2">
          <div className="relative">
            <Search className="w-4 h-4 text-[var(--mute)] absolute left-3.5 top-1/2 -translate-y-1/2 pointer-events-none" />
            <input
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              placeholder={t.searchPlaceholder}
              aria-label={t.searchPlaceholder}
              className="xz-field w-full min-h-[44px] rounded-2xl pl-10 pr-3 text-[13.5px] font-semibold"
            />
          </div>

          {/* Direct ID Search Action when typing a valid numeric ID */}
          {searchQuery.trim() && searchLooksLikeValidOtherId.ok && (
            <button
              type="button"
              onClick={() => void handleQuickSearchId(searchQuery)}
              className="xz-btn-primary w-full min-h-[40px] rounded-xl text-[12.5px] font-bold flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <Search className="w-3.5 h-3.5" />
              {t.searchAndConnect(searchLooksLikeValidOtherId.targetId)}
            </button>
          )}
          {searchQuery.trim() && !searchLooksLikeValidOtherId.ok && /^\d+$/.test(searchQuery.trim()) && (
            <div className="text-[11.5px] font-bold text-[#96102b] px-1">
              {searchLooksLikeValidOtherId.error}
            </div>
          )}

          <div className="flex items-center gap-1.5 flex-wrap">
            {(
              [
                ['all', t.filterAll],
                ['unread', `${t.filterUnread}${unreadCountTotal ? ` ${unreadCountTotal}` : ''}`],
                ['fav', t.filterFav],
                ['groups', t.filterGroups],
              ] as const
            ).map(([k, label]) => (
              <button
                key={k}
                type="button"
                onClick={() => setFilter(k)}
                className={`min-h-[34px] px-3 rounded-full text-[12px] font-bold transition cursor-pointer whitespace-nowrap ${
                  filter === k
                    ? 'xz-btn-primary'
                    : 'bg-white/60 text-[var(--ink-soft)] border border-white/80 hover:bg-white/85'
                }`}
              >
                {label}
              </button>
            ))}
          </div>
        </div>

        {/* Official WhatsApp Channel Card in Home Chat List */}
        <WhatsAppChannelCard
          variant="sidebar"
          href={config.whatsappChannelUrl}
          title={t.waSideTitle}
          subtitle={t.waSideSub}
          actionLabel={t.waSideBtn}
        />

        {/* Contact / Group / Chat List */}
        <div className="flex-1 overflow-y-auto xz-scroll px-2.5 pb-28 md:pb-20 flex flex-col gap-1.5">
          {sidebarItems.map((id) => {
            const isBot = id === BOT_ID;
            const isGrp = isGroupId(id);
            const grp = isGrp ? getGroupRecord(id) : undefined;
            const saved = isGrp ? undefined : getContactRecord(id);
            const label = getDisplayName(id);
            const last = (threads[id] || []).filter((m) => !m.gone).at(-1);
            const unread = unreadMap[id] || 0;
            const isSelected = id === currentPeerId;
            const role = isBot || isGrp ? undefined : saved?.role || TEAM_META[id]?.role;
            const rowIsTyping = isGrp
              ? (groupTyping[id] || []).length > 0
              : !isBot && typingPeers.includes(id);

            return (
              <div
                key={id}
                onContextMenu={(e) => {
                  if (isBot || isGrp) return;
                  e.preventDefault();
                  openContactMenu(id, e.currentTarget);
                }}
                onTouchStart={(e) => {
                  if (isBot || isGrp) return;
                  const target = e.currentTarget;
                  if (contactLongPressRef.current) window.clearTimeout(contactLongPressRef.current);
                  contactLongPressRef.current = window.setTimeout(() => {
                    openContactMenu(id, target);
                  }, 480);
                }}
                onTouchMove={() => {
                  if (contactLongPressRef.current) {
                    window.clearTimeout(contactLongPressRef.current);
                    contactLongPressRef.current = null;
                  }
                }}
                onTouchEnd={() => {
                  if (contactLongPressRef.current) {
                    window.clearTimeout(contactLongPressRef.current);
                    contactLongPressRef.current = null;
                  }
                }}
                className={`group relative rounded-[20px] flex items-center gap-0.5 transition ${
                  isSelected
                    ? 'bg-white shadow-[0_8px_22px_-12px_rgba(0,48,31,0.34)] border border-white'
                    : 'bg-white/48 hover:bg-white/78 border border-white/60'
                }`}
              >
                <button
                  type="button"
                  onClick={() => openChat(id)}
                  className="flex-1 min-w-0 flex items-center gap-3 p-3 text-left cursor-pointer"
                >
                  <div
                    className={`w-12 h-12 rounded-full flex items-center justify-center font-extrabold text-white text-[17px] shrink-0 ${
                      isBot
                        ? 'xz-ai-av'
                        : isGrp
                          ? 'bg-gradient-to-br from-[#059669] to-[#00543c] border-2 border-white/90 shadow'
                          : 'border-2 border-white/90 shadow'
                    }`}
                    style={
                      isBot || isGrp
                        ? undefined
                        : {
                            background: `linear-gradient(145deg, hsl(${getAvatarHue(id)} 65% 52%), hsl(${getAvatarHue(id)} 70% 34%))`,
                          }
                    }
                  >
                    {isBot ? (
                      <AiSparkIcon className="w-6 h-6" />
                    ) : isGrp ? (
                      <Users className="w-5.5 h-5.5" />
                    ) : (
                      getAvatarInitial(label, id)
                    )}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 min-w-0">
                        <span className="font-extrabold text-[14.5px] text-[var(--ink)] truncate">{label}</span>
                        {isGrp && grp?.botEnabled && (
                          <span
                            title={t.botActiveShort}
                            className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#ecfdf5] text-[#059669] shrink-0"
                          >
                            <Bot className="w-3 h-3" />
                          </span>
                        )}
                        <RoleInlineLabel id={id} role={role} />
                      </span>
                      <span className="text-[11px] font-mono-id text-[var(--mute)] shrink-0">
                        {last ? formatTimeShort(last.at) : ''}
                      </span>
                    </div>
                    <div className="flex items-center justify-between gap-2 mt-0.5">
                      {rowIsTyping ? (
                        <span className="xz-typing-text text-[12.5px] truncate">
                          {t.typing}
                        </span>
                      ) : (
                        <span className="text-[12.5px] text-[var(--mute)] truncate">
                          {last?.mine ? '✓ ' : ''}
                          {isGrp && !last && grp
                            ? t.groupMembersCount(grp.members.length)
                            : previewMessage(last)}
                        </span>
                      )}
                      {unread > 0 && (
                        <span className="min-w-[20px] h-5 px-1.5 rounded-full bg-[#00684a] text-white text-[11px] font-bold font-mono-id flex items-center justify-center shrink-0">
                          {unread}
                        </span>
                      )}
                    </div>
                  </div>
                </button>

                {/* Contact options trigger (placed cleanly beside button with zero overlap) */}
                {!isBot && !isGrp && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      openContactMenu(id, e.currentTarget);
                    }}
                    aria-label={`Opsi kontak ${label}`}
                    className="mr-1.5 w-8 h-8 rounded-full bg-white/75 hover:bg-white text-[var(--ink-soft)] shadow-sm flex items-center justify-center shrink-0 transition cursor-pointer"
                  >
                    <MoreVertical className="w-4 h-4" />
                  </button>
                )}
              </div>
            );
          })}

          {sidebarItems.length === 0 && (
            <div className="rounded-2xl bg-white/55 border border-white/70 p-5 text-center text-[13px] font-semibold text-[var(--mute)]">
              {t.emptyContacts}
            </div>
          )}
        </div>

        {/* Floating Quick Actions */}
        <button
          type="button"
          onClick={() => openChat(BOT_ID)}
          aria-label="Buka XZURE AI"
          title="Chat dengan XZURE AI"
          className="xz-ai-av absolute right-4 bottom-[82px] md:bottom-4 w-12 h-12 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition z-10"
        >
          <AiSparkIcon className="w-6 h-6" />
        </button>

        <button
          type="button"
          onClick={() => setAddContactOpen(true)}
          aria-label="Cari ID baru"
          className="xz-btn-primary md:hidden absolute right-4 bottom-4 w-14 h-14 rounded-full flex items-center justify-center cursor-pointer z-10 shadow-lg"
        >
          <Plus className="w-6 h-6" />
        </button>
      </aside>

      {/* Main Chat Pane */}
      <section
        className={`rounded-[26px] sm:rounded-[32px] min-h-0 flex flex-col relative overflow-hidden ${
          currentPeerId ? 'flex' : 'hidden md:flex'
        }`}
        style={{ background: 'linear-gradient(155deg, rgba(255,255,255,0.22), rgba(255,255,255,0.06) 45%)' }}
      >
        {!currentPeerId ? (
          <div className="m-auto xz-glass rounded-[34px] p-10 max-w-[440px] w-[90%] text-center flex flex-col items-center gap-4">
            <XZLogo className="w-[74px] h-[74px]" />
            <h2 className="text-[28px] font-extrabold text-[var(--ink)] tracking-tight">XZChat</h2>
            <p className="text-[14.5px] text-[var(--mute)] leading-relaxed">{t.welcomeDesc}</p>
            <div className="flex flex-wrap justify-center gap-2.5 pt-1">
              <button
                type="button"
                onClick={() => openChat(BOT_ID)}
                className="xz-btn-primary px-5 min-h-[44px] rounded-2xl text-[13.5px] font-bold cursor-pointer"
              >
                {t.openAiBtn}
              </button>
              <button
                type="button"
                onClick={() => setCreateGroupOpen(true)}
                className="px-5 min-h-[44px] rounded-2xl bg-white/85 hover:bg-white border border-white text-[13.5px] font-bold text-[var(--ink)] inline-flex items-center gap-1.5 cursor-pointer"
              >
                <Users className="w-4 h-4" />
                {t.newGroupBtn}
              </button>
            </div>
          </div>
        ) : (
          <div className="flex flex-col h-full min-h-0">
            {/* Chat Room Header */}
            <header className="xz-glass m-2 sm:m-2.5 mb-1.5 rounded-[22px] sm:rounded-[24px] px-2.5 sm:px-3 py-2 flex items-center gap-2 sm:gap-2.5 min-w-0">
              <button
                type="button"
                onClick={() => setCurrentPeerId(null)}
                aria-label="Kembali ke daftar chat"
                className="xz-btn-icon md:hidden w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
              >
                <ArrowLeft className="w-4 h-4" />
              </button>

              <div
                onClick={() => {
                  if (activeIsGroup && canManageActiveGroup) setGroupInfoOpen(true);
                }}
                className={`w-11 h-11 rounded-full flex items-center justify-center font-extrabold text-white shrink-0 ${
                  currentPeerId === BOT_ID
                    ? 'xz-ai-av'
                    : activeIsGroup
                      ? `bg-gradient-to-br from-[#059669] to-[#00543c] border-2 border-white/90 shadow ${
                          canManageActiveGroup ? 'cursor-pointer' : ''
                        }`
                      : 'border-2 border-white/90 shadow'
                }`}
                style={
                  currentPeerId === BOT_ID || activeIsGroup
                    ? undefined
                    : {
                        background: `linear-gradient(145deg, hsl(${getAvatarHue(currentPeerId)} 65% 52%), hsl(${getAvatarHue(currentPeerId)} 70% 34%))`,
                      }
                }
              >
                {currentPeerId === BOT_ID ? (
                  <AiSparkIcon className="w-5.5 h-5.5" />
                ) : activeIsGroup ? (
                  <Users className="w-5 h-5" />
                ) : (
                  getAvatarInitial(getDisplayName(currentPeerId), currentPeerId)
                )}
              </div>

              <div
                onClick={() => {
                  if (activeIsGroup && canManageActiveGroup) setGroupInfoOpen(true);
                }}
                className={`min-w-0 flex-1 ${activeIsGroup && canManageActiveGroup ? 'cursor-pointer' : ''}`}
              >
                <div className="flex items-center gap-1.5 min-w-0">
                  <span className="font-extrabold text-[15px] text-[var(--ink)] truncate">
                    {getDisplayName(currentPeerId)}
                  </span>
                  {activeIsGroup && activeGroup?.botEnabled && (
                    <span
                      title={lang === 'en' ? 'Anti-Coup Bot On' : 'Bot Anti-Kudeta Aktif'}
                      className="inline-flex items-center gap-1 rounded-full bg-[#ecfdf5] border border-[#10b981]/30 px-1.5 sm:px-2 py-0.5 text-[10px] font-extrabold text-[#047857] shrink-0"
                    >
                      <Bot className="w-3 h-3" />
                      <span className="hidden sm:inline">{lang === 'en' ? 'Anti-Coup' : 'Anti-Kudeta'}</span>
                    </span>
                  )}
                  {activeIsGroup && activeGroup?.onlyAdminChat && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#fff7ed] border border-[#f97316]/35 px-2 py-0.5 text-[10px] font-extrabold text-[#9a3412] shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      {lang === 'en' ? 'OOA' : 'OOA'}
                    </span>
                  )}
                  {!activeIsGroup && (
                    <RoleInlineLabel
                      id={currentPeerId}
                      role={activeSaved?.role || TEAM_META[currentPeerId]?.role}
                    />
                  )}
                </div>
                <div className="flex items-center gap-1.5 text-[11.5px] sm:text-[12px] min-w-0">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setSecurityDialogOpen(true);
                    }}
                    aria-label={t.e2eLockTitle}
                    title={t.e2eLockTitle}
                    className="inline-flex items-center justify-center w-5 h-5 rounded-full bg-[#ecfdf5] text-[#059669] hover:bg-[#d1fae5] shrink-0 cursor-pointer"
                  >
                    <Lock className="w-2.5 h-2.5" />
                  </button>
                  <div className="truncate min-w-0">
                    {currentPeerId === BOT_ID ? (
                      aiBusy ? (
                        <span className="xz-typing-text inline-flex items-center gap-1">
                          {t.typing}
                        </span>
                      ) : (
                        <span className="text-[var(--mute)]">
                          {t.aiSubtitle(user.remainingToday, user.dailyLimit, user.role)}
                        </span>
                      )
                    ) : activeIsTyping ? (
                      <span className="xz-typing-text inline-flex items-center gap-1">
                        {t.typing}
                      </span>
                    ) : activeIsGroup && activeGroup ? (
                      <span className="text-[var(--mute)]">
                        {t.groupMembersCount(activeGroup.members.length)} ·{' '}
                        {activeGroup.botEnabled ? t.botActiveShort : t.botOffShort}
                      </span>
                    ) : (
                      <span className="text-[var(--mute)]">
                        {activeIsDraft ? t.draftPrefix : ''}
                        ID {currentPeerId} · {t.onlineVault}
                      </span>
                    )}
                  </div>
                </div>
              </div>

              {currentPeerId === BOT_ID && (
                <select
                  aria-label={t.settingsAiModel}
                  value={aiModel}
                  onChange={(e) => {
                    const next = e.target.value as AiModelId;
                    setAiModel(next);
                    void savePref(user.id, 'aiModel', next);
                    const label = AI_MODELS.find((m) => m.id === next)?.label || next;
                    showToast(`Model AI: ${label}`);
                  }}
                  className="hidden sm:block h-9 rounded-full bg-white/90 border border-white px-3 text-[12px] font-bold text-[var(--ink)] cursor-pointer shadow-sm"
                >
                  {AI_MODELS.map((m) => (
                    <option key={m.id} value={m.id}>
                      {m.label}
                    </option>
                  ))}
                </select>
              )}

              {activeIsGroup && canManageActiveGroup && (
                <button
                  type="button"
                  onClick={() => setGroupInfoOpen(true)}
                  className="xz-btn-icon h-9 px-3 rounded-full text-[12px] font-bold inline-flex items-center gap-1.5 cursor-pointer shrink-0"
                >
                  <Users className="w-3.5 h-3.5" />
                  <span className="hidden sm:inline">{lang === 'en' ? 'Info' : 'Info'}</span>
                </button>
              )}

              {activeIsDraft && (
                <button
                  type="button"
                  onClick={() => setSaveContactTarget(currentPeerId)}
                  className="xz-btn-primary h-9 px-3.5 rounded-xl text-[12px] font-bold whitespace-nowrap cursor-pointer shrink-0"
                >
                  {t.saveBtn}
                </button>
              )}

              <button
                type="button"
                onClick={(e) => {
                  const peer = currentPeerId;
                  const saved = getContactRecord(peer);
                  openMenuAt(e.currentTarget, [
                    ...(isGroupId(peer)
                      ? canManageActiveGroup
                        ? [
                            {
                              label: t.groupInfoTitle,
                              sub: t.botActiveShort,
                              icon: <Users className="w-4 h-4" />,
                              onClick: () => setGroupInfoOpen(true),
                            },
                          ]
                        : [
                            {
                              label: t.groupLeaveBtn,
                              icon: <LogOut className="w-4 h-4" />,
                              danger: true,
                              onClick: () =>
                                setConfirmState({
                                  title: t.groupLeaveBtn,
                                  message: t.groupLeaveConfirm,
                                  confirmLabel: t.groupLeaveBtn,
                                  onConfirm: async () => {
                                    try {
                                      await apiFetch(`/api/groups/${encodeURIComponent(peer)}/action`, {
                                        method: 'POST',
                                        body: JSON.stringify({ subAction: 'leave' }),
                                      });
                                      setGroups((prev) => prev.filter((g) => g.groupId !== peer));
                                      setThreads((prev) => {
                                        const copy = { ...prev };
                                        delete copy[peer];
                                        return copy;
                                      });
                                      await deleteThreadMessages(user.id, peer);
                                      if (currentPeerRef.current === peer) setCurrentPeerId(null);
                                      showToast(lang === 'en' ? 'You left the group.' : 'Anda keluar dari grup.');
                                    } catch (err) {
                                      showToast(err instanceof ApiError ? err.message : 'Gagal keluar dari grup.');
                                    }
                                  },
                                }),
                            },
                          ]
                      : peer !== BOT_ID
                        ? [
                            {
                              label: saved ? t.renameContact : t.saveContact,
                              icon: <Edit3 className="w-4 h-4" />,
                              onClick: () => setSaveContactTarget(peer),
                            },
                            ...(saved
                              ? [
                                  {
                                    label: saved.fav ? t.removeFav : t.addFav,
                                    icon: <Star className="w-4 h-4" />,
                                    onClick: () => void handleSaveContact(peer, saved.alias, !saved.fav),
                                  },
                                ]
                              : []),
                          ]
                        : []),
                    {
                      label: t.clearChatBtn,
                      icon: <Trash2 className="w-4 h-4" />,
                      onClick: () =>
                        setConfirmState({
                          title: lang === 'en' ? 'Clear all messages?' : 'Bersihkan semua pesan?',
                          message:
                            lang === 'en'
                              ? 'Chat history in this room will be removed from this device.'
                              : 'Riwayat obrolan di ruang chat ini akan dihapus dari perangkat Anda.',
                          confirmLabel: t.clearChatBtn,
                          onConfirm: async () => {
                            const reset: ChatMessage[] =
                              peer === BOT_ID
                                ? [
                                    {
                                      id: 'ai-welcome',
                                      kind: 'text',
                                      text: I18N[lang].aiGreeting || AI_GREETING,
                                      at: Date.now(),
                                      mine: false,
                                      ok: true,
                                    },
                                  ]
                                : [];
                            setThreads((prev) => ({ ...prev, [peer]: reset }));
                            await saveThreadMessages(user.id, peer, reset);
                          },
                        }),
                    },
                    ...(peer !== BOT_ID && !isGroupId(peer)
                      ? [
                          {
                            label: t.deleteContact,
                            sub: t.deleteContactSub,
                            icon: <Trash2 className="w-4 h-4" />,
                            danger: true,
                            onClick: () => handleDeleteContact(peer),
                          },
                        ]
                      : []),
                    {
                      label: t.closeChatBtn,
                      icon: <ArrowLeft className="w-4 h-4" />,
                      onClick: () => setCurrentPeerId(null),
                    },
                  ]);
                }}
                aria-label="Menu chat"
                className="xz-btn-icon w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
              >
                <MoreVertical className="w-4.5 h-4.5" />
              </button>
            </header>

            {/* Pinned Message Banner (Group) */}
            {activeGroup?.pinnedMsg && (
              <div className="mx-2.5 mb-1 rounded-2xl bg-[#ecfdf5]/92 border border-[#10b981]/35 px-3.5 py-2 flex items-center gap-2.5 shadow-sm">
                <Pin className="w-4 h-4 text-[#059669] shrink-0" />
                <div className="min-w-0 flex-1">
                  <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#047857]">
                    {t.pinnedBanner}
                  </div>
                  <div className="text-[12.5px] font-semibold text-[#064e3b] truncate">
                    {activeGroup.pinnedMsg.text}
                  </div>
                </div>
                {canManageActiveGroup && (
                  <button
                    type="button"
                    onClick={() => void handleGroupPinAction(activeGroup.groupId, 'unpin')}
                    aria-label={t.unpinMsg}
                    className="w-7 h-7 rounded-full hover:bg-[#d1fae5] flex items-center justify-center text-[#047857] cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Messages Scroll Stream */}
            <div className="flex-1 min-h-0 overflow-y-auto xz-scroll px-3 sm:px-6 py-3 flex flex-col gap-2.5">
              <button
                type="button"
                onClick={() => setSecurityDialogOpen(true)}
                className="self-center inline-flex items-center gap-1.5 rounded-full bg-white/85 hover:bg-white border border-white px-3.5 py-1 text-[11px] sm:text-[11.5px] font-semibold text-[#064e3b] text-center max-w-[94%] shadow-xs transition cursor-pointer"
              >
                <Lock className="w-3 h-3 text-[#059669] shrink-0" />
                <span className="truncate">
                  {currentPeerId === BOT_ID
                    ? t.e2eAiNotice
                    : activeIsGroup
                      ? t.e2eGroupNotice
                      : t.e2eP2pNotice}
                </span>
              </button>

              {messagesWithDividers.map((entry) =>
                entry.type === 'divider' ? (
                  <div
                    key={entry.key}
                    className="self-center rounded-full bg-white/85 border border-white px-3.5 py-0.5 text-[11.5px] font-bold text-[var(--ink-soft)] shadow-sm my-1"
                  >
                    {entry.label}
                  </div>
                ) : (
                  <MessageBubble
                    key={entry.msg.id}
                    message={entry.msg}
                    userId={user.id}
                    peerLabel={getDisplayName(currentPeerId)}
                    isGroup={activeIsGroup}
                    isHidden={focusedAnchor?.msg.id === entry.msg.id}
                    canShowMenu={canManageActiveGroup}
                    onLongPressMine={handleMessageMenu}
                    onOpenMedia={setMediaViewer}
                    onSaveStickerFav={async (m) => {
                      if (!m.mediaKey) return;
                      const blob = await loadMediaBlob(user.id, m.mediaKey);
                      if (!blob) return;
                      const id = generateUid('stk');
                      await saveMediaBlob(user.id, `stk:${id}`, blob);
                      if (m.audioKey) {
                        const ablob = await loadMediaBlob(user.id, m.audioKey);
                        if (ablob) await saveMediaBlob(user.id, `stk:${id}:a`, ablob);
                      }
                      await saveStickerItem(user.id, {
                        id,
                        name: m.name || 'Stiker Favorit',
                        vid: Boolean(m.sticker?.vid),
                        snd: Boolean(m.sticker?.snd),
                        fav: true,
                        mime: m.sticker?.mime || blob.type || 'image/png',
                        amime: m.sticker?.amime || '',
                        createdAt: Date.now(),
                      });
                      await refreshStickers();
                      showToast('Stiker disimpan ke favorit.');
                    }}
                    onOpenContactId={(cid) => void handleQuickSearchId(cid)}
                    onVotePoll={handleVotePoll}
                  />
                )
              )}

              {currentPeerId === BOT_ID && aiBusy && (
                <div className="xz-msg-peer self-start px-4 py-3 inline-flex items-center gap-2.5 text-[13px] font-bold text-[var(--mute)]">
                  <span className="inline-flex gap-1">
                    <span className="w-2 h-2 rounded-full bg-[#00a8ff] xz-dot-1" />
                    <span className="w-2 h-2 rounded-full bg-[#5b5cff] xz-dot-2" />
                    <span className="w-2 h-2 rounded-full bg-[#00e5a8] xz-dot-3" />
                  </span>
                  <span>XZURE AI sedang berpikir…</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Composer (or frosted read-only banner when locked by .OOA) */}
            {!activeGroupSendCheck.allowed ? (
              <div className="xz-glass m-2 sm:m-2.5 mt-1.5 px-4 py-3.5 rounded-[24px] flex items-center justify-center gap-2.5 text-center border border-[#f97316]/30 bg-[#fff7ed]/85 text-[#9a3412]">
                <Lock className="w-4 h-4 shrink-0" />
                <span className="text-[12.5px] sm:text-[13px] font-bold">
                  {activeGroupSendCheck.reason === 'muted'
                    ? t.groupChatMutedBanner
                    : t.groupChatOnlyAdminBanner}
                </span>
              </div>
            ) : (
            <form
              onSubmit={handleSendText}
              className="xz-glass m-2 sm:m-2.5 mt-1.5 p-1.5 sm:p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] rounded-[26px] sm:rounded-[28px] flex items-end gap-1 sm:gap-1.5"
            >
              <button
                type="button"
                aria-label="Lampirkan berkas"
                onClick={(e) => {
                  openMenuAt(e.currentTarget, [
                    {
                      label: 'Stiker & Audio',
                      sub: 'Putar sekali & ulang bebas',
                      icon: <Smile className="w-4 h-4" />,
                      onClick: () => setStickerOpen(true),
                    },
                    {
                      label: 'Foto & Video',
                      icon: <ImageIcon className="w-4 h-4" />,
                      onClick: () => {
                        pendingFileKindRef.current = 'media';
                        if (fileInputRef.current) {
                          fileInputRef.current.accept = 'image/*,video/*';
                          fileInputRef.current.click();
                        }
                      },
                    },
                    {
                      label: 'Kamera (Layar Penuh)',
                      icon: <Camera className="w-4 h-4" />,
                      onClick: () => setCameraOpen(true),
                    },
                    {
                      label: 'Audio',
                      icon: <Headphones className="w-4 h-4" />,
                      onClick: () => {
                        pendingFileKindRef.current = 'audio';
                        if (fileInputRef.current) {
                          fileInputRef.current.accept = 'audio/*';
                          fileInputRef.current.click();
                        }
                      },
                    },
                    {
                      label: 'Dokumen',
                      icon: <FileText className="w-4 h-4" />,
                      onClick: () => {
                        pendingFileKindRef.current = 'file';
                        if (fileInputRef.current) {
                          fileInputRef.current.accept = '';
                          fileInputRef.current.click();
                        }
                      },
                    },
                    {
                      label: 'Lokasi',
                      icon: <MapPin className="w-4 h-4" />,
                      onClick: handleSendLocation,
                    },
                    {
                      label: 'Bagikan Kontak ID',
                      icon: <Users className="w-4 h-4" />,
                      onClick: () => setShareContactOpen(true),
                    },
                    {
                      label: 'Buat Polling',
                      icon: <BarChart3 className="w-4 h-4" />,
                      onClick: () => setPollOpen(true),
                    },
                  ]);
                }}
                className="xz-btn-icon w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Paperclip className="w-4.5 h-4.5" />
              </button>

              <button
                type="button"
                aria-label="Buka stiker"
                onClick={() => setStickerOpen(true)}
                className="xz-btn-icon w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Smile className="w-4.5 h-4.5" />
              </button>

              <textarea
                rows={1}
                value={composerText}
                maxLength={getMaxCharsForRole(user.role)}
                onChange={(e) => {
                  const val = e.target.value;
                  setComposerText(val);
                  if (currentPeerId && currentPeerId !== BOT_ID && val.trim().length > 0) {
                    const now = Date.now();
                    if (now - lastTypingSentRef.current > 3000) {
                      lastTypingSentRef.current = now;
                      void apiFetch('/api/messages/typing', {
                        method: 'POST',
                        body: JSON.stringify({ targetId: currentPeerId }),
                      }).catch(() => {});
                    }
                  }
                }}
                onKeyDown={(e) => {
                  if (
                    e.key === 'Enter' &&
                    !e.shiftKey &&
                    !e.nativeEvent.isComposing &&
                    enterToSend &&
                    window.matchMedia('(pointer:fine)').matches
                  ) {
                    e.preventDefault();
                    handleSendText(e);
                  }
                }}
                placeholder={
                  currentPeerId === BOT_ID
                    ? user.role !== 'MEMBER'
                      ? t.aiPlaceholderTeam
                      : t.aiPlaceholder
                    : t.msgPlaceholder
                }
                aria-label={t.msgPlaceholder}
                className="flex-1 min-w-0 bg-transparent border-0 outline-none resize-none py-2.5 px-2 text-[15px] font-medium text-[var(--ink)] placeholder:text-[var(--mute)] max-h-[110px]"
              />

              <button
                type="submit"
                disabled={!composerText.trim()}
                aria-label="Kirim pesan"
                className="xz-btn-primary w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
              >
                <Send className="w-4 h-4" />
              </button>
            </form>
            )}
          </div>
        )}
      </section>

      {/* Hidden file input */}
      <input
        ref={fileInputRef}
        type="file"
        className="hidden"
        onChange={(e) => void handleFileChange(e)}
      />

      {/* Contextual Floating Menu (iPhone-style Hold-to-Blur anchored directly at the held message) */}
      {floatingMenu && focusedAnchor && currentPeerId ? (
        (() => {
          const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
          const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
          const { msg, rect } = focusedAnchor;
          const gap = 10;
          const margin = 12;
          const estMenuH = floatingMenu.items.length * 58 + 16;
          const roomBelow = vh - rect.bottom - gap - margin;
          const roomAbove = rect.top - gap - margin;
          const showAbove = roomBelow < estMenuH && roomAbove >= roomBelow;

          const containerStyle: React.CSSProperties = msg.mine
            ? { right: Math.max(margin, vw - rect.right) }
            : { left: Math.max(margin, rect.left) };

          if (showAbove) {
            const clampedBottom = Math.max(margin, Math.min(vh - rect.bottom, vh - rect.height - estMenuH - gap - margin));
            containerStyle.bottom = clampedBottom;
          } else {
            const maxTop = Math.max(margin, vh - rect.height - estMenuH - gap - margin);
            const clampedTop = Math.max(margin, Math.min(rect.top, maxTop));
            containerStyle.top = clampedTop;
          }

          return (
            <div
              className="fixed inset-0 z-50 xz-hold-backdrop"
              onClick={() => {
                setFloatingMenu(null);
                setFocusedAnchor(null);
              }}
            >
              <div
                onClick={(e) => e.stopPropagation()}
                style={containerStyle}
                className={`fixed max-w-[min(92vw,520px)] flex gap-2.5 ${
                  showAbove ? 'flex-col-reverse' : 'flex-col'
                } ${msg.mine ? 'items-end' : 'items-start'}`}
              >
                <div style={{ maxWidth: Math.min(vw - margin * 2, 520) }}>
                  <MessageBubble
                    message={msg}
                    userId={user.id}
                    peerLabel={getDisplayName(currentPeerId)}
                    isGroup={activeIsGroup}
                    isFocused
                    onLongPressMine={() => {}}
                    onOpenMedia={setMediaViewer}
                    onSaveStickerFav={() => {}}
                    onOpenContactId={() => {}}
                    onVotePoll={() => {}}
                  />
                </div>
                <div
                  role="menu"
                  className="xz-focused-bubble rounded-[24px] p-1.5 min-w-[244px] max-w-[92vw] bg-white/95 border border-white shadow-[0_24px_54px_-12px_rgba(0,28,20,0.45)] grid gap-0.5"
                >
                  {floatingMenu.items.map((item, idx) => (
                    <button
                      key={idx}
                      type="button"
                      role="menuitem"
                      onClick={() => {
                        setFloatingMenu(null);
                        setFocusedAnchor(null);
                        item.onClick();
                      }}
                      className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13.5px] font-bold transition cursor-pointer ${
                        item.danger
                          ? 'text-[var(--danger)] hover:bg-[#ffe3e8]'
                          : 'text-[var(--ink)] hover:bg-[#04201c]/8'
                      }`}
                    >
                      <span className="shrink-0">{item.icon}</span>
                      <span className="min-w-0">
                        <span className="block truncate">{item.label}</span>
                        {item.sub && (
                          <span className="block text-[11px] font-medium opacity-75 truncate">{item.sub}</span>
                        )}
                      </span>
                    </button>
                  ))}
                </div>
              </div>
            </div>
          );
        })()
      ) : floatingMenu ? (
        <div
          className="fixed inset-0 z-40"
          onClick={() => {
            setFloatingMenu(null);
            setFocusedAnchor(null);
          }}
        >
          <div
            role="menu"
            onClick={(e) => e.stopPropagation()}
            style={{ left: floatingMenu.x, top: floatingMenu.y }}
            className="fixed xz-glass rounded-[22px] p-1.5 min-w-[238px] max-w-[90vw] bg-white/95 grid gap-0.5"
          >
            {floatingMenu.items.map((item, idx) => (
              <button
                key={idx}
                type="button"
                role="menuitem"
                onClick={() => {
                  setFloatingMenu(null);
                  setFocusedAnchor(null);
                  item.onClick();
                }}
                className={`w-full flex items-center gap-3 px-3.5 py-2.5 rounded-2xl text-left text-[13.5px] font-bold transition cursor-pointer ${
                  item.danger
                    ? 'text-[var(--danger)] hover:bg-[#ffe3e8]'
                    : 'text-[var(--ink)] hover:bg-[#04201c]/8'
                }`}
              >
                <span className="shrink-0">{item.icon}</span>
                <span className="min-w-0">
                  <span className="block truncate">{item.label}</span>
                  {item.sub && (
                    <span className="block text-[11px] font-medium opacity-75 truncate">{item.sub}</span>
                  )}
                </span>
              </button>
            ))}
          </div>
        </div>
      ) : null}

      {/* Modals & Overlays */}
      <AddContactDialog
        open={addContactOpen}
        currentUserId={user.id}
        onClose={() => setAddContactOpen(false)}
        onStartChat={handleStartChatFromResult}
        onCopyId={() => void handleCopyMyId()}
      />

      <SaveContactDialog
        open={Boolean(saveContactTarget)}
        contactId={saveContactTarget || ''}
        initialAlias={saveContactTarget ? getContactRecord(saveContactTarget)?.alias || '' : ''}
        onClose={() => setSaveContactTarget(null)}
        onSave={(alias) => {
          if (saveContactTarget) void handleSaveContact(saveContactTarget, alias);
        }}
      />

      <SettingsDialog
        open={settingsOpen}
        user={user}
        lang={lang}
        aiModel={aiModel}
        enterToSend={enterToSend}
        whatsappUrl={config.whatsappChannelUrl}
        onClose={() => setSettingsOpen(false)}
        onChangeLang={onChangeLang}
        onCopyId={() => void handleCopyMyId()}
        onLogout={() => {
          setSettingsOpen(false);
          onLogout();
        }}
        onSave={async (next) => {
          setAiModel(next.aiModel);
          setEnterToSend(next.enterToSend);
          await Promise.all([
            savePref(user.id, 'aiModel', next.aiModel),
            savePref(user.id, 'enterToSend', next.enterToSend),
          ]);
          if (next.name !== user.name && user.role === 'MEMBER') {
            try {
              const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
                method: 'PATCH',
                body: JSON.stringify({ name: next.name }),
              });
              onUserUpdate(res.user);
            } catch {
              // ignore
            }
          }
          showToast(lang === 'en' ? 'Settings saved.' : 'Setelan disimpan.');
        }}
      />

      <CreateGroupDialog
        open={createGroupOpen}
        lang={lang}
        currentUserId={user.id}
        savedContacts={contacts}
        onClose={() => setCreateGroupOpen(false)}
        onCreated={(grp, welcomeText, botMsgId) => {
          setGroups((prev) => [grp, ...prev.filter((g) => g.groupId !== grp.groupId)]);
          appendMessage(grp.groupId, {
            id: botMsgId || generateUid('bot'),
            kind: 'text',
            text: welcomeText,
            at: Date.now(),
            mine: false,
            ok: true,
            fromId: SYSTEM_BOT_ID,
            isSystemBot: true,
          });
          openChat(grp.groupId);
          showToast(lang === 'en' ? 'Group created with Anti-Coup Bot!' : 'Grup dibuat dengan Bot Anti-Kudeta!');
        }}
      />

      <GroupInfoDialog
        open={groupInfoOpen && canManageActiveGroup}
        group={activeGroup || null}
        user={user}
        lang={lang}
        savedContacts={contacts}
        onClose={() => setGroupInfoOpen(false)}
        onGroupUpdated={(updatedGroup, announcement, botMsgId) => {
          setGroups((prev) => prev.map((g) => (g.groupId === updatedGroup.groupId ? updatedGroup : g)));
          if (announcement) {
            appendMessage(updatedGroup.groupId, {
              id: botMsgId || generateUid('bot'),
              kind: 'text',
              text: announcement,
              at: Date.now(),
              mine: false,
              ok: true,
              fromId: SYSTEM_BOT_ID,
              isSystemBot: true,
            });
          }
        }}
        onLeftGroup={(groupId) => {
          setGroups((prev) => prev.filter((g) => g.groupId !== groupId));
          setThreads((prev) => {
            const copy = { ...prev };
            delete copy[groupId];
            return copy;
          });
          void deleteThreadMessages(user.id, groupId);
          if (currentPeerRef.current === groupId) setCurrentPeerId(null);
          showToast(lang === 'en' ? 'You left the group.' : 'Anda keluar dari grup.');
        }}
        onToast={showToast}
      />

      {/* End-to-End Security Lock Verification Dialog */}
      {securityDialogOpen && currentPeerId && (
        <div
          className="fixed inset-0 z-50 bg-[#041f18]/45 backdrop-blur-sm flex items-center justify-center p-4"
          onClick={() => setSecurityDialogOpen(false)}
        >
          <div
            role="dialog"
            aria-modal="true"
            aria-label={t.e2eLockTitle}
            onClick={(e) => e.stopPropagation()}
            className="xz-glass w-full max-w-[400px] rounded-[28px] p-5 sm:p-6 flex flex-col gap-3.5 text-center"
          >
            <div className="mx-auto w-12 h-12 rounded-2xl bg-[#059669] text-white flex items-center justify-center shadow-lg">
              <ShieldCheck className="w-6 h-6" />
            </div>
            <div>
              <h2 className="text-[18px] font-extrabold text-[var(--ink)]">{t.e2eLockTitle}</h2>
              <p className="text-[12.5px] font-medium text-[var(--mute)] mt-1 leading-relaxed">
                {currentPeerId === BOT_ID
                  ? t.e2eLockDescAi
                  : activeIsGroup
                    ? t.e2eLockDescGroup
                    : t.e2eLockDescPeer(getDisplayName(currentPeerId))}
              </p>
            </div>
            <div className="rounded-2xl bg-white/80 border border-[#059669]/25 px-4 py-3">
              <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#047857] mb-1">
                {t.e2eFingerprintLabel}
              </div>
              <div className="font-mono-id text-[15px] font-extrabold tracking-widest text-[var(--ink)]">
                {safetyCode || '•• •• •• •• •• ••'}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setSecurityDialogOpen(false)}
              className="xz-btn-primary min-h-[42px] rounded-xl text-[13.5px] font-bold cursor-pointer"
            >
              OK
            </button>
          </div>
        </div>
      )}

      <StickerDrawer
        open={stickerOpen}
        userId={user.id}
        stickers={stickers}
        onClose={() => setStickerOpen(false)}
        onRefreshLibrary={refreshStickers}
        onSendSticker={handleSendSticker}
        onToast={showToast}
      />

      <PollDialog
        open={pollOpen}
        onClose={() => setPollOpen(false)}
        onSubmit={(q, opts, multi) =>
          void sendMessage({
            kind: 'poll',
            text: q,
            poll: { opts, multi, votesMe: [], votesPeer: [] },
          })
        }
      />

      <ShareContactDialog
        open={shareContactOpen}
        contacts={contacts}
        excludeId={currentPeerId || ''}
        onClose={() => setShareContactOpen(false)}
        onSelect={(cid) => void sendMessage({ kind: 'contact', cid })}
      />

      <EditMessageDialog
        open={Boolean(editTarget)}
        initialText={editTarget?.text || ''}
        onCancel={() => setEditTarget(null)}
        onSave={async (nextText) => {
          if (!editTarget || !currentPeerId) return;
          const targetId = editTarget.id;
          const peer = currentPeerId;
          setThreads((prev) => {
            const updated = (prev[peer] || []).map((m) =>
              m.id === targetId ? { ...m, text: nextText, edited: true } : m
            );
            void saveThreadMessages(user.id, peer, updated);
            return { ...prev, [peer]: updated };
          });
          if (peer !== BOT_ID) {
            const isGrp = isGroupId(peer);
            const endpoint = isGrp
              ? `/api/groups/${encodeURIComponent(peer)}/send`
              : '/api/messages/send';
            const encEnvelope = await encryptRelayEnvelope(nextText, user.id, peer, isGrp);
            await apiFetch(endpoint, {
              method: 'POST',
              body: JSON.stringify(
                isGrp
                  ? { msgId: targetId, p2pType: 'edit', ...(encEnvelope ? { enc: encEnvelope } : { text: nextText }) }
                  : { targetId: peer, msgId: targetId, p2pType: 'edit', ...(encEnvelope ? { enc: encEnvelope } : { text: nextText }) }
              ),
            }).catch(() => {});
          }
          showToast(lang === 'en' ? 'Message updated.' : 'Pesan diperbarui.');
        }}
      />

      <ConfirmDialog
        open={Boolean(confirmState)}
        title={confirmState?.title || ''}
        message={confirmState?.message || ''}
        confirmLabel={confirmState?.confirmLabel || 'Lanjut'}
        onCancel={() => setConfirmState(null)}
        onConfirm={() => confirmState?.onConfirm()}
      />

      <CameraOverlay
        open={cameraOpen}
        onClose={() => setCameraOpen(false)}
        onCapture={(blob) => void handleCameraCapture(blob)}
      />

      <MediaViewer media={mediaViewer} onClose={() => setMediaViewer(null)} />

      {/* Toast Notification */}
      {toast && (
        <div
          role="status"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[70] rounded-full bg-white/95 border border-white px-4 sm:px-5 py-2 sm:py-2.5 text-[12.5px] sm:text-[13px] font-bold text-[var(--ink)] shadow-[0_12px_30px_rgba(0,36,26,0.28)] max-w-[92vw] text-center"
        >
          {toast}
        </div>
      )}
    </main>
  );
}
