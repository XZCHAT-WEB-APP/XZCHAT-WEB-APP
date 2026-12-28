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

export interface UserProfile {
  id: string;
  name: string;
  email?: string;
  picture?: string;
  role: TeamRole;
  roleLabel: string;
  dailyLimit: number;
  usedToday: number;
  remainingToday: number;
  isUnlimited?: boolean;
  provider: 'local' | 'google' | 'team';
}

export interface PublicContactResult {
  id: string;
  isTeam: boolean;
  role: TeamRole;
  roleLabel: string;
  displayLabel: string;
}

export interface SavedContact {
  contactId: string;
  alias: string;
  fav: boolean;
  savedAt: number;
  isTeam?: boolean;
  role?: TeamRole;
  roleLabel?: string;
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
  createdAt: number;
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
  | { cmd: 'ooa'; target: 'all' | string }
  | { cmd: 'uooa'; target: 'all' | string };

export interface ChatMessage {
  id: string;
  kind: MessageKind;
  at: number;
  mine: boolean;
  ok?: boolean;
  edited?: boolean;
  gone?: boolean;
  text?: string;
  name?: string;
  size?: number;
  mime?: string;
  mediaKey?: string;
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

export interface ClientConfig {
  googleClientId: string;
  turnstileSiteKey: string;
  whatsappChannelUrl: string;
  aiModels: AiModelOption[];
  portalConfigured?: boolean;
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

export interface RelayEvent {
  fromId: string;
  msgId: string;
  p2pType: 'new' | 'edit' | 'delete' | 'vote' | 'group_deleted';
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
  at: number;
  isGroup?: boolean;
  groupId?: string;
  groupName?: string;
  groupMeta?: GroupInfo;
  bratText?: string;
}

export type StickerPlayState = 'idle' | 'playing' | 'ended';
