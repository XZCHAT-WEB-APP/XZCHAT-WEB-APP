import { useEffect, useRef, useState } from 'react';
import { Bot, Check, CheckCheck, Download, FileText, MapPin, MoreVertical } from 'lucide-react';
import type { ChatMessage } from '../types/xzchat';
import {
  SYSTEM_BOT_ID,
  TEAM_META,
  formatFileSize,
  formatTimeShort,
  inferMime,
  isSafeHttpUrl,
} from '../utils/chatLogic';
import { fetchMediaBlob } from '../utils/api';
import { loadMediaBlob, saveMediaBlob } from '../utils/vault';
import { RoleInlineLabel } from './BrandMark';
import { StickerPlayer } from './StickerPlayer';
import { VoiceNotePlayer } from './VoiceNotePlayer';

interface MessageBubbleProps {
  message: ChatMessage;
  userId: string;
  peerLabel: string;
  isGroup?: boolean;
  isFocused?: boolean;
  isHidden?: boolean;
  canShowMenu?: boolean;
  onLongPressMine: (message: ChatMessage, anchorEl: HTMLElement) => void;
  onOpenMedia: (media: { kind: 'image' | 'video'; src: string; name: string }) => void;
  onSaveStickerFav: (message: ChatMessage) => void;
  onOpenContactId: (cid: string) => void;
  onVotePoll: (message: ChatMessage, optionIndex: number) => void;
  onOpenPinnedMsg?: (text: string, message: ChatMessage) => void;
  locLabels?: { title: string; openApp: string; openWeb: string; pinHint: string };
}

export function renderBoldText(text: string) {
  const parts = text.split(/(\*\*[^*\n]+\*\*)/g);
  return parts.map((part, i) =>
    part.startsWith('**') && part.endsWith('**') && part.length > 4 ? (
      <strong key={i} className="font-extrabold">
        {part.slice(2, -2)}
      </strong>
    ) : (
      <span key={i}>{part}</span>
    )
  );
}

function MediaAttachment({
  message,
  userId,
  onOpenMedia,
}: {
  message: ChatMessage;
  userId: string;
  onOpenMedia: (media: { kind: 'image' | 'video'; src: string; name: string }) => void;
}) {
  const [url, setUrl] = useState('');
  const [missing, setMissing] = useState(false);
  const [downloading, setDownloading] = useState(false);

  useEffect(() => {
    let active = true;
    let objUrl = '';
    setMissing(false);
    setUrl('');

    if (!message.mediaKey && !message.mediaId) {
      setMissing(true);
      return;
    }

    const kind =
      message.kind === 'video'
        ? 'video'
        : message.kind === 'audio'
          ? 'audio'
          : message.kind === 'image'
            ? 'image'
            : 'file';

    (async () => {
      let blob: Blob | null = null;
      if (message.mediaKey) {
        blob = await loadMediaBlob(userId, message.mediaKey);
      }
      if (!active) return;

      if (!blob && message.mediaId) {
        setDownloading(true);
        try {
          const downloaded = await fetchMediaBlob(message.mediaId);
          if (!active) return;
          if (downloaded) {
            blob = downloaded;
            const cacheKey = message.mediaKey || `msg:dl:${message.mediaId}`;
            void saveMediaBlob(userId, cacheKey, downloaded);
          }
        } catch {
          // ignore network error and show fallback
        } finally {
          if (active) setDownloading(false);
        }
      }
      if (!active) return;
      if (!blob) {
        setMissing(true);
        return;
      }
      const mime = inferMime(blob.type || message.mime, message.name, kind);
      const norm = blob.type === mime ? blob : new Blob([blob], { type: mime });
      objUrl = URL.createObjectURL(norm);
      setUrl(objUrl);
    })();
    return () => {
      active = false;
      if (objUrl) URL.revokeObjectURL(objUrl);
    };
  }, [message.mediaKey, message.mediaId, message.kind, message.mime, message.name, userId]);

  if (downloading) {
    return <div className="text-[12px] opacity-80 py-2 px-1">Mengunduh media…</div>;
  }

  if (missing) {
    return <div className="text-[12px] opacity-80 py-1">Berkas tidak tersimpan di perangkat ini.</div>;
  }

  if (message.kind === 'file') {
    return (
      <a
        href={url || '#'}
        download={message.name || 'berkas'}
        className={`flex items-center gap-2.5 py-1.5 no-underline ${
          message.mine ? 'text-white' : 'text-[var(--ink)]'
        }`}
      >
        <span className="w-9 h-9 rounded-xl bg-black/15 flex items-center justify-center shrink-0">
          <FileText className="w-4 h-4" />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block text-[13.5px] font-bold truncate">{message.name || 'Berkas'}</span>
          <span className="block text-[11px] opacity-80">{formatFileSize(message.size || 0)}</span>
        </span>
        <Download className="w-4 h-4 shrink-0 opacity-80" />
      </a>
    );
  }

  if (message.kind === 'audio') {
    return url ? (
      <VoiceNotePlayer src={url} name={message.name} mine={message.mine} />
    ) : (
      <div className="text-[12px] opacity-80 py-1">Memuat audio…</div>
    );
  }

  if (message.kind === 'video') {
    return (
      <button
        type="button"
        onClick={() => url && onOpenMedia({ kind: 'video', src: url, name: message.name || 'video.mp4' })}
        aria-label={`Putar video ${message.name || ''}`}
        className="relative w-[min(320px,72vw)] max-h-[340px] rounded-2xl overflow-hidden bg-[#0a1924] flex items-center justify-center cursor-pointer"
      >
        {url && (
          <video
            src={url}
            playsInline
            loop={false}
            muted
            preload="metadata"
            className="w-full max-h-[340px] object-contain"
          />
        )}
        <span className="absolute inset-0 m-auto w-12 h-12 rounded-full bg-black/55 text-white border-2 border-white/85 flex items-center justify-center text-[18px]">
          ▶
        </span>
      </button>
    );
  }

  return (
    <button
      type="button"
      onClick={() => url && onOpenMedia({ kind: 'image', src: url, name: message.name || 'foto.jpg' })}
      aria-label={`Lihat foto ${message.name || ''}`}
      className="w-[min(320px,72vw)] max-h-[340px] rounded-2xl overflow-hidden bg-[#0a1924]/10 flex items-center justify-center cursor-pointer"
    >
      {url ? (
        <img
          src={url}
          alt={message.name || 'Foto'}
          className="w-full max-h-[340px] object-contain rounded-2xl"
        />
      ) : (
        <span className="py-10 text-[12px] opacity-75">Memuat foto…</span>
      )}
    </button>
  );
}

export function MessageBubble({
  message,
  userId,
  peerLabel,
  isGroup = false,
  isFocused = false,
  isHidden = false,
  canShowMenu = false,
  onLongPressMine,
  onOpenMedia,
  onSaveStickerFav,
  onOpenContactId,
  onVotePoll,
  onOpenPinnedMsg,
  locLabels,
}: MessageBubbleProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const timerRef = useRef<number | null>(null);
  const [pressing, setPressing] = useState(false);

  const allowMenu = !isFocused && (message.mine || canShowMenu);

  const cancelPress = () => {
    if (timerRef.current !== null) {
      window.clearTimeout(timerRef.current);
      timerRef.current = null;
    }
    setPressing(false);
  };

  const startPress = () => {
    if (!allowMenu) return;
    cancelPress();
    setPressing(true);
    timerRef.current = window.setTimeout(() => {
      setPressing(false);
      if (wrapRef.current) onLongPressMine(message, wrapRef.current);
    }, 460);
  };

  const handleContextMenu = (e: React.MouseEvent) => {
    if (!allowMenu) return;
    e.preventDefault();
    cancelPress();
    if (wrapRef.current) onLongPressMine(message, wrapRef.current);
  };

  const isSticker = message.kind === 'sticker';
  const isVisualMedia = message.kind === 'image' || message.kind === 'video';
  const mapUrl =
    message.kind === 'loc' && message.lat != null && message.lon != null
      ? `https://www.google.com/maps?q=${message.lat},${message.lon}`
      : '';

  if (message.isSystemBot || message.fromId === SYSTEM_BOT_ID) {
    const bodyStr = message.text || '';
    const isCoup = bodyStr.includes('ANTI-KUDETA') || bodyStr.includes('ANTI-COUP');
    const isPinnedAnn = bodyStr.includes('[PINNED ANNOUNCEMENT]') || bodyStr.includes('PENGUMUMAN DISEMATKAN');
    const isMenu = bodyStr.includes('[MENU BOT') || bodyStr.includes('[GROUP GUARD BOT') || bodyStr.includes('1. .BRAT');
    const isBotSticker = message.kind === 'sticker' && message.mediaKey && message.sticker;

    if (isBotSticker) {
      return (
        <div
          ref={wrapRef}
          className="group relative self-start items-start flex flex-col max-w-[min(86%,300px)] my-1.5"
        >
          <div className="inline-flex items-center gap-1.5 px-2.5 py-1 mb-1 rounded-full bg-[#ecfdf5]/95 border border-[#10b981]/35 text-[10.5px] font-extrabold tracking-wider uppercase text-[#064e3b] shadow-sm">
            <Bot className="w-3.5 h-3.5 shrink-0" />
            <span>Bot Penjaga Grup · ID 0</span>
          </div>
          <div className="rounded-2xl p-1 bg-white shadow-[0_6px_22px_rgba(4,40,30,0.18)] border border-black/10">
            <StickerPlayer
              userId={userId}
              mediaKey={message.mediaKey!}
              audioKey={message.audioKey}
              vid={message.sticker!.vid}
              snd={message.sticker!.snd}
              mime={message.sticker!.mime}
              amime={message.sticker!.amime}
              sizeClass="w-[204px] h-[204px] max-w-[68vw] aspect-square"
              onSaveFav={() => onSaveStickerFav(message)}
              onOpenImage={(src) => onOpenMedia({ kind: 'image', src, name: message.name || 'brat-stiker.png' })}
            />
          </div>
          <div className="mt-1 px-1 text-[10.5px] font-semibold text-white/80 drop-shadow-sm">
            {formatTimeShort(message.at)}
          </div>
        </div>
      );
    }

    const cleanedPinText = bodyStr.replace(/^[^\n]*\[PINNED ANNOUNCEMENT\][^\n]*\n?/i, '').trim() || bodyStr;
    const BotContainerTag = isPinnedAnn && onOpenPinnedMsg ? 'button' : 'div';

    return (
      <BotContainerTag
        {...(isPinnedAnn && onOpenPinnedMsg
          ? {
              type: 'button' as const,
              onClick: () => onOpenPinnedMsg(cleanedPinText, message),
              title: locLabels?.pinHint || 'Klik untuk lihat pesan penuh',
            }
          : {})}
        className={`self-start min-w-0 max-w-[94%] sm:max-w-[82%] overflow-hidden rounded-2xl px-4 py-3.5 my-1.5 text-left ${
          isPinnedAnn && onOpenPinnedMsg ? 'cursor-pointer hover:brightness-[1.08] transition active:scale-[0.99]' : ''
        } ${
          isCoup
            ? 'bg-gradient-to-br from-[#4c0519]/95 via-[#881337]/95 to-[#1f2937]/95 border border-rose-400/70 text-rose-50 shadow-[0_8px_28px_-8px_rgba(225,29,72,0.55)]'
            : 'xz-bot-card'
        }`}
      >
        <div
          className={`flex items-center justify-between gap-2 text-[10.5px] font-extrabold tracking-wider uppercase mb-2 pb-2 border-b ${
            isCoup ? 'border-rose-300/25' : 'border-cyan-300/25'
          }`}
        >
          <span className="inline-flex items-center gap-2 min-w-0">
            <span
              className={`w-6 h-6 rounded-lg flex items-center justify-center shrink-0 border shadow-inner ${
                isCoup
                  ? 'bg-rose-500/30 border-rose-300/50 text-rose-100'
                  : 'bg-cyan-400/20 border-cyan-300/50 text-cyan-200'
              }`}
            >
              <Bot className="w-3.5 h-3.5" />
            </span>
            <span className="truncate font-extrabold text-[11px] tracking-wide">
              {isCoup ? 'BOT ANTI-KUDETA · ID 0' : 'BOT PENJAGA GRUP · ID 0'}
            </span>
            <span
              className={`px-1.5 py-0.5 rounded-md text-[9px] font-extrabold tracking-widest shrink-0 ${
                isCoup
                  ? 'bg-rose-400/25 text-rose-100 border border-rose-300/40'
                  : 'bg-emerald-400/25 text-emerald-100 border border-emerald-300/40'
              }`}
            >
              SISTEM
            </span>
          </span>
          {isPinnedAnn && onOpenPinnedMsg && (
            <span className="text-[10px] font-bold normal-case tracking-normal text-cyan-200 bg-cyan-500/20 border border-cyan-300/35 px-2 py-0.5 rounded-full shrink-0">
              {locLabels?.pinHint || 'Lihat penuh'}
            </span>
          )}
        </div>
        <div
          className={`min-w-0 max-w-full text-[13px] font-semibold leading-relaxed whitespace-pre-wrap break-words [overflow-wrap:anywhere] ${
            isMenu ? 'font-mono-id text-[12px] text-cyan-50' : 'leading-snug'
          }`}
        >
          {renderBoldText(bodyStr)}
        </div>
      </BotContainerTag>
    );
  }

  return (
    <div
      ref={wrapRef}
      onTouchStart={startPress}
      onTouchMove={cancelPress}
      onTouchEnd={cancelPress}
      onTouchCancel={cancelPress}
      onContextMenu={handleContextMenu}
      className={`group relative min-w-0 max-w-[min(86%,540px)] flex flex-col ${
        message.mine ? 'self-end items-end' : 'self-start items-start'
      } transition-transform ${pressing ? 'scale-[0.97]' : ''} ${
        isFocused ? 'xz-focused-bubble max-w-[min(90vw,460px)]' : ''
      } ${isHidden ? 'invisible' : ''}`}
    >
      <div
        className={
          isSticker
            ? 'p-0.5 flex flex-col'
            : `relative min-w-0 max-w-full overflow-hidden ${
                message.mine ? 'xz-msg-mine' : 'xz-msg-peer'
              } ${isVisualMedia ? 'p-1.5 pb-2' : message.kind === 'loc' ? 'p-2.5' : 'px-3.5 pt-2.5 pb-2'} whitespace-pre-wrap break-words [overflow-wrap:anywhere]`
        }
      >
        {isGroup && !message.mine && message.fromId && (
          <div className="flex items-center gap-1.5 mb-1 text-[11px] font-extrabold text-[#00684a] min-w-0">
            <span className="font-mono-id truncate">
              {TEAM_META[message.fromId]?.name || `ID ${message.fromId}`}
            </span>
            <RoleInlineLabel id={message.fromId} role={TEAM_META[message.fromId]?.role} />
          </div>
        )}

        {message.kind === 'text' && (
          <div className="min-w-0 max-w-full text-[14.5px] leading-[1.48] break-words [overflow-wrap:anywhere]">
            {renderBoldText(message.text || '')}
          </div>
        )}

        {isSticker && (message.mediaKey || message.mediaId) && message.sticker && (
          <StickerPlayer
            userId={userId}
            mediaKey={message.mediaKey || `msg:dl:${message.mediaId}`}
            mediaId={message.mediaId}
            audioKey={message.audioKey}
            vid={message.sticker.vid}
            snd={message.sticker.snd}
            mime={message.sticker.mime}
            amime={message.sticker.amime}
            onSaveFav={() => onSaveStickerFav(message)}
            onOpenImage={(src) => onOpenMedia({ kind: 'image', src, name: message.name || 'stiker.png' })}
          />
        )}

        {(message.kind === 'image' ||
          message.kind === 'video' ||
          message.kind === 'audio' ||
          message.kind === 'file') && (
          <MediaAttachment message={message} userId={userId} onOpenMedia={onOpenMedia} />
        )}

        {message.kind === 'loc' && message.lat != null && message.lon != null && mapUrl && isSafeHttpUrl(mapUrl) && (() => {
          const lat = Number(message.lat);
          const lon = Number(message.lon);
          const d = 0.004;
          const bbox = `${(lon - d).toFixed(5)},${(lat - d).toFixed(5)},${(lon + d).toFixed(5)},${(lat + d).toFixed(5)}`;
          const embedUrl = `https://www.openstreetmap.org/export/embed.html?bbox=${encodeURIComponent(bbox)}&layer=mapnik&marker=${lat.toFixed(5)},${lon.toFixed(5)}`;
          const geoUrl = `geo:${lat.toFixed(6)},${lon.toFixed(6)}?q=${lat.toFixed(6)},${lon.toFixed(6)}`;
          return (
            <div className="w-[min(278px,70vw)] flex flex-col gap-2 whitespace-normal">
              <div className="relative w-full h-[146px] rounded-2xl overflow-hidden bg-[#dbeafe] border border-black/10 shadow-inner">
                <iframe
                  title={`${locLabels?.title || 'Lokasi'} ${lat.toFixed(4)}, ${lon.toFixed(4)}`}
                  src={embedUrl}
                  loading="lazy"
                  referrerPolicy="no-referrer"
                  sandbox="allow-scripts allow-same-origin"
                  className="w-full h-full border-0 pointer-events-none"
                />
                <div className="pointer-events-none absolute inset-0 flex items-center justify-center">
                  <div className="w-8 h-8 rounded-full bg-rose-600/20 flex items-center justify-center">
                    <MapPin className="w-5 h-5 text-rose-600 fill-rose-600 drop-shadow" />
                  </div>
                </div>
              </div>
              <div className="px-0.5">
                <div className={`flex items-center gap-1.5 text-[14px] font-extrabold ${message.mine ? 'text-white' : 'text-[var(--ink)]'}`}>
                  <span aria-hidden="true">📍</span>
                  <span>{locLabels?.title || 'Lokasi'}</span>
                </div>
                <div className={`font-mono-id text-[11.5px] mt-0.5 ${message.mine ? 'text-white/85' : 'text-[var(--mute)]'}`}>
                  {lat.toFixed(5)}, {lon.toFixed(5)}
                </div>
              </div>
              <div className="flex items-center gap-2 pt-0.5">
                <a
                  href={geoUrl}
                  className="flex-1 text-center rounded-full px-3 py-2 text-[12px] font-extrabold bg-[#22c55e] hover:bg-[#16a34a] text-white no-underline shadow-sm transition"
                >
                  {locLabels?.openApp || 'Buka di aplikasi'}
                </a>
                <a
                  href={mapUrl}
                  target="_blank"
                  rel="noopener noreferrer"
                  className="flex-1 text-center rounded-full px-3 py-2 text-[12px] font-extrabold bg-[#1f2937] hover:bg-[#111827] text-white no-underline shadow-sm transition"
                >
                  {locLabels?.openWeb || 'Buka di web'}
                </a>
              </div>
            </div>
          );
        })()}

        {message.kind === 'contact' && message.cid && (
          <div className="flex flex-col gap-2 min-w-[180px]">
            <div className="flex items-center gap-1.5 font-extrabold text-[14px]">
              <span className="font-mono-id">ID {message.cid}</span>
              <RoleInlineLabel id={message.cid} />
            </div>
            <button
              type="button"
              onClick={() => onOpenContactId(message.cid!)}
              className={`rounded-xl px-3 py-1.5 text-[12px] font-bold cursor-pointer ${
                message.mine
                  ? 'bg-white/20 hover:bg-white/30 text-white'
                  : 'bg-[#00684a] text-white hover:bg-[#00543c]'
              }`}
            >
              Buka Chat ID Ini
            </button>
          </div>
        )}

        {message.kind === 'poll' && message.poll && (
          <div className="w-[min(300px,64vw)] whitespace-normal grid gap-2">
            <div className="font-extrabold text-[14.5px] leading-snug">{message.text}</div>
            <div className="text-[11.5px] opacity-75">
              {message.poll.multi ? 'Pilih satu atau lebih' : 'Pilih satu'} · {peerLabel}
            </div>
            <div className="grid gap-1.5">
              {message.poll.opts.map((opt, idx) => {
                const meVoted = message.poll!.votesMe.includes(idx);
                const peerVoted = message.poll!.votesPeer.includes(idx);
                const count = (meVoted ? 1 : 0) + (peerVoted ? 1 : 0);
                const total = Math.max(
                  1,
                  (message.poll!.votesMe.length > 0 ? 1 : 0) + (message.poll!.votesPeer.length > 0 ? 1 : 0)
                );
                return (
                  <button
                    key={idx}
                    type="button"
                    aria-pressed={meVoted}
                    onClick={() => onVotePoll(message, idx)}
                    className={`text-left rounded-xl px-2.5 py-2 transition cursor-pointer ${
                      message.mine ? 'bg-white/12 hover:bg-white/20' : 'bg-[#00684a]/8 hover:bg-[#00684a]/14'
                    }`}
                  >
                    <div className="flex items-center justify-between gap-2 text-[13px] font-bold">
                      <span className="flex items-center gap-2 min-w-0">
                        <span
                          className={`w-4 h-4 rounded-full border-2 shrink-0 ${
                            meVoted
                              ? message.mine
                                ? 'bg-white border-white'
                                : 'bg-[#00684a] border-[#00684a]'
                              : message.mine
                                ? 'border-white/80'
                                : 'border-[#00684a]/70'
                          }`}
                        />
                        <span className="truncate">{opt}</span>
                      </span>
                      <span className="font-mono-id text-[12px] shrink-0">{count}</span>
                    </div>
                    <div
                      className={`h-1.5 rounded-full overflow-hidden mt-1.5 ${
                        message.mine ? 'bg-white/25' : 'bg-[#00684a]/18'
                      }`}
                    >
                      <div
                        className={`h-full rounded-full transition-all ${
                          message.mine ? 'bg-white' : 'bg-[#00684a]'
                        }`}
                        style={{ width: `${(count / total) * 100}%` }}
                      />
                    </div>
                  </button>
                );
              })}
            </div>
          </div>
        )}

        {/* Timestamp & status */}
        <div
          className={`flex items-center justify-end gap-1.5 mt-1 text-[10.5px] font-mono-id font-medium ${
            isSticker
              ? 'self-end bg-[#04201c]/80 text-white px-2.5 py-0.5 rounded-full mt-1.5'
              : message.mine
                ? 'text-white/85'
                : 'text-[var(--mute)]'
          }`}
        >
          {message.edited && <span className="font-sans italic">diedit</span>}
          <span>{formatTimeShort(message.at)}</span>
          {message.mine && (
            message.singleTick ? (
              <Check className="w-3.5 h-3.5 text-white/75 shrink-0" aria-label="Terkirim (centang 1)" />
            ) : message.ok ? (
              <CheckCheck className="w-3.5 h-3.5 text-white/95 shrink-0" aria-label="Terkirim" />
            ) : (
              <span>◷</span>
            )
          )}
        </div>
      </div>

      {/* Subtle hover menu trigger for sender's own messages (accessible alternative to long press) */}
      {allowMenu && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            if (wrapRef.current) onLongPressMine(message, wrapRef.current);
          }}
          aria-label="Opsi pesan"
          className={`absolute ${
            message.mine ? '-left-8' : '-right-8'
          } top-1.5 w-7 h-7 rounded-full bg-white/85 hover:bg-white text-[var(--ink-soft)] shadow-sm opacity-0 group-hover:opacity-100 focus:opacity-100 flex items-center justify-center transition-opacity cursor-pointer`}
        >
          <MoreVertical className="w-3.5 h-3.5" />
        </button>
      )}
    </div>
  );
}
