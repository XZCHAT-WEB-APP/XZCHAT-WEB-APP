export type TeamRole = 'OWNER' | 'TANGAN_KANAN' | 'TANGAN_KIRI' | 'MEMBER';

export type AiModelId =
  | 'gemini-3.5-flash-lite'
  | 'gemini-2.5-flash'
  | 'gemini-2.5-flash-lite'
  | 'gemini-4-hydrogen';

export interface AiModelOption {
  id: AiModelId;
  label: string;
  desc: string;
}

export type AvatarFrameId =
  | 'none'
  | 'royal_gold'
  | 'elite_blue'
  | 'elite_red'
  | 'cyber_cyan'
  | 'emerald_aura'
  | 'solar_phoenix'
  | 'frost_crystal'
  | 'sakura_bloom'
  | 'obsidian_neon'
  | 'ocean_wave'
  | 'amber_rune'
  | 'silver_wing'
  | 'aurora_prism'
  | 'crimson_blade'
  | 'rose_quartz'
  | 'violet_velvet';

export type ChatColorThemeId =
  | 'emerald'
  | 'ocean'
  | 'violet'
  | 'rose'
  | 'amber'
  | 'crimson'
  | 'cyan'
  | 'slate';

export type StoryFilterId =
  | 'normal'
  | 'vivid'
  | 'cinematic'
  | 'noir'
  | 'golden'
  | 'cyberpunk'
  | 'rose'
  | 'emerald_mist'
  | 'retro'
  | 'frost'
  | 'sunset'
  | 'contrast';

export type StoryMusicId =
  | 'none'
  | 'emerald_pulse'
  | 'synthwave'
  | 'lofi_chill'
  | 'night_city'
  | 'sunset_groove'
  | 'soft_piano'
  | 'cyber_drift'
  | 'acoustic_breeze'
  | 'custom';

export interface StoryItem {
  id: string;
  authorId: string;
  authorName: string;
  authorRole: TeamRole;
  authorFrame?: AvatarFrameId;
  mediaType: 'image' | 'video';
  mediaId: string;
  mime: string;
  caption?: string;
  filterId: StoryFilterId;
  musicId: StoryMusicId;
  musicTitle?: string;
  musicMediaId?: string;
  musicMime?: string;
  replaceVideoAudio?: boolean;
  createdAt: number;
  expiresAt: number;
  viewedBy?: string[];
}

export interface BanInfo {
  permanent: boolean;
  banUntil: number; // -1 for permanent ban, otherwise epoch ms
  banReason: string;
  bannedAt?: number | null;
}

export interface UserProfile {
  id: string;
  name: string;
  email?: string;
  picture?: string;
  avatarFrame?: AvatarFrameId;
  role: TeamRole;
  roleLabel: string;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  isUnlimited?: boolean;
  provider: 'local' | 'google' | 'team';
  blockedIds?: string[];
  banUntil?: number | null;
  banReason?: string;
  bannedAt?: number | null;
}

export interface PublicContactResult {
  id: string;
  isTeam: boolean;
  role: TeamRole;
  roleLabel: string;
  displayLabel: string;
  avatarFrame?: AvatarFrameId;
}

export interface SavedContact {
  contactId: string;
  alias: string;
  fav: boolean;
  savedAt: number;
  isTeam?: boolean;
  role?: TeamRole;
  roleLabel?: string;
  avatarFrame?: AvatarFrameId;
}

export type MessageKind =
  | 'text'
  | 'image'
  | 'video'
  | 'audio'
  | 'file'
  | 'sticker'
  | 'loc'
  | 'contact'
  | 'poll';

export interface PollData {
  multi: boolean;
  opts: string[];
  votesMe: number[];
  votesPeer: number[];
}

export interface StickerMeta {
  vid: boolean;
  snd: boolean;
  mime: string;
  amime?: string;
  asize?: number;
  mediaId?: string;
  /** Default single-shot playback: never loops automatically, always replayable. */
  loop?: false;
}

export type AppLang = 'id' | 'en';

export interface GroupPinnedMessage {
  id: string;
  text: string;
  byId: string;
  at: number;
}

export interface GroupInfo {
  groupId: string;
  name: string;
  ownerId: string;
  admins: string[];
  members: string[];
  botEnabled: boolean;
  antiKudeta: boolean;
  botAllowAll?: boolean;
  onlyAdminChat?: boolean;
  mutedIds?: string[];
  allowedIds?: string[];
  pinnedMsg?: GroupPinnedMessage;
  isOfficial?: boolean;
  createdAt: number;
}

export interface TeamMemberSummary {
  id: string;
  username: string;
  displayName: string;
  role: TeamRole;
  roleLabel: string;
  avatarFrame?: AvatarFrameId;
  createdAt: number;
  lastLoginAt: number;
  banUntil?: number | null;
  banReason?: string;
  bannedBy?: string;
  isBanned?: boolean;
}

export type GroupBotCommand =
  | { cmd: 'menu' }
  | { cmd: 'brat'; text: string }
  | { cmd: 'darktp'; text: string }
  | { cmd: 'ho'; targetId: string }
  | { cmd: 'ad'; targetId: string }
  | { cmd: 'adm'; targetId: string }
  | { cmd: 'radm'; targetId: string }
  | { cmd: 'rgb' }
  | { cmd: 'rac' }
  | { cmd: 'ooa'; target: 'all' | string }
  | { cmd: 'uooa'; target: 'all' | string };

export interface ChatMessage {
  id: string;
  kind: MessageKind;
  at: number;
  mine: boolean;
  ok?: boolean;
  /** True when recipient is currently banned: renders single grey checkmark (✓). */
  singleTick?: boolean;
  edited?: boolean;
  gone?: boolean;
  text?: string;
  name?: string;
  size?: number;
  mime?: string;
  mediaKey?: string;
  mediaId?: string;
  audioKey?: string;
  sticker?: StickerMeta;
  lat?: number;
  lon?: number;
  cid?: string;
  poll?: PollData;
  fromId?: string;
  isSystemBot?: boolean;
  bratText?: string;
}

export interface StickerLibraryItem {
  id: string;
  name: string;
  vid: boolean;
  snd: boolean;
  fav: boolean;
  mime: string;
  amime: string;
  createdAt: number;
  /** Optional flag for built-in demo audio sticker (generated cleanly via Web Audio / canvas). */
  demoPreset?: 'chime' | 'bell' | 'spark';
}

export interface MaintenanceInfo {
  enabled: boolean;
  message: string;
  updatedAt: number | null;
  whatsappChannelUrl: string;
}

export interface ClientConfig {
  googleClientId: string;
  turnstileSiteKey: string;
  whatsappChannelUrl: string;
  aiModels: AiModelOption[];
  portalConfigured?: boolean;
  maintenance?: MaintenanceInfo;
  iceServers?: RTCIceServer[];
  teamClaimAvailable: {
    owner: boolean;
    kanan: boolean;
    kiri: boolean;
  };
}

export interface CaptchaChallenge {
  id: string;
  svg: string;
  token: string;
  expiresAt: number;
}

export interface CallSignalData {
  callId: string;
  groupId?: string;
  kind: 'voice' | 'video';
  signalType: 'offer' | 'answer' | 'ice' | 'ringing' | 'reject' | 'hangup';
  sdp?: string;
  candidate?: {
    candidate: string;
    sdpMid?: string | null;
    sdpMLineIndex?: number | null;
  };
}

export interface RelayEvent {
  fromId: string;
  msgId: string;
  p2pType: 'new' | 'edit' | 'delete' | 'vote' | 'group_deleted' | 'group_cleared' | 'call_signal';
  kind?: MessageKind;
  text?: string;
  lat?: number;
  lon?: number;
  cid?: string;
  enc?: {
    v: number;
    iv: string;
    ct: string;
  };
  poll?: {
    opts: string[];
    multi: boolean;
    sel?: number[];
  };
  callSignal?: CallSignalData;
  at: number;
  isGroup?: boolean;
  groupId?: string;
  groupName?: string;
  groupMeta?: GroupInfo;
  bratText?: string;
  mediaId?: string;
  mediaName?: string;
  mediaMime?: string;
  mediaSize?: number;
  stickerMeta?: StickerMeta;
}

export type StickerPlayState = 'idle' | 'playing' | 'ended';
