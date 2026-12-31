import { useEffect, useRef, useState } from 'react';
import { Play, RotateCcw, Square, Star } from 'lucide-react';
import type { StickerPlayState } from '../types/xzchat';
import { inferMime, transitionStickerPlayback } from '../utils/chatLogic';
import { fetchMediaBlob } from '../utils/api';
import { loadMediaBlob, saveMediaBlob } from '../utils/vault';

interface StickerPlayerProps {
  userId: string;
  mediaKey: string;
  mediaId?: string;
  audioKey?: string;
  vid: boolean;
  snd: boolean;
  mime?: string;
  amime?: string;
  sizeClass?: string;
  compact?: boolean;
  onSaveFav?: () => void;
  onOpenImage?: (url: string) => void;
}

/**
 * Single-shot, infinitely replayable sticker player.
 * CRITICAL BEHAVIOR:
 * - Does NOT loop automatically (loop={false} on both video and audio).
 * - Stops cleanly after playing once.
 * - Always rewinds to currentTime = 0 on Replay/Play so audio & video stickers
 *   can be played over and over again — never single-use!
 */
export function StickerPlayer({
  userId,
  mediaKey,
  mediaId,
  audioKey,
  vid,
  snd,
  mime,
  amime,
  sizeClass = 'w-[220px] max-w-[70vw] max-h-[240px]',
  compact = false,
  onSaveFav,
  onOpenImage,
}: StickerPlayerProps) {
  const [imgUrl, setImgUrl] = useState('');
  const [audioUrl, setAudioUrl] = useState('');
  const [missing, setMissing] = useState(false);
  const [playState, setPlayState] = useState<StickerPlayState>('idle');

  const videoRef = useRef<HTMLVideoElement | null>(null);
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const playStateRef = useRef<StickerPlayState>('idle');
  playStateRef.current = playState;

  useEffect(() => {
    let active = true;
    let createdMediaUrl = '';
    let createdAudioUrl = '';

    setMissing(false);
    setPlayState('idle');

    (async () => {
      let blob = mediaKey ? await loadMediaBlob(userId, mediaKey) : null;
      if (!active) return;
      if (!blob && mediaId) {
        try {
          const downloaded = await fetchMediaBlob(mediaId);
          if (!active) return;
          if (downloaded) {
            blob = downloaded;
            void saveMediaBlob(userId, mediaKey || `msg:dl:${mediaId}`, downloaded);
          }
        } catch {
          // ignore network error
        }
      }
      if (!blob) {
        setMissing(true);
        return;
      }
      const normMime = inferMime(blob.type || mime, 'stiker', vid ? 'video' : 'image');
      const normalized = blob.type === normMime ? blob : new Blob([blob], { type: normMime });
      createdMediaUrl = URL.createObjectURL(normalized);
      setImgUrl(createdMediaUrl);

      if (snd && audioKey) {
        const ablob = await loadMediaBlob(userId, audioKey);
        if (!active) return;
        if (ablob) {
          const aMime = inferMime(ablob.type || amime, 'audio.wav', 'audio');
          const normA = ablob.type === aMime ? ablob : new Blob([ablob], { type: aMime });
          createdAudioUrl = URL.createObjectURL(normA);
          setAudioUrl(createdAudioUrl);
        }
      }
    })();

    return () => {
      active = false;
      if (createdMediaUrl) URL.revokeObjectURL(createdMediaUrl);
      if (createdAudioUrl) URL.revokeObjectURL(createdAudioUrl);
    };
  }, [userId, mediaKey, mediaId, audioKey, vid, snd, mime, amime]);

  const stopPlayback = () => {
    const next = transitionStickerPlayback(playStateRef.current, 'STOP');
    setPlayState(next.state);
    if (videoRef.current) {
      videoRef.current.pause();
      videoRef.current.currentTime = 0;
    }
    if (audioRef.current) {
      audioRef.current.pause();
      audioRef.current.currentTime = 0;
    }
  };

  const handleEnded = () => {
    const next = transitionStickerPlayback(playStateRef.current, 'ENDED');
    setPlayState(next.state);
    if (videoRef.current) {
      videoRef.current.pause();
    }
    if (audioRef.current) {
      audioRef.current.pause();
    }
  };

  const playOnceFromStart = async () => {
    const event = playStateRef.current === 'ended' ? 'REPLAY' : 'PLAY';
    const next = transitionStickerPlayback(playStateRef.current, event);

    try {
      if (vid && videoRef.current) {
        videoRef.current.loop = false;
        videoRef.current.muted = false;
        if (next.rewind) videoRef.current.currentTime = 0;
        await videoRef.current.play();
        setPlayState('playing');
        return;
      }

      if (snd && audioRef.current) {
        audioRef.current.loop = false;
        if (next.rewind) audioRef.current.currentTime = 0;
        await audioRef.current.play();
        setPlayState('playing');
      }
    } catch {
      // Fallback: try muted video play if browser blocks unmuted video autoplay
      if (vid && videoRef.current) {
        try {
          videoRef.current.muted = true;
          videoRef.current.currentTime = 0;
          await videoRef.current.play();
          setPlayState('playing');
        } catch {
          setPlayState('idle');
        }
      } else {
        setPlayState('idle');
      }
    }
  };

  const handleControlClick = (e: React.MouseEvent) => {
    e.stopPropagation();
    if (!vid && !snd) return;
    if (playState === 'playing') {
      stopPlayback();
    } else {
      void playOnceFromStart();
    }
  };

  const hasMediaPlayback = vid || snd;

  if (missing) {
    return (
      <div className="rounded-2xl bg-[#0b232e]/85 text-white/90 text-[12px] font-semibold px-4 py-3 text-center">
        Stiker tidak ditemukan di memori perangkat.
      </div>
    );
  }

  return (
    <div
      className={`relative rounded-2xl overflow-hidden flex items-center justify-center ${
        vid ? 'bg-[#0a1924]' : 'bg-transparent'
      } ${sizeClass}`}
    >
      {imgUrl &&
        (vid ? (
          <video
            ref={videoRef}
            src={imgUrl}
            playsInline
            loop={false}
            preload="metadata"
            onEnded={handleEnded}
            onClick={(e) => {
              if (compact) return;
              handleControlClick(e);
            }}
            className="w-full h-full max-h-[240px] object-contain cursor-pointer rounded-2xl"
          />
        ) : (
          <img
            src={imgUrl}
            alt="Stiker"
            onClick={(e) => {
              if (compact) return;
              if (snd) {
                handleControlClick(e);
              } else if (onOpenImage && imgUrl) {
                onOpenImage(imgUrl);
              }
            }}
            className={`w-full h-full max-h-[240px] object-contain rounded-2xl ${
              snd || onOpenImage ? 'cursor-pointer' : ''
            }`}
          />
        ))}

      {/* Hidden native audio element — strictly loop={false}, plays once per trigger */}
      {snd && audioUrl && (
        <audio
          ref={audioRef}
          src={audioUrl}
          preload="auto"
          loop={false}
          onEnded={handleEnded}
        />
      )}

      {/* Playback trigger (Play / Stop / Replay) */}
      {hasMediaPlayback && !compact && (
        <button
          type="button"
          onClick={handleControlClick}
          aria-label={
            playState === 'playing'
              ? 'Hentikan stiker'
              : playState === 'ended'
                ? 'Putar ulang stiker'
                : 'Putar stiker sekali'
          }
          className="absolute right-2 bottom-2 h-9 px-3 rounded-full bg-white/95 text-[var(--ink)] shadow-[0_4px_14px_rgba(0,0,0,0.28)] border border-white inline-flex items-center gap-1.5 text-[12px] font-bold cursor-pointer hover:bg-white transition"
        >
          {playState === 'playing' ? (
            <>
              <Square className="w-3.5 h-3.5 fill-current" />
              <span>Stop</span>
            </>
          ) : playState === 'ended' ? (
            <>
              <RotateCcw className="w-3.5 h-3.5" />
              <span>Ulang</span>
            </>
          ) : (
            <>
              <Play className="w-3.5 h-3.5 fill-current" />
              <span>Putar</span>
            </>
          )}
        </button>
      )}

      {onSaveFav && !compact && (
        <button
          type="button"
          onClick={(e) => {
            e.stopPropagation();
            onSaveFav();
          }}
          aria-label="Simpan stiker ke favorit"
          className="absolute left-2 bottom-2 w-9 h-9 rounded-full bg-white/95 text-[var(--gold)] shadow-[0_4px_14px_rgba(0,0,0,0.24)] flex items-center justify-center cursor-pointer hover:bg-white"
        >
          <Star className="w-4 h-4" />
        </button>
      )}
    </div>
  );
}
