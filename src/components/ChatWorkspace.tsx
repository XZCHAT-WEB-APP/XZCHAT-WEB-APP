import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  BadgeCheck,
  Ban,
  Bookmark,
  Bot,
  Camera,
  Check,
  CheckCheck,
  CircleDashed,
  Copy,
  Edit3,
  FileText,
  Headphones,
  Image as ImageIcon,
  KeyRound,
  Lock,
  LogOut,
  MapPin,
  MessageCircle,
  Mic,
  MoreVertical,
  Paperclip,
  Phone,
  Pin,
  Play,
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
  Video,
  BarChart3,
  X,
} from 'lucide-react';
import type {
  AiModelId,
  AppLang,
  AvatarFrameId,
  CallSignalData,
  ChatColorThemeId,
  ChatMessage,
  ClientConfig,
  GroupInfo,
  PublicContactResult,
  RelayEvent,
  SavedContact,
  StickerLibraryItem,
  StoryItem,
  UserProfile,
} from '../types/xzchat';
import { VoiceRecorderBar } from './VoiceRecorderBar';
import {
  AI_GREETING,
  AI_MODELS,
  BOT_ID,
  DEFAULT_AI_MODEL,
  DEFAULT_BOT_NAME,
  MAX_FILE_BYTES,
  MAX_SERVER_MEDIA_RELAY_BYTES,
  OFFICIAL_GROUP_ID,
  SYSTEM_BOT_ID,
  TEAM_META,
  canSendInGroup,
  formatDateDivider,
  formatTimeShort,
  generateUid,
  getAvatarHue,
  getAvatarInitial,
  getChatColorTheme,
  getMaxCharsForRole,
  inferMime,
  isGroupId,
  isOfficialGroupId,
  isVideoFile,
  parseGroupBotCommand,
  resolveEffectiveAvatarFrame,
  validateContactSearchId,
} from '../utils/chatLogic';
import { I18N } from '../utils/i18n';
import { apiFetch, ApiError, fetchMediaBlob, uploadMediaBlob } from '../utils/api';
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
import { AvatarFrame } from './AvatarFrame';
import { AiSparkIcon, RoleInlineLabel, XZLogo } from './BrandMark';
import { CallOverlay, type ActiveCallSession } from './CallOverlay';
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
import { MessageBubble, renderBoldText } from './MessageBubble';
import { StickerDrawer } from './StickerDrawer';
import { StoryComposerModal, StoryViewerModal, groupStoriesByAuthor, type StoryPublishResult } from './StoryModals';
import { WhatsAppChannelCard } from './WhatsAppChannelCard';
import { XPanelDialog } from './XPanelDialog';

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
  const [xPanelOpen, setXPanelOpen] = useState(false);
  const [pinnedModalOpen, setPinnedModalOpen] = useState(false);
  const [customPinnedModal, setCustomPinnedModal] = useState<{
    text: string;
    byId: string;
    at: number;
    msgId?: string;
  } | null>(null);
  const [copiedPin, setCopiedPin] = useState(false);
  const [saveContactTarget, setSaveContactTarget] = useState<string | null>(null);
  const [settingsOpen, setSettingsOpen] = useState(false);
  const [wallpaperUrl, setWallpaperUrl] = useState('');
  const [wallpaperDim, setWallpaperDim] = useState(0.25);
  const [chatColorTheme, setChatColorTheme] = useState<ChatColorThemeId>(() => {
    try {
      const saved = window.localStorage.getItem(`xz_chat_color_${user.id}`);
      if (saved) return saved as ChatColorThemeId;
    } catch {
      // ignore storage errors
    }
    return 'emerald';
  });
  const [blockedIds, setBlockedIds] = useState<string[]>(() =>
    Array.isArray(user.blockedIds) ? user.blockedIds : []
  );
  const [sidebarTab, setSidebarTab] = useState<'chat' | 'story'>('chat');
  const [swipeOffsetPx, setSwipeOffsetPx] = useState(0);
  const [isSwiping, setIsSwiping] = useState(false);
  const swipeTrackRef = useRef<HTMLDivElement | null>(null);
  const swipeWidthRef = useRef(360);
  const swipeDidDragRef = useRef(false);
  const swipeStateRef = useRef<{
    active: boolean;
    lockedAxis: 'none' | 'x' | 'y';
    startX: number;
    startY: number;
    startAt: number;
    lastX: number;
    pointerId: number | null;
  }>({
    active: false,
    lockedAxis: 'none',
    startX: 0,
    startY: 0,
    startAt: 0,
    lastX: 0,
    pointerId: null,
  });

  const handleSidebarPointerDown = (e: React.PointerEvent<HTMLDivElement>) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const target = e.target as HTMLElement | null;
    if (target && target.closest('input, textarea, select, [data-no-swipe]')) return;
    const width = swipeTrackRef.current?.clientWidth || 360;
    swipeWidthRef.current = width;
    swipeDidDragRef.current = false;
    swipeStateRef.current = {
      active: true,
      lockedAxis: 'none',
      startX: e.clientX,
      startY: e.clientY,
      startAt: performance.now(),
      lastX: e.clientX,
      pointerId: e.pointerId,
    };
  };

  const handleSidebarPointerMove = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = swipeStateRef.current;
    if (!st.active || st.pointerId !== e.pointerId) return;
    const dx = e.clientX - st.startX;
    const dy = e.clientY - st.startY;

    if (st.lockedAxis === 'none') {
      if (Math.abs(dx) < 10 && Math.abs(dy) < 10) return;
      if (Math.abs(dx) > Math.abs(dy) * 1.2) {
        st.lockedAxis = 'x';
        swipeDidDragRef.current = true;
        setIsSwiping(true);
        if (contactLongPressRef.current) {
          window.clearTimeout(contactLongPressRef.current);
          contactLongPressRef.current = null;
        }
        try {
          e.currentTarget.setPointerCapture(e.pointerId);
        } catch {
          // ignore if capture is unavailable
        }
      } else {
        st.lockedAxis = 'y';
        return;
      }
    }

    if (st.lockedAxis !== 'x') return;
    st.lastX = e.clientX;
    // Rubber-band damping at edges (dragging right on Chat or left on Story)
    const atLeftEdge = sidebarTab === 'chat' && dx > 0;
    const atRightEdge = sidebarTab === 'story' && dx < 0;
    const maxPull = swipeWidthRef.current;
    const nextOffset = atLeftEdge || atRightEdge
      ? dx * 0.22
      : Math.max(-maxPull, Math.min(maxPull, dx));
    setSwipeOffsetPx(nextOffset);
  };

  const finishSidebarSwipe = (e: React.PointerEvent<HTMLDivElement>) => {
    const st = swipeStateRef.current;
    if (!st.active || (st.pointerId !== null && st.pointerId !== e.pointerId)) return;
    const wasHorizontal = st.lockedAxis === 'x';
    const dx = (e.clientX || st.lastX) - st.startX;
    const elapsed = Math.max(1, performance.now() - st.startAt);
    const velocity = dx / elapsed; // px per ms
    const width = Math.max(1, swipeWidthRef.current);

    if (wasHorizontal) {
      try {
        if (e.currentTarget.hasPointerCapture(e.pointerId)) {
          e.currentTarget.releasePointerCapture(e.pointerId);
        }
      } catch {
        // ignore release error
      }
      const threshold = width * 0.22;
      if (sidebarTab === 'chat' && (dx < -threshold || velocity < -0.35)) {
        setSidebarTab('story');
      } else if (sidebarTab === 'story' && (dx > threshold || velocity > 0.35)) {
        setSidebarTab('chat');
      }
      // Reset drag flag right after click capture cycle
      window.setTimeout(() => {
        swipeDidDragRef.current = false;
      }, 60);
    }

    swipeStateRef.current.active = false;
    swipeStateRef.current.lockedAxis = 'none';
    swipeStateRef.current.pointerId = null;
    setIsSwiping(false);
    setSwipeOffsetPx(0);
  };

  const sidebarThumbProgress = Math.max(
    0,
    Math.min(
      1,
      (sidebarTab === 'story' ? 1 : 0) -
        swipeOffsetPx / Math.max(1, swipeWidthRef.current)
    )
  );

  const [stories, setStories] = useState<StoryItem[]>([]);
  const [storyComposerOpen, setStoryComposerOpen] = useState(false);
  const [storyViewerAuthorId, setStoryViewerAuthorId] = useState<string | null>(null);
  const [storyMediaUrls, setStoryMediaUrls] = useState<Record<string, string>>({});
  const [botThinkingGroupId, setBotThinkingGroupId] = useState<string | null>(null);
  const [activeCall, setActiveCall] = useState<ActiveCallSession | null>(null);
  const [recordingVoice, setRecordingVoice] = useState(false);
  const [callSignalQueue, setCallSignalQueue] = useState<
    Array<{ fromId: string; signal: CallSignalData }>
  >([]);
  const activeCallRef = useRef<ActiveCallSession | null>(null);
  const endedCallIdsRef = useRef<Set<string>>(new Set());
  const seenCallMsgIdsRef = useRef<Set<string>>(new Set());
  const syncNudgeRef = useRef<(() => void) | null>(null);
  useEffect(() => {
    activeCallRef.current = activeCall;
    if (syncNudgeRef.current) syncNudgeRef.current();
  }, [activeCall]);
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
  const storyMediaUrlsRef = useRef<Record<string, string>>({});
  storyMediaUrlsRef.current = storyMediaUrls;
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const pendingFileKindRef = useRef<'media' | 'audio' | 'file'>('media');
  const messagesEndRef = useRef<HTMLDivElement | null>(null);
  const contactLongPressRef = useRef<number | null>(null);
  const lastTypingSentRef = useRef<number>(0);
  const typingClearTimerRef = useRef<number | null>(null);
  const currentPeerRef = useRef<string | null>(null);
  currentPeerRef.current = currentPeerId;
  const groupsRef = useRef<GroupInfo[]>([]);
  groupsRef.current = groups;
  const contactsRef = useRef<SavedContact[]>([]);
  contactsRef.current = contacts;
  const storyGroups = useMemo(() => groupStoriesByAuthor(stories, user.id), [stories, user.id]);
  const unseenStoryGroupCount = useMemo(
    () => storyGroups.filter((g) => g.hasUnseen && g.authorId !== user.id).length,
    [storyGroups, user.id]
  );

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
      const [loadedThreads, cachedContacts, savedModel, savedEnter, savedDim, savedWpBlob, starterLib] =
        await Promise.all([
          loadAllThreads(user.id),
          loadContactsCache(user.id),
          loadPref<AiModelId>(user.id, 'aiModel', DEFAULT_AI_MODEL),
          loadPref<boolean>(user.id, 'enterToSend', true),
          loadPref<number>(user.id, 'wallpaperDim', 0.25),
          loadMediaBlob(user.id, 'pref:wallpaper'),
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
      setWallpaperDim(typeof savedDim === 'number' ? savedDim : 0.25);
      if (savedWpBlob && savedWpBlob.size > 0) {
        const wpObjUrl = URL.createObjectURL(savedWpBlob);
        setWallpaperUrl((prev) => {
          if (prev) URL.revokeObjectURL(prev);
          return wpObjUrl;
        });
      }
      setStickers(starterLib);

      try {
        const [contactsRes, groupsRes, blockedRes, storiesRes] = await Promise.all([
          apiFetch<{ contacts: SavedContact[] }>('/api/contacts'),
          apiFetch<{ groups: GroupInfo[] }>('/api/groups'),
          apiFetch<{ blockedIds: string[] }>('/api/contacts/blocked').catch(() => ({
            blockedIds: Array.isArray(user.blockedIds) ? user.blockedIds : [],
          })),
          apiFetch<{ stories: StoryItem[] }>('/api/stories').catch(() => ({ stories: [] })),
        ]);
        if (!cancelled) {
          const nextContacts = contactsRes.contacts || [];
          setContacts(nextContacts);
          void saveContactsCache(user.id, nextContacts);
          setGroups(groupsRes.groups || []);
          setBlockedIds(Array.isArray(blockedRes.blockedIds) ? blockedRes.blockedIds : []);
          setStories(Array.isArray(storiesRes.stories) ? storiesRes.stories : []);
        }
      } catch {
        // ignore offline fallback using cachedContacts
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [user.id]);

  // Keep blockedIds in sync when user profile refreshes
  useEffect(() => {
    if (Array.isArray(user.blockedIds)) {
      setBlockedIds(user.blockedIds);
    }
  }, [user.blockedIds]);

  // Refresh stories periodically (every 45s) & lazily load media blobs when viewing
  const refreshStories = useCallback(async () => {
    try {
      const res = await apiFetch<{ stories: StoryItem[] }>('/api/stories');
      if (Array.isArray(res.stories)) setStories(res.stories);
    } catch {
      // ignore offline
    }
  }, []);

  useEffect(() => {
    const timer = window.setInterval(() => {
      if (!document.hidden) void refreshStories();
    }, 45000);
    return () => window.clearInterval(timer);
  }, [refreshStories]);

  useEffect(() => {
    if (storyViewerAuthorId === null || stories.length === 0) return;
    let active = true;
    const idsToLoad = new Set<string>();
    for (const st of stories) {
      if (st.mediaId && !storyMediaUrlsRef.current[st.mediaId]) idsToLoad.add(st.mediaId);
      if (st.musicMediaId && !storyMediaUrlsRef.current[st.musicMediaId]) idsToLoad.add(st.musicMediaId);
    }
    idsToLoad.forEach((mid) => {
      void fetchMediaBlob(mid).then((blob) => {
        if (!active || !blob) return;
        const url = URL.createObjectURL(blob);
        setStoryMediaUrls((prev) => (prev[mid] ? prev : { ...prev, [mid]: url }));
      });
    });
    return () => {
      active = false;
    };
  }, [storyViewerAuthorId, stories]);

  useEffect(() => {
    return () => {
      Object.values(storyMediaUrlsRef.current).forEach((u) => URL.revokeObjectURL(u));
    };
  }, []);

  // Apply incoming relay messages (1:1 and group + SYSTEM_BOT) from server
  const applyIncomingEvents = useCallback(
    async (events: RelayEvent[]) => {
      if (events.length === 0) return;

      // Dispatch ephemeral WebRTC call signaling events immediately (never stored in chat thread)
      const chatEvents: RelayEvent[] = [];
      // Collect any callIds terminated in this same batch so stale offers never flash open
      const batchEndedCallIds = new Set<string>();
      for (const ev of events) {
        if (
          ev.p2pType === 'call_signal' &&
          ev.callSignal &&
          (ev.callSignal.signalType === 'hangup' || ev.callSignal.signalType === 'reject') &&
          !ev.callSignal.groupId &&
          !ev.isGroup
        ) {
          batchEndedCallIds.add(ev.callSignal.callId);
        }
      }

      for (const ev of events) {
        if (ev.p2pType === 'call_signal' && ev.callSignal) {
          const sig = ev.callSignal;
          if (ev.msgId) {
            if (seenCallMsgIdsRef.current.has(ev.msgId)) continue;
            seenCallMsgIdsRef.current.add(ev.msgId);
            if (seenCallMsgIdsRef.current.size > 300) {
              const first = seenCallMsgIdsRef.current.values().next().value;
              if (first) seenCallMsgIdsRef.current.delete(first);
            }
          }
          // Preemptively kill active 1:1 call IMMEDIATELY on hangup/reject without waiting for WebRTC queue
          const isGroupSig = Boolean(sig.groupId || ev.isGroup);
          if ((sig.signalType === 'hangup' || sig.signalType === 'reject') && !isGroupSig) {
            endedCallIdsRef.current.add(sig.callId);
            if (endedCallIdsRef.current.size > 30) {
              const first = endedCallIdsRef.current.values().next().value;
              if (first) endedCallIdsRef.current.delete(first);
            }
            const currCall = activeCallRef.current;
            if (currCall && currCall.callId === sig.callId && !currCall.isGroup) {
              activeCallRef.current = null;
              setActiveCall(null);
              setCallSignalQueue([]);
              showToast(
                sig.signalType === 'reject'
                  ? lang === 'en'
                    ? 'Call declined.'
                    : 'Panggilan ditolak.'
                  : lang === 'en'
                    ? 'Call ended.'
                    : 'Panggilan selesai.'
              );
            }
            continue;
          }
          if (endedCallIdsRef.current.has(sig.callId) || (!isGroupSig && batchEndedCallIds.has(sig.callId))) {
            continue;
          }
          if (sig.signalType === 'offer' && sig.sdp) {
            const incomingGroupId = sig.groupId || (ev.isGroup ? ev.groupId : undefined);
            const sendRingingAck = (attempt = 0) => {
              void apiFetch('/api/calls/signal', {
                method: 'POST',
                body: JSON.stringify({
                  targetId: ev.fromId,
                  ...(incomingGroupId ? { groupId: incomingGroupId } : {}),
                  callId: sig.callId,
                  kind: sig.kind,
                  signalType: 'ringing',
                }),
              }).catch(() => {
                if (attempt < 1) {
                  window.setTimeout(() => sendRingingAck(attempt + 1), 400);
                }
              });
            };
            const currCall = activeCallRef.current;
            if (syncNudgeRef.current) syncNudgeRef.current();
            if (incomingGroupId) {
              if (currCall && currCall.callId === sig.callId && currCall.isGroup) {
                setCallSignalQueue((q) => [...q, { fromId: ev.fromId, signal: sig }]);
              } else if (!currCall || currCall.callId === sig.callId) {
                const grp = groupsRef.current.find((g) => g.groupId === incomingGroupId);
                const memberNames: Record<string, string> = {};
                if (grp) {
                  for (const mid of grp.members) {
                    if (mid === user.id) memberNames[mid] = user.name;
                    else if (TEAM_META[mid]) memberNames[mid] = TEAM_META[mid].name;
                    else {
                      const saved = contactsRef.current.find((c) => c.contactId === mid);
                      memberNames[mid] = saved?.alias || `ID ${mid}`;
                    }
                  }
                }
                if (!currCall) sendRingingAck();
                setActiveCall((curr) => {
                  if (curr && curr.callId !== sig.callId) return curr;
                  return curr ?? {
                    callId: sig.callId,
                    peerId: incomingGroupId,
                    peerName: grp?.name || ev.groupName || 'Grup',
                    kind: sig.kind,
                    direction: 'incoming',
                    remoteOfferSdp: sig.sdp,
                    isGroup: true,
                    groupId: incomingGroupId,
                    fromId: ev.fromId,
                    memberIds: grp ? grp.members.filter((m) => m !== SYSTEM_BOT_ID && m !== user.id) : [ev.fromId],
                    memberNames,
                  };
                });
              }
            } else if (!currCall || currCall.callId === sig.callId) {
              const savedCaller = contactsRef.current.find((c) => c.contactId === ev.fromId);
              if (currCall && currCall.callId === sig.callId) {
                // Forward retry offer to CallOverlay so receiver re-sends answer if still connecting!
                setCallSignalQueue((q) => [...q, { fromId: ev.fromId, signal: sig }]);
              } else {
                sendRingingAck();
                setActiveCall((curr) => {
                  if (curr && curr.callId !== sig.callId) return curr;
                  return curr ?? {
                    callId: sig.callId,
                    peerId: ev.fromId,
                    peerName:
                      TEAM_META[ev.fromId]?.name ||
                      savedCaller?.alias ||
                      `ID ${ev.fromId}`,
                    peerAvatarFrame:
                      savedCaller?.avatarFrame ||
                      (TEAM_META[ev.fromId]
                        ? resolveEffectiveAvatarFrame(TEAM_META[ev.fromId].role)
                        : undefined),
                    kind: sig.kind,
                    direction: 'incoming',
                    remoteOfferSdp: sig.sdp,
                  };
                });
              }
            }
          } else {
            setCallSignalQueue((q) => [...q, { fromId: ev.fromId, signal: sig }]);
          }
          continue;
        }
        chatEvents.push(ev);
      }
      if (chatEvents.length === 0) return;

      // Decrypt any E2EE relay envelopes & materialize incoming .BRAT sticker PNGs before mutating state
      const resolved = await Promise.all(
        chatEvents.map(async (ev) => {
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

          if (ev.p2pType === 'group_cleared' && ev.groupId) {
            const notice: ChatMessage = {
              id: ev.msgId || generateUid('rac'),
              kind: 'text',
              text:
                ev.text ||
                (lang === 'en'
                  ? '🧹 All messages in this group have been permanently cleared.'
                  : '🧹 Seluruh pesan di grup ini telah dihapus permanen.'),
              at: ev.at || Date.now(),
              mine: false,
              ok: true,
              fromId: SYSTEM_BOT_ID,
              isSystemBot: true,
            };
            next[ev.groupId] = [notice];
            void deleteThreadMessages(user.id, ev.groupId).then(() => {
              void saveThreadMessages(user.id, ev.groupId!, [notice]);
            });
            continue;
          }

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
          const resolvedMediaKey =
            evWithMedia.mediaKey || (ev.mediaId ? `msg:dl:${ev.mediaId}` : undefined);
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
            mediaKey: resolvedMediaKey,
            mediaId: ev.mediaId,
            name: ev.mediaName,
            mime: ev.mediaMime,
            size: ev.mediaSize,
            sticker: ev.stickerMeta
              ? { ...ev.stickerMeta, loop: false }
              : ev.kind === 'sticker' && ev.bratText
                ? { vid: false, snd: false, mime: 'image/png', loop: false }
                : ev.kind === 'sticker' && ev.mediaId
                  ? { vid: Boolean(ev.mediaMime?.startsWith('video/')), snd: false, mime: ev.mediaMime || 'image/png', loop: false }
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
    let pollTimer: number | null = null;
    let inFlight = false;

    const scheduleNext = () => {
      if (!active) return;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      // Keep polling even in background tabs so incoming calls arrive immediately without delay!
      const delay = activeCallRef.current ? 750 : document.hidden ? 2500 : 1600;
      pollTimer = window.setTimeout(() => {
        void syncNow();
      }, delay);
    };

    const syncNow = async () => {
      if (!active || inFlight) return;
      inFlight = true;
      try {
        const peerParam = encodeURIComponent(currentPeerRef.current || '');
        const inCallParam = activeCallRef.current ? '1' : '0';
        const res = await apiFetch<{
          incoming: RelayEvent[];
          typingPeers?: string[];
          groupTyping?: Record<string, string[]>;
          groups?: GroupInfo[];
          user?: UserProfile;
        }>(`/api/messages/sync?activeChatWith=${peerParam}&inCall=${inCallParam}`);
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
      } finally {
        inFlight = false;
        scheduleNext();
      }
    };

    syncNudgeRef.current = () => {
      if (!active || inFlight) return;
      if (pollTimer !== null) window.clearTimeout(pollTimer);
      void syncNow();
    };

    const handleVisibility = () => {
      if (!document.hidden && active) {
        if (pollTimer !== null) window.clearTimeout(pollTimer);
        void syncNow();
      }
    };

    document.addEventListener('visibilitychange', handleVisibility);
    void syncNow();
    return () => {
      active = false;
      syncNudgeRef.current = null;
      document.removeEventListener('visibilitychange', handleVisibility);
      if (pollTimer !== null) window.clearTimeout(pollTimer);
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
        setPinnedModalOpen(false);
        setXPanelOpen(false);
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
      if (id === user.id) {
        return lang === 'en' ? `${user.name} (You)` : `${user.name} (Anda)`;
      }
      if (isGroupId(id)) {
        return groups.find((g) => g.groupId === id)?.name || 'Group';
      }
      const saved = contacts.find((c) => c.contactId === id);
      if (saved?.alias) return saved.alias;
      if (TEAM_META[id]) return TEAM_META[id].name;
      return `ID ${id}`;
    },
    [contacts, groups, lang, user.id, user.name]
  );

  const handleChangeChatColorTheme = useCallback(
    (next: ChatColorThemeId) => {
      setChatColorTheme(next);
      try {
        window.localStorage.setItem(`xz_chat_color_${user.id}`, next);
      } catch {
        // ignore storage errors
      }
      showToast(lang === 'en' ? 'Chat bubble color updated.' : 'Warna gelembung chat diperbarui.');
    },
    [lang, showToast, user.id]
  );

  const handleToggleBlock = useCallback(
    async (targetId: string) => {
      if (!targetId || targetId === user.id || targetId === BOT_ID || isGroupId(targetId)) return;
      const isBlocked = blockedIds.includes(targetId);
      try {
        const res = await apiFetch<{ ok: boolean; blockedIds: string[] }>(
          isBlocked ? '/api/contacts/unblock' : '/api/contacts/block',
          {
            method: 'POST',
            body: JSON.stringify({ targetId }),
          }
        );
        const nextBlocked = Array.isArray(res.blockedIds) ? res.blockedIds : [];
        setBlockedIds(nextBlocked);
        onUserUpdate({ ...user, blockedIds: nextBlocked });
        showToast(
          isBlocked
            ? lang === 'en'
              ? `ID ${targetId} unblocked.`
              : `Blokir ID ${targetId} dibuka.`
            : lang === 'en'
              ? `ID ${targetId} blocked.`
              : `ID ${targetId} berhasil diblokir.`
        );
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Gagal memperbarui status blokir.');
      }
    },
    [blockedIds, lang, onUserUpdate, showToast, user]
  );

  const handlePublishStory = useCallback(
    async (payload: {
      file: File;
      mediaType: 'image' | 'video';
      caption: string;
      filterId: StoryItem['filterId'];
      musicId: StoryItem['musicId'];
      musicTitle?: string;
      customAudioFile?: File | null;
      replaceVideoAudio: boolean;
      onProgress?: (percent: number) => void;
    }): Promise<StoryPublishResult> => {
      try {
        let mediaBlob: Blob;
        if (payload.mediaType === 'image') {
          try {
            mediaBlob = await compressImageBlob(payload.file);
          } catch {
            mediaBlob = new Blob([payload.file], {
              type: inferMime(payload.file.type, payload.file.name, 'image'),
            });
          }
        } else {
          mediaBlob = new Blob([payload.file], {
            type: inferMime(payload.file.type, payload.file.name, 'video'),
          });
        }
        if (mediaBlob.size > MAX_SERVER_MEDIA_RELAY_BYTES) {
          const errMsg =
            lang === 'en'
              ? 'Story media max 300 MB.'
              : 'Media story maksimal 300 MB.';
          return { ok: false, error: errMsg };
        }
        const hasCustomAudio = Boolean(payload.customAudioFile && payload.musicId === 'custom');
        if (hasCustomAudio && payload.customAudioFile && payload.customAudioFile.size > 50 * 1024 * 1024) {
          const errMsg = lang === 'en' ? 'Story audio max 50 MB.' : 'Audio story maksimal 50 MB.';
          return { ok: false, error: errMsg };
        }
        const uploadedMedia = await uploadMediaBlob({
          blob: mediaBlob,
          name: payload.file.name,
          mime: mediaBlob.type || (payload.mediaType === 'video' ? 'video/mp4' : 'image/jpeg'),
          onProgress: (pct) => payload.onProgress?.(hasCustomAudio ? Math.round(pct * 0.8) : Math.round(pct * 0.96)),
        });
        let musicMediaId: string | undefined;
        if (hasCustomAudio && payload.customAudioFile) {
          const audioMime = inferMime(payload.customAudioFile.type, payload.customAudioFile.name, 'audio');
          const uploadedAudio = await uploadMediaBlob({
            blob: payload.customAudioFile,
            name: payload.customAudioFile.name,
            mime: audioMime,
            onProgress: (pct) => payload.onProgress?.(80 + Math.round(pct * 0.16)),
          });
          musicMediaId = uploadedAudio.mediaId;
        }
        payload.onProgress?.(98);
        const res = await apiFetch<{ ok: boolean; story: StoryItem }>('/api/stories', {
          method: 'POST',
          body: JSON.stringify({
            mediaId: uploadedMedia.mediaId,
            mediaType: payload.mediaType,
            mime: uploadedMedia.mime,
            caption: payload.caption,
            filterId: payload.filterId,
            musicId: payload.musicId,
            musicTitle: payload.musicTitle,
            musicMediaId,
            replaceVideoAudio: payload.replaceVideoAudio,
          }),
        });
        if (res.story) {
          payload.onProgress?.(100);
          const previewObjUrl = URL.createObjectURL(mediaBlob);
          setStoryMediaUrls((prev) => ({ ...prev, [res.story.mediaId]: previewObjUrl }));
          setStories((prev) => [res.story, ...prev.filter((s) => s.id !== res.story.id)]);
          setSidebarTab('story');
          showToast(lang === 'en' ? 'Story published!' : 'Story berhasil dibagikan!');
          return { ok: true };
        }
        const fallbackErr = lang === 'en' ? 'Server did not return the published story.' : 'Server tidak mengembalikan data story.';
        return { ok: false, error: fallbackErr };
      } catch (err) {
        const errMsg =
          err instanceof ApiError
            ? err.message
            : err instanceof Error
              ? err.message
              : lang === 'en'
                ? 'Failed to publish story.'
                : 'Gagal mempublikasikan story.';
        return { ok: false, error: errMsg };
      }
    },
    [lang, showToast]
  );

  const handleDeleteStory = useCallback(
    async (storyId: string) => {
      try {
        await apiFetch(`/api/stories/${encodeURIComponent(storyId)}`, { method: 'DELETE' });
        setStories((prev) => {
          const next = prev.filter((s) => s.id !== storyId);
          if (next.length === 0) setStoryViewerAuthorId(null);
          return next;
        });
        showToast(lang === 'en' ? 'Story deleted.' : 'Story dihapus.');
      } catch (err) {
        showToast(err instanceof ApiError ? err.message : 'Gagal menghapus story.');
      }
    },
    [lang, showToast]
  );

  const handleMarkStoryViewed = useCallback(
    (storyId: string) => {
      setStories((prev) =>
        prev.map((s) => {
          if (s.id !== storyId) return s;
          const viewed = Array.isArray(s.viewedBy) ? s.viewedBy : [];
          if (viewed.includes(user.id)) return s;
          void apiFetch(`/api/stories/${encodeURIComponent(storyId)}/view`, { method: 'POST' }).catch(() => {});
          return { ...s, viewedBy: [...viewed, user.id] };
        })
      );
    },
    [user.id]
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
    if (contactId === BOT_ID || contactId === user.id) return;
    const saved = getContactRecord(contactId);
    const isBlocked = blockedIds.includes(contactId);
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
        label: isBlocked
          ? lang === 'en'
            ? 'Unblock Contact'
            : 'Buka Blokir Kontak'
          : lang === 'en'
            ? 'Block Contact'
            : 'Blokir Kontak',
        icon: <Ban className="w-4 h-4" />,
        danger: !isBlocked,
        onClick: () => void handleToggleBlock(contactId),
      },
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
      if (err instanceof ApiError && err.data?.banned) {
        return;
      }
      if (err instanceof ApiError && err.status === 429 && err.data) {
        onUserUpdate({
          ...user,
          remainingToday:
            typeof err.data.remainingToday === 'number'
              ? err.data.remainingToday
              : 0,
          dailyLimit:
            typeof err.data.dailyLimit === 'number'
              ? err.data.dailyLimit
              : user.dailyLimit,
        });
      }
      const errText =
        err instanceof ApiError && err.message
          ? err.message
          : lang === 'en'
            ? 'Failed to reach XZURE AI. Please try again.'
            : 'Gagal menghubungi XZURE AI. Silakan coba lagi.';
      showToast(errText);
      appendMessage(BOT_ID, {
        id: generateUid('ai_err'),
        kind: 'text',
        text: `⚠️ ${errText}`,
        at: Date.now(),
        mine: false,
        ok: true,
      });
    } finally {
      setAiBusy(false);
    }
  };

  const sendMessage = async (payload: Omit<ChatMessage, 'id' | 'at' | 'mine' | 'ok'> & { id?: string }) => {
    if (!currentPeerId) return;
    const peerId = currentPeerId;
    const isSelfChat = peerId === user.id;
    const msg: ChatMessage = {
      ...payload,
      id: payload.id || generateUid('m'),
      at: Date.now(),
      mine: true,
      ok: peerId === BOT_ID || isSelfChat,
    };

    appendMessage(peerId, msg);

    if (isSelfChat) {
      return;
    }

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
      const mediaFields = msg.mediaId
        ? {
            mediaId: msg.mediaId,
            mediaName: msg.name,
            mediaMime: msg.mime,
            mediaSize: msg.size,
            stickerMeta: msg.sticker,
          }
        : {};
      const bodyPayload = isGrp
        ? {
            msgId: msg.id,
            p2pType: 'new',
            kind: msg.kind,
            ...(encEnvelope ? { enc: encEnvelope } : { text: plainText }),
            ...mediaFields,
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
            ...mediaFields,
            lat: msg.lat,
            lon: msg.lon,
            cid: msg.cid,
            poll: msg.poll ? { opts: msg.poll.opts, multi: msg.poll.multi } : undefined,
          };

      let sendRes: { ok?: boolean; recipientBanned?: boolean; deliveryStatus?: string } | undefined;
      for (let attempt = 0; attempt < 2; attempt++) {
        try {
          sendRes = await apiFetch<{
            ok?: boolean;
            recipientBanned?: boolean;
            deliveryStatus?: string;
          }>(endpoint, {
            method: 'POST',
            body: JSON.stringify(bodyPayload),
          });
          break;
        } catch (sendErr) {
          const isFatal =
            sendErr instanceof ApiError &&
            sendErr.status >= 400 &&
            sendErr.status < 500 &&
            sendErr.status !== 429;
          if (isFatal || attempt === 1) throw sendErr;
          await new Promise((r) => window.setTimeout(r, 700));
        }
      }
      const isSingleTick = Boolean(sendRes?.recipientBanned || sendRes?.deliveryStatus === 'single');
      setThreads((prev) => {
        const updated = (prev[peerId] || []).map((m) =>
          m.id === msg.id ? { ...m, ok: !isSingleTick, singleTick: isSingleTick || undefined } : m
        );
        void saveThreadMessages(user.id, peerId, updated);
        return { ...prev, [peerId]: updated };
      });

      // Intercept in-chat Group Bot Commands (.MENU, .BRAT, .DARKTP, .HO, .AD, .ADM, .RADM, .RGB, .RAC, .OOA, .UOOA)
      if (isGrp && msg.kind === 'text' && msg.text && parseGroupBotCommand(msg.text)) {
        setBotThinkingGroupId(peerId);
        try {
          const botRes = await apiFetch<{
            ok: boolean;
            cmd: 'menu' | 'brat' | 'darktp' | 'ho' | 'ad' | 'adm' | 'radm' | 'rgb' | 'rac' | 'ooa' | 'uooa';
            botMsgId?: string;
            stkMsgId?: string;
            bratText?: string;
            replyText?: string;
            deletedGroupId?: string;
            clearedGroupId?: string;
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

          if (botRes.cmd === 'rac' && botRes.clearedGroupId) {
            const gid = botRes.clearedGroupId;
            const notice: ChatMessage = {
              id: botRes.botMsgId || generateUid('rac'),
              kind: 'text',
              text:
                botRes.replyText ||
                (lang === 'en'
                  ? '🧹 All messages in this group have been permanently cleared for everyone.'
                  : '🧹 Seluruh pesan di grup ini telah dihapus permanen untuk semua anggota.'),
              at: Date.now(),
              mine: false,
              ok: true,
              fromId: SYSTEM_BOT_ID,
              isSystemBot: true,
            };
            await deleteThreadMessages(user.id, gid);
            await saveThreadMessages(user.id, gid, [notice]);
            setThreads((prev) => ({ ...prev, [gid]: [notice] }));
            showToast(
              lang === 'en'
                ? 'All group messages cleared for everyone.'
                : 'Semua pesan grup berhasil dihapus permanen.'
            );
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
        } finally {
          setBotThinkingGroupId((curr) => (curr === peerId ? null : curr));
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

  const uploadRelayMediaIfNeeded = async (
    peerId: string,
    blob: Blob,
    name: string,
    mime: string
  ): Promise<string | undefined> => {
    if (peerId === BOT_ID || peerId === user.id) return undefined;
    if (blob.size > MAX_SERVER_MEDIA_RELAY_BYTES) {
      showToast(
        lang === 'en'
          ? 'File exceeds the 300 MB limit (saved locally only).'
          : 'Ukuran berkas melebihi batas maksimal 300 MB (disimpan lokal saja).'
      );
      return undefined;
    }
    try {
      const showPct = blob.size > 4 * 1024 * 1024;
      let lastPctBucket = -1;
      showToast(lang === 'en' ? 'Uploading media…' : 'Mengunggah media…');
      const uploaded = await uploadMediaBlob({
        blob,
        name,
        mime,
        ...(isGroupId(peerId) ? { groupId: peerId } : { recipientId: peerId }),
        onProgress: showPct
          ? (pct) => {
              const bucket = Math.floor(pct / 20);
              if (bucket > lastPctBucket && pct < 100) {
                lastPctBucket = bucket;
                showToast(
                  lang === 'en' ? `Uploading media… ${pct}%` : `Mengunggah media… ${pct}%`
                );
              }
            }
          : undefined,
      });
      return uploaded.mediaId;
    } catch (err) {
      showToast(
        err instanceof ApiError
          ? err.message
          : lang === 'en'
            ? 'Failed to upload media to server.'
            : 'Gagal mengunggah media ke server.'
      );
      return undefined;
    }
  };

  const handleSendSticker = async (item: StickerLibraryItem) => {
    if (!currentPeerId) return;
    const msgId = generateUid('m');
    const mediaKey = `stk:${item.id}`;
    const audioKey = item.snd ? `stk:${item.id}:a` : undefined;
    let mediaId: string | undefined;
    if (currentPeerId !== BOT_ID && currentPeerId !== user.id) {
      const stkBlob = await loadMediaBlob(user.id, mediaKey);
      if (stkBlob) {
        mediaId = await uploadRelayMediaIfNeeded(
          currentPeerId,
          stkBlob,
          item.name || 'stiker.png',
          item.mime || stkBlob.type || 'image/png'
        );
      }
    }
    await sendMessage({
      id: msgId,
      kind: 'sticker',
      name: item.name,
      mime: item.mime,
      mediaKey,
      mediaId,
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
      const finalMime = blob.type || mime;
      const mediaId = await uploadRelayMediaIfNeeded(currentPeerId, blob, file.name, finalMime);
      await sendMessage({
        id: msgId,
        kind: finalKind,
        name: file.name,
        size: blob.size,
        mime: finalMime,
        mediaKey,
        mediaId,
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
    const mediaId = await uploadRelayMediaIfNeeded(currentPeerId, blob, 'kamera.jpg', 'image/jpeg');
    await sendMessage({
      id: msgId,
      kind: 'image',
      name: 'kamera.jpg',
      size: blob.size,
      mime: 'image/jpeg',
      mediaKey,
      mediaId,
    });
  };

  const handleSendVoiceNote = async (blob: Blob, ext: string, mime: string, durationSec: number) => {
    if (!currentPeerId) {
      setRecordingVoice(false);
      return;
    }
    try {
      const msgId = generateUid('m');
      const mediaKey = `msg:${currentPeerId}:${msgId}`;
      const fileName = `pesan-suara-${durationSec}s.${ext}`;
      await saveMediaBlob(user.id, mediaKey, blob);
      const mediaId = await uploadRelayMediaIfNeeded(currentPeerId, blob, fileName, mime);
      await sendMessage({
        id: msgId,
        kind: 'audio',
        name: fileName,
        size: blob.size,
        mime,
        mediaKey,
        mediaId,
      });
    } catch {
      showToast(lang === 'en' ? 'Failed to send voice message.' : 'Gagal mengirim pesan suara.');
    } finally {
      setRecordingVoice(false);
    }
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

    if (currentPeerId !== BOT_ID && currentPeerId !== user.id) {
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
              ? { subAction: 'pin', msgId: msg.id, text: (msg.text || previewMessage(msg)).slice(0, 1500) }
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
              if (peerId !== BOT_ID && peerId !== user.id) {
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

  // Combine saved contacts + draft peer IDs + groups + Self-Chat + pinned XZURE AI
  const sidebarItems = useMemo(() => {
    const savedIds = contacts.map((c) => c.contactId);
    const groupIds = groups.map((g) => g.groupId);
    const mergedIds = Array.from(new Set([BOT_ID, user.id, ...groupIds, ...savedIds, ...draftIds]));
    const q = searchQuery.trim().toLowerCase();

    return mergedIds
      .filter((id) => {
        const isGrp = isGroupId(id);
        const saved = contacts.find((c) => c.contactId === id);
        const label = getDisplayName(id);
        if (q && !(label + ' ' + id).toLowerCase().includes(q)) return false;
        if (filter === 'groups' && !isGrp) return false;
        if (filter === 'fav' && id !== BOT_ID && id !== user.id && !saved?.fav) return false;
        if (filter === 'unread' && !(unreadMap[id] > 0)) return false;
        return true;
      })
      .sort((a, b) => {
        const getLatestTs = (id: string): number => {
          const list = threads[id];
          if (!list || list.length === 0) return 0;
          let max = 0;
          for (let i = list.length - 1; i >= 0; i--) {
            const m = list[i];
            if (!m.gone && m.at > max) max = m.at;
          }
          return max;
        };
        const lastA = getLatestTs(a);
        const lastB = getLatestTs(b);
        if (lastA !== lastB) return lastB - lastA;
        if (a === BOT_ID) return -1;
        if (b === BOT_ID) return 1;
        if (a === OFFICIAL_GROUP_ID) return -1;
        if (b === OFFICIAL_GROUP_ID) return 1;
        if (a === user.id) return -1;
        if (b === user.id) return 1;
        return 0;
      });
  }, [contacts, draftIds, filter, getDisplayName, groups, searchQuery, threads, unreadMap, user.id]);

  const isTeamMember =
    user.role === 'OWNER' || user.role === 'TANGAN_KANAN' || user.role === 'TANGAN_KIRI';
  const unreadCountTotal = Object.values(unreadMap).filter((n) => n > 0).length;
  const searchLooksLikeValidOtherId = validateContactSearchId(searchQuery, user.id);
  const activeGroup = currentPeerId && isGroupId(currentPeerId) ? getGroupRecord(currentPeerId) : undefined;
  const activeIsGroup = Boolean(activeGroup);
  const activeIsSelf = Boolean(currentPeerId && currentPeerId === user.id);
  const activeIsBlocked = Boolean(
    currentPeerId && !activeIsGroup && !activeIsSelf && currentPeerId !== BOT_ID && blockedIds.includes(currentPeerId)
  );
  const activeIsOfficial = Boolean(
    activeGroup && (activeGroup.isOfficial || isOfficialGroupId(activeGroup.groupId))
  );
  const activeSaved = currentPeerId && !activeIsGroup && !activeIsSelf ? getContactRecord(currentPeerId) : undefined;
  const activeIsDraft = Boolean(
    currentPeerId && currentPeerId !== BOT_ID && !activeIsSelf && !activeIsGroup && !activeSaved
  );
  const activeIsTyping = Boolean(
    currentPeerId &&
      currentPeerId !== BOT_ID &&
      !activeIsSelf &&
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

  const activeColorTheme = getChatColorTheme(chatColorTheme);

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
    <main
      className="relative z-10 h-dvh w-full max-w-[1680px] mx-auto p-2 sm:p-4 grid grid-cols-1 md:grid-cols-[minmax(320px,31%)_1fr] gap-3 sm:gap-4"
      style={
        {
          '--xz-out-bg': activeColorTheme.bg,
          '--xz-out-border': activeColorTheme.border,
          '--xz-out-shadow': activeColorTheme.shadow,
          '--xz-out-ink': activeColorTheme.ink,
        } as React.CSSProperties
      }
    >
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
          {isTeamMember && (
            <button
              type="button"
              onClick={() => setXPanelOpen(true)}
              aria-label="X Panel"
              title="X Panel"
              className="h-9 px-2.5 rounded-full bg-gradient-to-br from-[#0284c7] to-[#00543c] hover:brightness-110 text-white text-[11.5px] font-extrabold inline-flex items-center gap-1 shadow-sm cursor-pointer shrink-0"
            >
              <KeyRound className="w-3.5 h-3.5" />
              <span className="hidden sm:inline">X Panel</span>
            </button>
          )}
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
                ...(isTeamMember
                  ? [
                      {
                        label: 'X Panel',
                        sub: lang === 'en' ? 'Create member accounts' : 'Buat akun user/member',
                        icon: <KeyRound className="w-4 h-4" />,
                        onClick: () => setXPanelOpen(true),
                      },
                    ]
                  : []),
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
          <AvatarFrame frameId={resolveEffectiveAvatarFrame(user.role, user.avatarFrame)} size={40}>
            <div
              className="w-10 h-10 rounded-full flex items-center justify-center font-extrabold text-white text-[15px] border-2 border-white/90 shadow shrink-0"
              style={{
                background: `linear-gradient(145deg, hsl(${getAvatarHue(user.id)} 65% 52%), hsl(${getAvatarHue(user.id)} 70% 34%))`,
              }}
            >
              {getAvatarInitial(user.name, user.id)}
            </div>
          </AvatarFrame>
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

        {/* Smooth Swipeable 2-Pane Track [ Chat | Story ] */}
        <div
          ref={swipeTrackRef}
          data-testid="sidebar-swipe-track"
          data-active-tab={sidebarTab}
          onPointerDown={handleSidebarPointerDown}
          onPointerMove={handleSidebarPointerMove}
          onPointerUp={finishSidebarSwipe}
          onPointerCancel={finishSidebarSwipe}
          onClickCapture={(e) => {
            if (swipeDidDragRef.current) {
              e.preventDefault();
              e.stopPropagation();
            }
          }}
          className="flex-1 min-h-0 overflow-hidden relative select-none"
          style={{ touchAction: 'pan-y' }}
        >
          <div
            className={`flex w-[200%] h-full will-change-transform ${
              isSwiping ? '' : 'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
            }`}
            style={{
              transform: `translate3d(calc(${sidebarTab === 'story' ? '-50%' : '0%'} + ${swipeOffsetPx}px), 0, 0)`,
            }}
          >
            {/* Pane 1: Chat */}
            <div
              aria-hidden={sidebarTab !== 'chat'}
              className="w-1/2 min-w-0 h-full flex flex-col shrink-0"
            >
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
            <div className="flex-1 overflow-y-auto xz-scroll px-2.5 pb-32 md:pb-24 flex flex-col gap-1.5">
          {sidebarItems.map((id) => {
            const isBot = id === BOT_ID;
            const isSelf = id === user.id;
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
                  if (isBot || isGrp || isSelf) return;
                  e.preventDefault();
                  openContactMenu(id, e.currentTarget);
                }}
                onTouchStart={(e) => {
                  if (isBot || isGrp || isSelf) return;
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
                  <AvatarFrame
                    frameId={
                      isBot || isGrp
                        ? 'none'
                        : isSelf
                          ? resolveEffectiveAvatarFrame(user.role, user.avatarFrame)
                          : saved?.avatarFrame ||
                            (TEAM_META[id] ? resolveEffectiveAvatarFrame(TEAM_META[id].role) : 'none')
                    }
                    size={46}
                  >
                    <div
                      className={`w-[46px] h-[46px] rounded-full flex items-center justify-center font-extrabold text-white text-[17px] shrink-0 ${
                        isBot
                          ? 'xz-ai-av'
                          : isSelf
                            ? 'bg-gradient-to-br from-[#0f766e] via-[#0284c7] to-[#1e3a8a] border-2 border-white/95 shadow'
                            : isGrp && (grp?.isOfficial || isOfficialGroupId(id))
                              ? 'bg-gradient-to-br from-[#0284c7] via-[#059669] to-[#004d38] border-2 border-white/95 shadow'
                              : isGrp
                                ? 'bg-gradient-to-br from-[#059669] to-[#00543c] border-2 border-white/90 shadow'
                                : 'border-2 border-white/90 shadow'
                      }`}
                      style={
                        isBot || isGrp || isSelf
                          ? undefined
                          : {
                              background: `linear-gradient(145deg, hsl(${getAvatarHue(id)} 65% 52%), hsl(${getAvatarHue(id)} 70% 34%))`,
                            }
                      }
                    >
                      {isBot ? (
                        <AiSparkIcon className="w-6 h-6" />
                      ) : isSelf ? (
                        <Bookmark className="w-5 h-5" />
                      ) : isGrp && (grp?.isOfficial || isOfficialGroupId(id)) ? (
                        <ShieldCheck className="w-6 h-6" />
                      ) : isGrp ? (
                        <Users className="w-5.5 h-5.5" />
                      ) : (
                        getAvatarInitial(label, id)
                      )}
                    </div>
                  </AvatarFrame>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between gap-2">
                      <span className="flex items-center gap-1 min-w-0">
                        <span className="font-extrabold text-[14.5px] text-[var(--ink)] truncate">{label}</span>
                        {isGrp && (grp?.isOfficial || isOfficialGroupId(id)) && (
                          <span className="inline-flex items-center gap-0.5 shrink-0">
                            <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-[#e0f2fe] border border-[#0284c7]/35 text-[#0369a1] text-[9px] font-extrabold tracking-wider">
                              OFFICIAL
                            </span>
                            <BadgeCheck className="w-4 h-4 text-sky-500 fill-sky-100 shrink-0" aria-label="Verified Official" />
                          </span>
                        )}
                        {isGrp && grp?.botEnabled && !(grp?.isOfficial || isOfficialGroupId(id)) && (
                          <span
                            title={t.botActiveShort}
                            className="inline-flex items-center justify-center w-4 h-4 rounded-full bg-[#ecfdf5] text-[#059669] shrink-0"
                          >
                            <Bot className="w-3 h-3" />
                          </span>
                        )}
                        {blockedIds.includes(id) && !isGrp && !isBot && !isSelf && (
                          <span className="inline-flex items-center px-1.5 py-0.5 rounded-full bg-rose-100 text-rose-700 text-[9px] font-extrabold shrink-0">
                            BLOKIR
                          </span>
                        )}
                        {!isSelf && <RoleInlineLabel id={id} role={role} />}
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
                          {isSelf && !last
                            ? lang === 'en'
                              ? 'Personal notes & saved messages'
                              : 'Catatan pribadi & pesan tersimpan'
                            : isGrp && !last && grp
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
                {!isBot && !isGrp && !isSelf && (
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
            </div>

            {/* Pane 2: Dedicated Story View (grouped: 1 card per author!) */}
            <div
              aria-hidden={sidebarTab !== 'story'}
              className="w-1/2 min-w-0 h-full overflow-y-auto xz-scroll px-3 pb-28 flex flex-col gap-3 shrink-0"
            >
              <button
                type="button"
                onClick={() => setStoryComposerOpen(true)}
              className="w-full rounded-[22px] p-3.5 bg-gradient-to-r from-[#0a8a62] to-[#0284c7] text-white shadow-lg flex items-center gap-3.5 cursor-pointer hover:brightness-105 active:scale-[0.99] transition border border-white/40"
            >
              <span className="w-12 h-12 rounded-full bg-white/20 border-2 border-white flex items-center justify-center shrink-0">
                <Plus className="w-6 h-6" />
              </span>
              <div className="min-w-0 text-left flex-1">
                <div className="font-extrabold text-[15px] leading-tight">
                  {lang === 'en' ? 'Post New Story' : 'Buat Story Baru'}
                </div>
                <div className="text-[12px] text-white/85 font-semibold truncate">
                  {lang === 'en'
                    ? 'Photo or video · 12 filters · Music (24h)'
                    : 'Foto / video · 12 filter · Lagu (24 jam)'}
                </div>
              </div>
            </button>

            <div className="px-1 pt-1 flex items-center justify-between">
              <span className="text-[11px] font-extrabold tracking-widest uppercase text-[var(--ink-soft)]">
                {lang === 'en' ? 'Recent Updates' : 'Pembaruan Terbaru'}
              </span>
              <span className="text-[11px] font-bold text-[var(--mute)]">
                {storyGroups.length} {lang === 'en' ? 'users' : 'pengguna'}
              </span>
            </div>

            {storyGroups.length === 0 ? (
              <div className="rounded-2xl bg-white/60 border border-white/80 p-6 text-center text-[13px] font-semibold text-[var(--mute)] flex flex-col items-center gap-2">
                <CircleDashed className="w-8 h-8 text-[#0a8a62]/70" />
                <span>
                  {lang === 'en'
                    ? 'No active stories yet. Share the first moment!'
                    : 'Belum ada story aktif. Bagikan momen pertamamu!'}
                </span>
              </div>
            ) : (
              <div className="flex flex-col gap-2">
                {storyGroups.map((group) => {
                  const isMine = group.authorId === user.id;
                  const latest = group.items[group.items.length - 1];
                  const latestTime = latest ? formatTimeShort(latest.createdAt) : '';
                  const count = group.items.length;
                  return (
                    <button
                      key={group.authorId}
                      type="button"
                      onClick={() => setStoryViewerAuthorId(group.authorId)}
                      className="w-full rounded-[22px] p-3 bg-white/72 hover:bg-white/90 border border-white/90 shadow-sm flex items-center gap-3 text-left transition cursor-pointer active:scale-[0.99]"
                    >
                      <span
                        className={`relative p-[3px] rounded-full shrink-0 ${
                          group.hasUnseen ? 'xz-story-ring' : 'bg-slate-300/90'
                        }`}
                      >
                        <AvatarFrame
                          frameId={
                            isMine
                              ? resolveEffectiveAvatarFrame(user.role, user.avatarFrame)
                              : group.authorFrame
                          }
                          size={44}
                        >
                          <span
                            className="w-11 h-11 rounded-full border-2 border-white flex items-center justify-center text-white font-extrabold text-[15px]"
                            style={{
                              background: `linear-gradient(145deg, hsl(${getAvatarHue(group.authorId)} 65% 50%), hsl(${getAvatarHue(group.authorId)} 70% 34%))`,
                            }}
                          >
                            {getAvatarInitial(group.authorName, group.authorId)}
                          </span>
                        </AvatarFrame>
                        {count > 1 && (
                          <span className="absolute -bottom-0.5 -right-0.5 min-w-[20px] h-5 px-1 rounded-full bg-[#00684a] text-white text-[10.5px] font-extrabold border-2 border-white flex items-center justify-center shadow">
                            {count}
                          </span>
                        )}
                      </span>
                      <div className="min-w-0 flex-1">
                        <div className="flex items-center justify-between gap-2">
                          <span className="font-extrabold text-[14.5px] text-[var(--ink)] truncate">
                            {isMine ? (lang === 'en' ? 'My Story' : 'Story Saya') : group.authorName}
                          </span>
                          <span className="text-[11px] font-mono-id text-[var(--mute)] shrink-0">
                            {latestTime}
                          </span>
                        </div>
                        <div className="flex items-center gap-1.5 mt-0.5 text-[12px] font-semibold text-[var(--mute)]">
                          <span>
                            {count} {lang === 'en' ? (count > 1 ? 'stories' : 'story') : 'story'}
                          </span>
                          <span>·</span>
                          <span className="truncate">
                            {latest?.caption
                              ? latest.caption
                              : latest?.mediaType === 'video'
                                ? 'Video'
                                : lang === 'en'
                                  ? 'Photo'
                                  : 'Foto'}
                          </span>
                        </div>
                      </div>
                      <span className="w-8 h-8 rounded-full bg-[#00684a]/10 text-[#00684a] flex items-center justify-center shrink-0">
                        <Play className="w-3.5 h-3.5 fill-current" />
                      </span>
                    </button>
                  );
                })}
              </div>
            )}
            </div>
          </div>
        </div>

        {/* Modern Floating Pill Switcher [ Chat | Story ] with sliding thumb */}
        <div
          role="tablist"
          aria-label="Navigasi sidebar"
          className="absolute bottom-4 left-1/2 -translate-x-1/2 z-20 grid grid-cols-2 items-center p-1.5 rounded-full bg-white/90 backdrop-blur-xl border border-white shadow-[0_14px_34px_-10px_rgba(0,48,34,0.45)] min-w-[208px]"
        >
          <span
            aria-hidden="true"
            className={`xz-btn-primary absolute top-1.5 bottom-1.5 left-1.5 w-[calc(50%-6px)] rounded-full shadow-md pointer-events-none ${
              isSwiping ? '' : 'transition-transform duration-300 ease-[cubic-bezier(0.22,1,0.36,1)]'
            }`}
            style={{
              transform: `translate3d(${sidebarThumbProgress * 100}%, 0, 0)`,
            }}
          />
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === 'chat'}
            onClick={() => setSidebarTab('chat')}
            className={`relative z-10 px-4 py-2 rounded-full text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              sidebarThumbProgress < 0.5
                ? 'text-white'
                : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'
            }`}
          >
            <MessageCircle className="w-4 h-4" />
            <span>Chat</span>
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={sidebarTab === 'story'}
            onClick={() => setSidebarTab('story')}
            className={`relative z-10 px-4 py-2 rounded-full text-[13px] font-extrabold inline-flex items-center justify-center gap-1.5 transition-colors cursor-pointer ${
              sidebarThumbProgress >= 0.5
                ? 'text-white'
                : 'text-[var(--ink-soft)] hover:text-[var(--ink)]'
            }`}
          >
            <CircleDashed className="w-4 h-4" />
            <span>Story</span>
            {unseenStoryGroupCount > 0 && sidebarTab !== 'story' && (
              <span className="min-w-[18px] h-[18px] px-1 rounded-full bg-rose-500 text-white text-[10px] font-extrabold flex items-center justify-center shadow-sm">
                {unseenStoryGroupCount}
              </span>
            )}
          </button>
        </div>

        {/* Floating Quick Actions (smoothly fade out when swiping to Story) */}
        <button
          type="button"
          onClick={() => openChat(BOT_ID)}
          aria-label="Buka XZURE AI"
          title="Chat dengan XZURE AI"
          className={`xz-ai-av absolute right-4 bottom-[82px] md:bottom-[72px] w-11 h-11 rounded-full flex items-center justify-center cursor-pointer active:scale-95 transition-all duration-200 z-10 ${
            sidebarTab === 'chat'
              ? 'opacity-100 scale-100 pointer-events-auto'
              : 'opacity-0 scale-75 pointer-events-none'
          }`}
        >
          <AiSparkIcon className="w-5 h-5" />
        </button>

        <button
          type="button"
          onClick={() => setAddContactOpen(true)}
          aria-label="Cari ID baru"
          className={`xz-btn-primary md:hidden absolute right-4 bottom-4 w-13 h-13 rounded-full flex items-center justify-center cursor-pointer z-10 shadow-lg transition-all duration-200 ${
            sidebarTab === 'chat'
              ? 'opacity-100 scale-100 pointer-events-auto'
              : 'opacity-0 scale-75 pointer-events-none'
          }`}
        >
          <Plus className="w-6 h-6" />
        </button>
      </aside>

      {/* Main Chat Pane */}
      <section
        className={`rounded-[26px] sm:rounded-[32px] min-h-0 flex flex-col relative overflow-hidden ${
          currentPeerId ? 'flex' : 'hidden md:flex'
        }`}
        style={{
          background: wallpaperUrl
            ? `url(${wallpaperUrl}) center / cover no-repeat`
            : 'linear-gradient(155deg, rgba(255,255,255,0.22), rgba(255,255,255,0.06) 45%)',
        }}
      >
        {wallpaperUrl && (
          <div
            className="pointer-events-none absolute inset-0 bg-[#041d17] z-0"
            style={{ opacity: Math.min(0.75, Math.max(0, wallpaperDim)) }}
          />
        )}
        {!currentPeerId ? (
          <div className="relative z-10 m-auto xz-glass rounded-[34px] p-10 max-w-[440px] w-[90%] text-center flex flex-col items-center gap-4">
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
          <div className="relative z-10 flex flex-col h-full min-h-0">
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

              <AvatarFrame
                frameId={
                  currentPeerId === BOT_ID || activeIsGroup
                    ? 'none'
                    : activeSaved?.avatarFrame ||
                      (TEAM_META[currentPeerId]
                        ? resolveEffectiveAvatarFrame(TEAM_META[currentPeerId].role)
                        : 'none')
                }
                size={42}
              >
                <div
                  onClick={() => {
                    if (activeIsGroup && canManageActiveGroup) setGroupInfoOpen(true);
                  }}
                  className={`w-[42px] h-[42px] rounded-full flex items-center justify-center font-extrabold text-white shrink-0 ${
                    currentPeerId === BOT_ID
                      ? 'xz-ai-av'
                      : activeIsOfficial
                        ? `bg-gradient-to-br from-[#0284c7] via-[#059669] to-[#004d38] border-2 border-white/95 shadow ${
                            canManageActiveGroup ? 'cursor-pointer' : ''
                          }`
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
                  ) : activeIsSelf ? (
                    <Bookmark className="w-5 h-5" />
                  ) : activeIsOfficial ? (
                    <ShieldCheck className="w-5.5 h-5.5" />
                  ) : activeIsGroup ? (
                    <Users className="w-5 h-5" />
                  ) : (
                    getAvatarInitial(getDisplayName(currentPeerId), currentPeerId)
                  )}
                </div>
              </AvatarFrame>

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
                  {activeIsOfficial && (
                    <span className="inline-flex items-center gap-1 shrink-0">
                      <span className="inline-flex items-center gap-1 rounded-full bg-[#e0f2fe] border border-[#0284c7]/35 px-2 py-0.5 text-[10px] font-extrabold text-[#0369a1]">
                        <ShieldCheck className="w-3 h-3" />
                        OFFICIAL
                      </span>
                      <BadgeCheck className="w-4.5 h-4.5 text-sky-500 fill-sky-100 shrink-0" aria-label="Verified Official" />
                    </span>
                  )}
                  {activeIsGroup && activeGroup?.botEnabled && !activeIsOfficial && (
                    <span
                      title={lang === 'en' ? 'Anti-Coup Bot On' : 'Bot Anti-Kudeta Aktif'}
                      className="inline-flex items-center gap-1 rounded-full bg-[#ecfdf5] border border-[#10b981]/30 px-1.5 sm:px-2 py-0.5 text-[10px] font-extrabold text-[#047857] shrink-0"
                    >
                      <Bot className="w-3 h-3" />
                      <span className="hidden sm:inline">{lang === 'en' ? 'Anti-Coup' : 'Anti-Kudeta'}</span>
                    </span>
                  )}
                  {activeIsGroup && activeGroup?.onlyAdminChat && !activeIsOfficial && (
                    <span className="inline-flex items-center gap-1 rounded-full bg-[#fff7ed] border border-[#f97316]/35 px-2 py-0.5 text-[10px] font-extrabold text-[#9a3412] shrink-0">
                      <Lock className="w-2.5 h-2.5" />
                      OOA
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
                    ) : activeIsSelf ? (
                      <span className="text-[var(--mute)]">
                        {lang === 'en'
                          ? 'Saved Messages · Encrypted on this device'
                          : 'Pesan Tersimpan · Terenkripsi di perangkat ini'}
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

              {currentPeerId !== BOT_ID && !activeIsGroup && !activeIsSelf && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const peerId = currentPeerId;
                      const peerFrame =
                        activeSaved?.avatarFrame ||
                        (TEAM_META[peerId]
                          ? resolveEffectiveAvatarFrame(TEAM_META[peerId].role)
                          : undefined);
                      setActiveCall({
                        callId: generateUid('call'),
                        peerId,
                        peerName: getDisplayName(peerId),
                        peerAvatarFrame: peerFrame,
                        kind: 'voice',
                        direction: 'outgoing',
                      });
                    }}
                    aria-label={t.callVoiceTitle}
                    title={t.callVoiceTitle}
                    className="xz-btn-icon w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer text-[#00684a]"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const peerId = currentPeerId;
                      const peerFrame =
                        activeSaved?.avatarFrame ||
                        (TEAM_META[peerId]
                          ? resolveEffectiveAvatarFrame(TEAM_META[peerId].role)
                          : undefined);
                      setActiveCall({
                        callId: generateUid('call'),
                        peerId,
                        peerName: getDisplayName(peerId),
                        peerAvatarFrame: peerFrame,
                        kind: 'video',
                        direction: 'outgoing',
                      });
                    }}
                    aria-label={t.callVideoTitle}
                    title={t.callVideoTitle}
                    className="xz-btn-icon w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer text-[#0284c7]"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </>
              )}

              {activeIsGroup && activeGroup && (!activeIsOfficial || canManageActiveGroup) && (
                <>
                  <button
                    type="button"
                    onClick={() => {
                      const memberNames: Record<string, string> = {};
                      for (const mid of activeGroup.members) {
                        memberNames[mid] = mid === user.id ? user.name : getDisplayName(mid);
                      }
                      setActiveCall({
                        callId: generateUid('gcall'),
                        peerId: activeGroup.groupId,
                        peerName: activeGroup.name,
                        kind: 'voice',
                        direction: 'outgoing',
                        isGroup: true,
                        groupId: activeGroup.groupId,
                        memberIds: activeGroup.members.filter((m) => m !== SYSTEM_BOT_ID && m !== user.id),
                        memberNames,
                      });
                    }}
                    aria-label={lang === 'en' ? 'Group Voice Call' : 'Panggilan Suara Grup'}
                    title={lang === 'en' ? 'Group Voice Call' : 'Panggilan Suara Grup'}
                    className="xz-btn-icon w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer text-[#00684a]"
                  >
                    <Phone className="w-4 h-4" />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      const memberNames: Record<string, string> = {};
                      for (const mid of activeGroup.members) {
                        memberNames[mid] = mid === user.id ? user.name : getDisplayName(mid);
                      }
                      setActiveCall({
                        callId: generateUid('gcall'),
                        peerId: activeGroup.groupId,
                        peerName: activeGroup.name,
                        kind: 'video',
                        direction: 'outgoing',
                        isGroup: true,
                        groupId: activeGroup.groupId,
                        memberIds: activeGroup.members.filter((m) => m !== SYSTEM_BOT_ID && m !== user.id),
                        memberNames,
                      });
                    }}
                    aria-label={lang === 'en' ? 'Group Video Call' : 'Video Call Grup'}
                    title={lang === 'en' ? 'Group Video Call' : 'Video Call Grup'}
                    className="xz-btn-icon w-9 h-9 rounded-full flex items-center justify-center shrink-0 cursor-pointer text-[#0284c7]"
                  >
                    <Video className="w-4 h-4" />
                  </button>
                </>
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
                        : isOfficialGroupId(peer)
                          ? []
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
                      : peer !== BOT_ID && peer !== user.id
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
                            {
                              label: blockedIds.includes(peer)
                                ? lang === 'en'
                                  ? 'Unblock Contact'
                                  : 'Buka Blokir Kontak'
                                : lang === 'en'
                                  ? 'Block Contact'
                                  : 'Blokir Kontak',
                              icon: <Ban className="w-4 h-4" />,
                              danger: !blockedIds.includes(peer),
                              onClick: () => void handleToggleBlock(peer),
                            },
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
                    ...(peer !== BOT_ID && peer !== user.id && !isGroupId(peer)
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

            {/* Pinned Message Banner (Clickable to read full message) */}
            {activeGroup?.pinnedMsg && (
              <div className="relative z-10 mx-2.5 mb-1 rounded-2xl bg-[#ecfdf5]/94 hover:bg-[#d1fae5]/95 border border-[#10b981]/35 pl-3.5 pr-2 py-2 flex items-center gap-2.5 shadow-sm transition">
                <button
                  type="button"
                  onClick={() => {
                    setCustomPinnedModal(null);
                    setPinnedModalOpen(true);
                  }}
                  className="min-w-0 flex-1 flex items-center gap-2.5 text-left cursor-pointer"
                  aria-label={lang === 'en' ? 'Open full pinned message' : 'Lihat pesan disematkan secara utuh'}
                >
                  <Pin className="w-4 h-4 text-[#059669] shrink-0" />
                  <div className="min-w-0 flex-1">
                    <div className="text-[10.5px] font-extrabold uppercase tracking-wider text-[#047857] flex items-center gap-1.5">
                      <span>{t.pinnedBanner}</span>
                      <span className="text-[9.5px] font-semibold lowercase opacity-75">
                        · {lang === 'en' ? 'tap to read full' : 'ketuk untuk baca utuh'}
                      </span>
                    </div>
                    <div className="text-[12.5px] font-semibold text-[#064e3b] truncate">
                      {activeGroup.pinnedMsg.text}
                    </div>
                  </div>
                </button>
                {canManageActiveGroup && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      void handleGroupPinAction(activeGroup.groupId, 'unpin');
                    }}
                    aria-label={t.unpinMsg}
                    className="w-7 h-7 rounded-full hover:bg-white/75 flex items-center justify-center text-[#047857] cursor-pointer shrink-0"
                  >
                    <X className="w-3.5 h-3.5" />
                  </button>
                )}
              </div>
            )}

            {/* Messages Scroll Stream */}
            <div className="relative z-10 flex-1 min-h-0 overflow-y-auto overflow-x-hidden xz-scroll px-3 sm:px-6 py-3 flex flex-col gap-2.5">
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
                  <div key={entry.msg.id} id={`xz-msg-${entry.msg.id}`} className="flex flex-col min-w-0 max-w-full">
                    <MessageBubble
                      message={entry.msg}
                      userId={user.id}
                      peerLabel={getDisplayName(currentPeerId)}
                      isGroup={activeIsGroup}
                      isHidden={focusedAnchor?.msg.id === entry.msg.id}
                      canShowMenu={canManageActiveGroup}
                      onLongPressMine={handleMessageMenu}
                      onOpenMedia={setMediaViewer}
                      onOpenPinnedMsg={(pinText, msg) => {
                        setCustomPinnedModal({
                          text: pinText,
                          byId: msg.fromId || SYSTEM_BOT_ID,
                          at: msg.at,
                          msgId: msg.id,
                        });
                        setPinnedModalOpen(true);
                      }}
                      locLabels={{
                        title: t.locTitle,
                        openApp: t.locOpenApp,
                        openWeb: t.locOpenWeb,
                        pinHint: t.pinViewFullHint,
                      }}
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
                  </div>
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

              {activeIsGroup && botThinkingGroupId === currentPeerId && (
                <div className="xz-bot-card self-start rounded-[20px] px-4 py-3 inline-flex items-center gap-2.5 text-[12.5px] font-bold text-cyan-100">
                  <Bot className="w-4 h-4 text-cyan-300 shrink-0" />
                  <span className="inline-flex gap-1">
                    <span className="w-1.5 h-1.5 rounded-full bg-cyan-300 xz-dot-1" />
                    <span className="w-1.5 h-1.5 rounded-full bg-emerald-300 xz-dot-2" />
                    <span className="w-1.5 h-1.5 rounded-full bg-sky-300 xz-dot-3" />
                  </span>
                  <span>{lang === 'en' ? 'Group Guard Bot is thinking…' : 'Bot Penjaga Grup sedang berpikir…'}</span>
                </div>
              )}

              <div ref={messagesEndRef} />
            </div>

            {/* Composer (or frosted read-only banner when locked by XZ OFFICIAL, .OOA, or blocked contact) */}
            {activeIsBlocked ? (
              <div className="xz-glass m-2 sm:m-2.5 mt-1.5 px-4 py-3 rounded-[24px] flex items-center justify-between gap-3 border border-rose-300/60 bg-rose-50/90 text-rose-900">
                <div className="flex items-center gap-2 min-w-0">
                  <Ban className="w-4 h-4 text-rose-600 shrink-0" />
                  <span className="text-[12.5px] font-bold truncate">
                    {lang === 'en'
                      ? 'You blocked this contact. Unblock to send messages or call.'
                      : 'Anda memblokir kontak ini. Buka blokir untuk mengirim pesan atau menelepon.'}
                  </span>
                </div>
                <button
                  type="button"
                  onClick={() => void handleToggleBlock(currentPeerId)}
                  className="px-3 py-1.5 rounded-xl bg-rose-600 hover:bg-rose-700 text-white text-[11.5px] font-extrabold shrink-0 cursor-pointer"
                >
                  {lang === 'en' ? 'Unblock' : 'Buka Blokir'}
                </button>
              </div>
            ) : !activeGroupSendCheck.allowed ? (
              <div
                className={`xz-glass m-2 sm:m-2.5 mt-1.5 px-4 py-3.5 rounded-[24px] flex items-center justify-center gap-2.5 text-center border ${
                  activeGroupSendCheck.reason === 'official_only'
                    ? 'border-[#0284c7]/35 bg-[#e0f2fe]/88 text-[#0c4a6e]'
                    : 'border-[#f97316]/30 bg-[#fff7ed]/85 text-[#9a3412]'
                }`}
              >
                {activeGroupSendCheck.reason === 'official_only' ? (
                  <ShieldCheck className="w-4.5 h-4.5 shrink-0 text-[#0284c7]" />
                ) : (
                  <Lock className="w-4 h-4 shrink-0" />
                )}
                <span className="text-[12.5px] sm:text-[13px] font-bold">
                  {activeGroupSendCheck.reason === 'official_only'
                    ? lang === 'en'
                      ? 'Official XZ OFFICIAL broadcast channel — only Owner, Right Hand, and Left Hand can send messages.'
                      : 'Kanal pengumuman resmi XZ OFFICIAL — hanya Owner, Tangan Kanan, dan Tangan Kiri yang dapat mengirim pesan.'
                    : activeGroupSendCheck.reason === 'muted'
                      ? t.groupChatMutedBanner
                      : t.groupChatOnlyAdminBanner}
                </span>
              </div>
            ) : recordingVoice ? (
              <VoiceRecorderBar
                lang={lang}
                onSend={handleSendVoiceNote}
                onCancel={() => setRecordingVoice(false)}
                onError={(msg) => showToast(msg)}
              />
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
                rows={composerText ? Math.min(4, Math.max(1, composerText.split('\n').length)) : 1}
                value={composerText}
                maxLength={getMaxCharsForRole(user.role)}
                onChange={(e) => {
                  const val = e.target.value;
                  setComposerText(val);
                  if (currentPeerId && currentPeerId !== BOT_ID && currentPeerId !== user.id && val.trim().length > 0) {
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
                className={`flex-1 min-w-0 bg-transparent border-0 outline-none resize-none py-2 px-2 text-[15px] leading-[22px] font-medium text-[var(--ink)] placeholder:text-[var(--mute)] max-h-[110px] ${
                  composerText ? 'overflow-y-auto' : 'h-[38px] overflow-hidden whitespace-nowrap'
                }`}
              />

              {composerText.trim() || currentPeerId === BOT_ID ? (
                <button
                  type="submit"
                  disabled={!composerText.trim()}
                  aria-label="Kirim pesan"
                  className="xz-btn-primary w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                </button>
              ) : (
                <button
                  type="button"
                  onClick={() => setRecordingVoice(true)}
                  aria-label={lang === 'en' ? 'Record voice message' : 'Rekam pesan suara'}
                  title={lang === 'en' ? 'Voice message' : 'Pesan suara'}
                  className="xz-btn-primary w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer"
                >
                  <Mic className="w-4 h-4" />
                </button>
              )}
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
        wallpaperUrl={wallpaperUrl}
        wallpaperDim={wallpaperDim}
        chatColorTheme={chatColorTheme}
        onChangeChatColorTheme={handleChangeChatColorTheme}
        whatsappUrl={config.whatsappChannelUrl}
        onClose={() => setSettingsOpen(false)}
        onChangeLang={onChangeLang}
        onCopyId={() => void handleCopyMyId()}
        onSelectWallpaper={async (file) => {
          if (file.size > 15 * 1024 * 1024) {
            showToast(lang === 'en' ? 'Wallpaper max 15 MB.' : 'Wallpaper maksimal 15 MB.');
            return;
          }
          try {
            const compressed = await compressImageBlob(file);
            await saveMediaBlob(user.id, 'pref:wallpaper', compressed);
            const nextUrl = URL.createObjectURL(compressed);
            setWallpaperUrl((prev) => {
              if (prev) URL.revokeObjectURL(prev);
              return nextUrl;
            });
            showToast(lang === 'en' ? 'Chat wallpaper updated!' : 'Latar belakang chat diperbarui!');
          } catch {
            showToast(lang === 'en' ? 'Failed to save wallpaper.' : 'Gagal menyimpan wallpaper.');
          }
        }}
        onResetWallpaper={async () => {
          await saveMediaBlob(user.id, 'pref:wallpaper', new Blob([]));
          setWallpaperUrl((prev) => {
            if (prev) URL.revokeObjectURL(prev);
            return '';
          });
          showToast(lang === 'en' ? 'Wallpaper reset to default.' : 'Latar belakang dikembalikan ke default.');
        }}
        onChangeWallpaperDim={(dim) => {
          setWallpaperDim(dim);
          void savePref(user.id, 'wallpaperDim', dim);
        }}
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
          const nameChanged = next.name !== user.name && user.role === 'MEMBER';
          const frameChanged = next.avatarFrame !== resolveEffectiveAvatarFrame(user.role, user.avatarFrame);
          if (nameChanged || frameChanged) {
            try {
              const res = await apiFetch<{ user: UserProfile }>('/api/auth/profile', {
                method: 'PATCH',
                body: JSON.stringify({
                  ...(nameChanged ? { name: next.name } : {}),
                  ...(frameChanged ? { avatarFrame: next.avatarFrame } : {}),
                }),
              });
              onUserUpdate(res.user);
            } catch (err) {
              showToast(err instanceof ApiError ? err.message : 'Gagal memperbarui profil.');
              return;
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

      <XPanelDialog
        open={xPanelOpen && isTeamMember}
        user={user}
        lang={lang}
        onClose={() => setXPanelOpen(false)}
        onToast={showToast}
      />

      {/* Full Pinned Message Modal (supports both group banner & clickable Bot pinned announcements) */}
      {pinnedModalOpen && (customPinnedModal || activeGroup?.pinnedMsg) && (() => {
        const pinData = customPinnedModal || {
          text: activeGroup!.pinnedMsg!.text,
          byId: activeGroup!.pinnedMsg!.byId,
          at: activeGroup!.pinnedMsg!.at,
          msgId: activeGroup!.pinnedMsg!.id,
        };
        const closePinModal = () => {
          setPinnedModalOpen(false);
          setCustomPinnedModal(null);
        };
        return (
          <div
            className="fixed inset-0 z-50 bg-[#01241c]/55 backdrop-blur-md flex items-center justify-center p-4"
            onClick={closePinModal}
          >
            <div
              role="dialog"
              aria-modal="true"
              aria-label={t.pinnedBanner}
              onClick={(e) => e.stopPropagation()}
              className="xz-glass w-full max-w-[500px] rounded-[28px] p-5 sm:p-6 flex flex-col gap-3.5 max-h-[85dvh] overflow-hidden"
            >
              <div className="flex items-center justify-between gap-2">
                <div className="flex items-center gap-2.5 min-w-0">
                  <span className="w-9 h-9 rounded-xl bg-[#059669] text-white flex items-center justify-center shrink-0">
                    <Pin className="w-4.5 h-4.5" />
                  </span>
                  <div className="min-w-0">
                    <h3 className="text-[16px] font-extrabold text-[var(--ink)] truncate">
                      {t.pinnedBanner}
                    </h3>
                    <div className="text-[11.5px] font-semibold text-[var(--mute)] truncate">
                      {activeGroup?.name ? `${activeGroup.name} · ` : ''}
                      {pinData.byId === SYSTEM_BOT_ID
                        ? 'Bot Penjaga Grup · ID 0'
                        : TEAM_META[pinData.byId]?.name || `ID ${pinData.byId}`}{' '}
                      · {formatTimeShort(pinData.at)}
                    </div>
                  </div>
                </div>
                <button
                  type="button"
                  onClick={closePinModal}
                  aria-label={t.close}
                  className="w-9 h-9 rounded-full bg-white/80 hover:bg-white flex items-center justify-center cursor-pointer shrink-0"
                >
                  <X className="w-4 h-4" />
                </button>
              </div>

              <div className="flex-1 min-h-0 overflow-y-auto overflow-x-hidden xz-scroll rounded-2xl bg-white/85 border border-white p-4 text-[14.5px] leading-relaxed text-[var(--ink)] whitespace-pre-wrap break-words [overflow-wrap:anywhere]">
                {renderBoldText(pinData.text)}
              </div>

              <div className="flex flex-wrap items-center justify-end gap-2 pt-1">
                <button
                  type="button"
                  onClick={() => {
                    void navigator.clipboard?.writeText(pinData.text).then(
                      () => {
                        setCopiedPin(true);
                        window.setTimeout(() => setCopiedPin(false), 1600);
                        showToast(lang === 'en' ? 'Pinned message copied!' : 'Pesan disalin!');
                      },
                      () => showToast(lang === 'en' ? 'Copy failed.' : 'Gagal menyalin pesan.')
                    );
                  }}
                  className="min-h-[40px] px-3.5 rounded-xl bg-white/85 hover:bg-white border border-white text-[12.5px] font-bold text-[var(--ink)] inline-flex items-center gap-1.5 cursor-pointer"
                >
                  {copiedPin ? <Check className="w-3.5 h-3.5 text-[#059669]" /> : <Copy className="w-3.5 h-3.5" />}
                  <span>{lang === 'en' ? 'Copy' : 'Salin'}</span>
                </button>
                <button
                  type="button"
                  onClick={() => {
                    const targetMsgId = pinData.msgId;
                    closePinModal();
                    if (targetMsgId) {
                      window.requestAnimationFrame(() => {
                        const el = document.getElementById(`xz-msg-${targetMsgId}`);
                        if (el) {
                          el.scrollIntoView({ behavior: 'smooth', block: 'center' });
                        } else {
                          showToast(
                            lang === 'en'
                              ? 'Original message is not stored on this device.'
                              : 'Pesan asli tidak tersimpan di perangkat ini.'
                          );
                        }
                      });
                    }
                  }}
                  className="xz-btn-primary min-h-[40px] px-4 rounded-xl text-[12.5px] font-bold inline-flex items-center gap-1.5 cursor-pointer"
                >
                  <Search className="w-3.5 h-3.5" />
                  <span>{lang === 'en' ? 'Jump to Message' : 'Ke Pesan'}</span>
                </button>
                {canManageActiveGroup && activeGroup && !customPinnedModal && (
                  <button
                    type="button"
                    onClick={() => {
                      closePinModal();
                      void handleGroupPinAction(activeGroup.groupId, 'unpin');
                    }}
                    className="min-h-[40px] px-3.5 rounded-xl bg-[#ffe3e8] hover:bg-[#fecdd3] text-[#9f1239] text-[12.5px] font-bold cursor-pointer"
                  >
                    {t.unpinMsg}
                  </button>
                )}
              </div>
            </div>
          </div>
        );
      })()}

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
          if (peer !== BOT_ID && peer !== user.id) {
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

      <CallOverlay
        call={activeCall}
        currentUserId={user.id}
        currentUserName={user.name}
        currentUserFrame={resolveEffectiveAvatarFrame(user.role, user.avatarFrame)}
        iceServers={config.iceServers}
        incomingSignal={callSignalQueue[0] || null}
        onSignalConsumed={() => setCallSignalQueue((q) => q.slice(1))}
        lang={lang}
        onSendSignal={async (payload) => {
          try {
            await apiFetch('/api/calls/signal', {
              method: 'POST',
              body: JSON.stringify(payload),
            });
          } catch (err) {
            if (payload.signalType === 'ice' || payload.signalType === 'ringing') {
              return;
            }
            throw err;
          }
        }}
        onEnd={(note) => {
          const endedId = activeCallRef.current?.callId;
          if (endedId) {
            endedCallIdsRef.current.add(endedId);
            if (endedCallIdsRef.current.size > 30) {
              const first = endedCallIdsRef.current.values().next().value;
              if (first) endedCallIdsRef.current.delete(first);
            }
          }
          setActiveCall(null);
          setCallSignalQueue([]);
          if (note) showToast(note);
        }}
      />

      <StoryComposerModal
        open={storyComposerOpen}
        onClose={() => setStoryComposerOpen(false)}
        onPublish={handlePublishStory}
      />

      {storyViewerAuthorId !== null && stories.length > 0 && (
        <StoryViewerModal
          stories={stories}
          initialGroupAuthorId={storyViewerAuthorId}
          currentUserId={user.id}
          isOwner={user.role === 'OWNER'}
          mediaUrlMap={storyMediaUrls}
          onClose={() => setStoryViewerAuthorId(null)}
          onDelete={handleDeleteStory}
          onMarkViewed={handleMarkStoryViewed}
        />
      )}

      {/* Toast Notification (always above all modals/overlays) */}
      {toast && (
        <div
          role="status"
          className="fixed top-3 left-1/2 -translate-x-1/2 z-[200] rounded-full bg-white/95 border border-white px-4 sm:px-5 py-2 sm:py-2.5 text-[12.5px] sm:text-[13px] font-bold text-[var(--ink)] shadow-[0_12px_30px_rgba(0,36,26,0.28)] max-w-[92vw] text-center pointer-events-none"
        >
          {toast}
        </div>
      )}
    </main>
  );
}
