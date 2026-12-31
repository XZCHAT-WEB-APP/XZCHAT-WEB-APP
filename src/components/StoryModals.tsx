import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  AlertCircle,
  ChevronLeft,
  ChevronRight,
  Image as ImageIcon,
  Loader2,
  Music,
  Pause,
  Play,
  Square,
  Trash2,
  Upload,
  Video as VideoIcon,
  Volume2,
  VolumeX,
  X,
} from 'lucide-react';
import { AvatarFrame } from './AvatarFrame';
import {
  getStoryFilterCss,
  STORY_FILTERS,
  STORY_MUSIC_TRACKS,
} from '../utils/chatLogic';
import { StoryMusicPlayer } from '../utils/storyAudio';
import type { StoryFilterId, StoryItem, StoryMusicId } from '../types/xzchat';

export interface StoryPublishResult {
  ok: boolean;
  error?: string;
}

export interface StoryAuthorGroup {
  authorId: string;
  authorName: string;
  authorFrame?: StoryItem['authorFrame'];
  items: StoryItem[];
  hasUnseen: boolean;
}

const IMAGE_STORY_DURATION_MS = 5000;

export function groupStoriesByAuthor(stories: StoryItem[], currentUserId: string): StoryAuthorGroup[] {
  const map = new Map<string, StoryAuthorGroup>();
  // Sort oldest-first inside each author group so stories play in chronological order
  const sorted = [...stories].sort((a, b) => a.createdAt - b.createdAt);
  for (const s of sorted) {
    let grp = map.get(s.authorId);
    if (!grp) {
      grp = {
        authorId: s.authorId,
        authorName: s.authorName,
        authorFrame: s.authorFrame,
        items: [],
        hasUnseen: false,
      };
      map.set(s.authorId, grp);
    }
    grp.items.push(s);
    const seen = Array.isArray(s.viewedBy) && s.viewedBy.includes(currentUserId);
    if (!seen) grp.hasUnseen = true;
    // Always keep freshest display info
    grp.authorName = s.authorName;
    grp.authorFrame = s.authorFrame;
  }
  const list = Array.from(map.values());
  // Own stories first, then unseen, then newest latest story
  return list.sort((a, b) => {
    if (a.authorId === currentUserId) return -1;
    if (b.authorId === currentUserId) return 1;
    if (a.hasUnseen !== b.hasUnseen) return a.hasUnseen ? -1 : 1;
    const lastA = a.items[a.items.length - 1]?.createdAt || 0;
    const lastB = b.items[b.items.length - 1]?.createdAt || 0;
    return lastB - lastA;
  });
}

interface StoryComposerProps {
  open: boolean;
  onClose: () => void;
  onPublish: (payload: {
    file: File;
    mediaType: 'image' | 'video';
    caption: string;
    filterId: StoryFilterId;
    musicId: StoryMusicId;
    musicTitle?: string;
    customAudioFile?: File | null;
    replaceVideoAudio: boolean;
    onProgress?: (percent: number) => void;
  }) => Promise<StoryPublishResult>;
}

export const StoryComposerModal: React.FC<StoryComposerProps> = ({ open, onClose, onPublish }) => {
  const [file, setFile] = useState<File | null>(null);
  const [previewUrl, setPreviewUrl] = useState('');
  const [mediaType, setMediaType] = useState<'image' | 'video'>('image');
  const [caption, setCaption] = useState('');
  const [filterId, setFilterId] = useState<StoryFilterId>('normal');
  const [musicId, setMusicId] = useState<StoryMusicId>('none');
  const [customAudioFile, setCustomAudioFile] = useState<File | null>(null);
  const [customAudioUrl, setCustomAudioUrl] = useState('');
  const [replaceVideoAudio, setReplaceVideoAudio] = useState(true);
  const [previewingAudio, setPreviewingAudio] = useState(false);
  const [busy, setBusy] = useState(false);
  const [uploadProgress, setUploadProgress] = useState(0);
  const [errorMsg, setErrorMsg] = useState('');

  const playerRef = useRef<StoryMusicPlayer | null>(null);
  const customAudioRef = useRef<HTMLAudioElement | null>(null);
  const fileInputRef = useRef<HTMLInputElement | null>(null);
  const audioInputRef = useRef<HTMLInputElement | null>(null);

  const stopPreviewAudio = () => {
    playerRef.current?.stop();
    if (customAudioRef.current) {
      customAudioRef.current.pause();
      customAudioRef.current.currentTime = 0;
    }
    setPreviewingAudio(false);
  };

  useEffect(() => {
    if (!open) {
      stopPreviewAudio();
      if (previewUrl) URL.revokeObjectURL(previewUrl);
      if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
      setFile(null);
      setPreviewUrl('');
      setCaption('');
      setFilterId('normal');
      setMusicId('none');
      setCustomAudioFile(null);
      setCustomAudioUrl('');
      setReplaceVideoAudio(true);
      setBusy(false);
      setUploadProgress(0);
      setErrorMsg('');
    }
  }, [open]);

  useEffect(() => {
    return () => {
      stopPreviewAudio();
    };
  }, []);

  if (!open) return null;

  const hasMusic = musicId !== 'none';
  const shouldMuteVideo = mediaType === 'video' && hasMusic && replaceVideoAudio;

  const handlePickMedia = (f: File | undefined) => {
    if (!f) return;
    setErrorMsg('');
    if (previewUrl) URL.revokeObjectURL(previewUrl);
    const isVid = f.type.startsWith('video/') || /\.(mp4|mov|webm|mkv)$/i.test(f.name);
    setFile(f);
    setMediaType(isVid ? 'video' : 'image');
    setPreviewUrl(URL.createObjectURL(f));
  };

  const handlePickAudio = (f: File | undefined) => {
    if (!f) return;
    setErrorMsg('');
    stopPreviewAudio();
    if (customAudioUrl) URL.revokeObjectURL(customAudioUrl);
    setCustomAudioFile(f);
    setCustomAudioUrl(URL.createObjectURL(f));
    setMusicId('custom');
    setReplaceVideoAudio(true);
  };

  const toggleMusicPreview = (id: StoryMusicId) => {
    if (previewingAudio && id === musicId) {
      stopPreviewAudio();
      return;
    }
    stopPreviewAudio();
    setMusicId(id);
    if (id !== 'custom') {
      setCustomAudioFile(null);
      if (customAudioUrl) {
        URL.revokeObjectURL(customAudioUrl);
        setCustomAudioUrl('');
      }
    }
    if (id === 'none') return;
    if (id === 'custom' && customAudioRef.current) {
      void customAudioRef.current.play().catch(() => {});
      setPreviewingAudio(true);
      return;
    }
    if (!playerRef.current) playerRef.current = new StoryMusicPlayer();
    playerRef.current.start(id, 0.24);
    setPreviewingAudio(true);
  };

  const submit = async () => {
    if (busy) return;
    if (!file) {
      setErrorMsg('Pilih foto atau video terlebih dahulu sebelum membagikan Story.');
      return;
    }
    setBusy(true);
    setUploadProgress(2);
    setErrorMsg('');
    stopPreviewAudio();
    try {
      const track = STORY_MUSIC_TRACKS.find((t) => t.id === musicId);
      const res = await onPublish({
        file,
        mediaType,
        caption: caption.trim(),
        filterId,
        musicId,
        musicTitle:
          musicId === 'custom'
            ? customAudioFile?.name.replace(/\.[^.]+$/, '') || 'Lagu Kustom'
            : track?.title,
        customAudioFile,
        replaceVideoAudio: mediaType === 'video' && hasMusic ? replaceVideoAudio : false,
        onProgress: (pct) => setUploadProgress(Math.max(2, Math.min(100, Math.round(pct)))),
      });
      if (res.ok) {
        onClose();
      } else {
        setErrorMsg(res.error || 'Gagal mengunggah Story. Periksa ukuran berkas atau koneksi.');
      }
    } catch (err) {
      setErrorMsg(err instanceof Error ? err.message : 'Terjadi kesalahan saat mengunggah Story.');
    } finally {
      setBusy(false);
      setUploadProgress(0);
    }
  };

  return (
    <div
      className="fixed inset-0 z-[105] bg-[#041d17]/75 backdrop-blur-md flex items-center justify-center p-3 sm:p-5"
      onClick={(e) => e.target === e.currentTarget && !busy && onClose()}
    >
      <div className="xz-glass w-full max-w-[920px] max-h-[92dvh] rounded-[28px] overflow-hidden flex flex-col md:flex-row">
        {/* Left: Live Story Preview */}
        <div className="relative bg-[#041d17] md:w-[44%] min-h-[260px] max-h-[42dvh] md:max-h-none flex items-center justify-center overflow-hidden shrink-0">
          {customAudioUrl && <audio ref={customAudioRef} src={customAudioUrl} loop />}
          {previewUrl ? (
            <>
              {mediaType === 'video' ? (
                <video
                  src={previewUrl}
                  autoPlay
                  loop
                  playsInline
                  muted={shouldMuteVideo}
                  className="w-full h-full object-contain md:object-cover"
                  style={{ filter: getStoryFilterCss(filterId) }}
                />
              ) : (
                <img
                  src={previewUrl}
                  alt="Preview story"
                  className="w-full h-full object-contain md:object-cover"
                  style={{ filter: getStoryFilterCss(filterId) }}
                />
              )}
              {caption.trim() && (
                <div className="pointer-events-none absolute inset-x-4 bottom-12 bg-black/55 backdrop-blur-md text-white text-center text-[14px] font-bold px-4 py-2.5 rounded-2xl border border-white/20 break-words [overflow-wrap:anywhere]">
                  {caption}
                </div>
              )}
              {hasMusic && (
                <div className="absolute top-3 left-3 flex items-center gap-2 bg-black/55 backdrop-blur-md text-white text-[11px] font-bold px-3 py-1.5 rounded-full border border-white/20">
                  <div className="flex items-end gap-[2px] h-3">
                    <span className="w-[2.5px] h-full bg-emerald-400 rounded-full xz-eq-1" />
                    <span className="w-[2.5px] h-full bg-cyan-300 rounded-full xz-eq-2" />
                    <span className="w-[2.5px] h-full bg-emerald-300 rounded-full xz-eq-3" />
                  </div>
                  <span className="truncate max-w-[160px]">
                    {musicId === 'custom'
                      ? customAudioFile?.name.replace(/\.[^.]+$/, '') || 'Lagu Kustom'
                      : STORY_MUSIC_TRACKS.find((t) => t.id === musicId)?.title}
                  </span>
                </div>
              )}
              <button
                type="button"
                onClick={() => fileInputRef.current?.click()}
                className="absolute top-3 right-3 px-3 py-1.5 rounded-full bg-black/55 hover:bg-black/75 text-white text-[11px] font-bold border border-white/20 cursor-pointer"
              >
                Ganti Media
              </button>
            </>
          ) : (
            <button
              type="button"
              onClick={() => fileInputRef.current?.click()}
              className="flex flex-col items-center gap-3 text-emerald-100/90 hover:text-white p-8 cursor-pointer"
            >
              <div className="w-16 h-16 rounded-2xl bg-emerald-500/20 border border-emerald-300/40 flex items-center justify-center">
                <Upload className="w-7 h-7" />
              </div>
              <div className="text-center">
                <div className="text-[15px] font-extrabold">Pilih Foto atau Video</div>
                <div className="text-[12px] text-emerald-200/75 mt-1">Maks. 300 MB · Caption, 12 filter & musik</div>
              </div>
            </button>
          )}
          <input
            ref={fileInputRef}
            type="file"
            accept="image/*,video/*"
            className="hidden"
            onChange={(e) => {
              handlePickMedia(e.target.files?.[0]);
              e.target.value = '';
            }}
          />
        </div>

        {/* Right: Controls */}
        <div className="flex-1 min-h-0 flex flex-col p-4 sm:p-5 overflow-y-auto xz-scroll gap-3.5">
          <div className="flex items-center justify-between">
            <div>
              <h3 className="text-[18px] font-extrabold text-[var(--ink)]">Buat Story Baru</h3>
              <p className="text-[12px] text-[var(--mute)]">Tayang 24 jam · Foto & Video dengan filter & lagu</p>
            </div>
            <button
              type="button"
              disabled={busy}
              onClick={onClose}
              aria-label="Tutup"
              className="w-9 h-9 rounded-full bg-white/80 hover:bg-white border border-black/10 flex items-center justify-center cursor-pointer disabled:opacity-50"
            >
              <X className="w-4 h-4" />
            </button>
          </div>

          <div className="flex gap-2">
            <button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.accept = 'image/*';
                  fileInputRef.current.click();
                }
              }}
              className="flex-1 min-h-[38px] rounded-xl bg-white/85 hover:bg-white border border-black/10 text-[12.5px] font-bold text-[var(--ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <ImageIcon className="w-4 h-4 text-emerald-700" /> Foto
            </button>
            <button
              type="button"
              onClick={() => {
                if (fileInputRef.current) {
                  fileInputRef.current.accept = 'video/*';
                  fileInputRef.current.click();
                }
              }}
              className="flex-1 min-h-[38px] rounded-xl bg-white/85 hover:bg-white border border-black/10 text-[12.5px] font-bold text-[var(--ink)] inline-flex items-center justify-center gap-1.5 cursor-pointer"
            >
              <VideoIcon className="w-4 h-4 text-sky-700" /> Video
            </button>
          </div>

          {/* Caption */}
          <div>
            <label className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--mute)] block mb-1.5">
              Kata-kata / Caption
            </label>
            <textarea
              rows={2}
              maxLength={220}
              value={caption}
              onChange={(e) => setCaption(e.target.value)}
              placeholder="Tulis kata-kata keren untuk Story kamu…"
              className="xz-field w-full rounded-xl px-3 py-2 text-[13.5px] resize-none"
            />
          </div>

          {/* 12 Live Filters */}
          <div>
            <label className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--mute)] block mb-1.5">
              Filter Visual ({STORY_FILTERS.length} Pilihan)
            </label>
            <div className="flex gap-2 overflow-x-auto pb-1 xz-scroll">
              {STORY_FILTERS.map((f) => {
                const active = filterId === f.id;
                return (
                  <button
                    key={f.id}
                    type="button"
                    onClick={() => setFilterId(f.id as StoryFilterId)}
                    className={`shrink-0 flex flex-col items-center gap-1 p-1.5 rounded-xl border transition cursor-pointer ${
                      active
                        ? 'bg-emerald-50 border-[#00684a] ring-1 ring-[#00684a]'
                        : 'bg-white/70 border-black/10 hover:bg-white'
                    }`}
                  >
                    <div
                      className="w-12 h-12 rounded-lg overflow-hidden bg-gradient-to-br from-emerald-500 via-sky-500 to-rose-400"
                      style={{ filter: f.css }}
                    >
                      {previewUrl && mediaType === 'image' && (
                        <img src={previewUrl} alt="" className="w-full h-full object-cover" />
                      )}
                    </div>
                    <span className="text-[10.5px] font-bold text-[var(--ink)]">{f.label}</span>
                  </button>
                );
              })}
            </div>
          </div>

          {/* Music Picker */}
          <div>
            <div className="flex items-center justify-between mb-1.5">
              <label className="text-[11.5px] font-bold uppercase tracking-wider text-[var(--mute)] inline-flex items-center gap-1.5">
                <Music className="w-3.5 h-3.5 text-emerald-700" /> Pilih Lagu / Musik
              </label>
              <button
                type="button"
                onClick={() => audioInputRef.current?.click()}
                className="text-[11.5px] font-bold text-[#00684a] hover:underline cursor-pointer"
              >
                + Upload MP3/Audio
              </button>
              <input
                ref={audioInputRef}
                type="file"
                accept="audio/*"
                className="hidden"
                onChange={(e) => {
                  handlePickAudio(e.target.files?.[0]);
                  e.target.value = '';
                }}
              />
            </div>

            <div className="grid grid-cols-2 sm:grid-cols-3 gap-1.5 max-h-[144px] overflow-y-auto xz-scroll pr-0.5">
              {STORY_MUSIC_TRACKS.map((t) => {
                const active = musicId === t.id;
                return (
                  <button
                    key={t.id}
                    type="button"
                    onClick={() => toggleMusicPreview(t.id as StoryMusicId)}
                    className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                      active
                        ? 'bg-[#00684a] text-white border-[#00684a]'
                        : 'bg-white/75 hover:bg-white text-[var(--ink)] border-black/10'
                    }`}
                  >
                    {active && previewingAudio && t.id !== 'none' ? (
                      <Square className="w-3.5 h-3.5 shrink-0 fill-current" />
                    ) : (
                      <Play className="w-3.5 h-3.5 shrink-0" />
                    )}
                    <div className="min-w-0">
                      <div className="text-[11.5px] font-bold truncate">{t.title}</div>
                      <div className={`text-[9.5px] truncate ${active ? 'text-emerald-100' : 'text-[var(--mute)]'}`}>
                        {t.mood}
                      </div>
                    </div>
                  </button>
                );
              })}
              {customAudioFile && (
                <button
                  type="button"
                  onClick={() => toggleMusicPreview('custom')}
                  className={`flex items-center gap-2 px-2.5 py-2 rounded-xl border text-left transition cursor-pointer ${
                    musicId === 'custom'
                      ? 'bg-[#0a6fe0] text-white border-[#0a6fe0]'
                      : 'bg-white/75 hover:bg-white text-[var(--ink)] border-black/10'
                  }`}
                >
                  {musicId === 'custom' && previewingAudio ? (
                    <Square className="w-3.5 h-3.5 shrink-0 fill-current" />
                  ) : (
                    <Play className="w-3.5 h-3.5 shrink-0" />
                  )}
                  <div className="min-w-0">
                    <div className="text-[11.5px] font-bold truncate">{customAudioFile.name}</div>
                    <div className="text-[9.5px] opacity-80">Audio Kustom</div>
                  </div>
                </button>
              )}
            </div>

            {mediaType === 'video' && hasMusic && (
              <label className="mt-2 flex items-center gap-2 text-[12px] font-semibold text-emerald-900 bg-emerald-50 border border-emerald-200 px-3 py-2 rounded-xl cursor-pointer">
                <input
                  type="checkbox"
                  checked={replaceVideoAudio}
                  onChange={(e) => setReplaceVideoAudio(e.target.checked)}
                />
                <span>Hapus audio asli video & ganti dengan lagu yang dipilih</span>
              </label>
            )}
          </div>

          {errorMsg && (
            <div
              role="alert"
              className="flex items-start gap-2 rounded-xl bg-rose-50 border border-rose-300 text-rose-800 px-3 py-2.5 text-[12.5px] font-bold"
            >
              <AlertCircle className="w-4 h-4 shrink-0 mt-0.5 text-rose-600" />
              <span>{errorMsg}</span>
            </div>
          )}

          <button
            type="button"
            disabled={!file || busy}
            onClick={() => void submit()}
            className="xz-btn-primary relative overflow-hidden w-full min-h-[46px] rounded-2xl text-[14px] font-extrabold mt-auto cursor-pointer inline-flex items-center justify-center gap-2 disabled:opacity-70"
          >
            {busy && (
              <span
                aria-hidden="true"
                className="absolute inset-y-0 left-0 bg-white/25 transition-[width] duration-150 ease-out"
                style={{ width: `${uploadProgress}%` }}
              />
            )}
            <span className="relative z-10 inline-flex items-center justify-center gap-2">
              {busy ? (
                <>
                  <Loader2 className="w-4 h-4 animate-spin" />
                  <span>Mengunggah Story… {uploadProgress}%</span>
                </>
              ) : (
                <span>Bagikan Story (24 Jam)</span>
              )}
            </span>
          </button>
        </div>
      </div>
    </div>
  );
};

interface StoryViewerProps {
  stories: StoryItem[];
  initialGroupAuthorId: string;
  currentUserId: string;
  isOwner: boolean;
  mediaUrlMap: Record<string, string>;
  onClose: () => void;
  onDelete: (storyId: string) => Promise<void>;
  onMarkViewed: (storyId: string) => void;
}

export const StoryViewerModal: React.FC<StoryViewerProps> = ({
  stories,
  initialGroupAuthorId,
  currentUserId,
  isOwner,
  mediaUrlMap,
  onClose,
  onDelete,
  onMarkViewed,
}) => {
  const groups = useMemo(() => groupStoriesByAuthor(stories, currentUserId), [stories, currentUserId]);
  const initialGroupIdx = Math.max(
    0,
    groups.findIndex((g) => g.authorId === initialGroupAuthorId)
  );

  const [groupIdx, setGroupIdx] = useState(initialGroupIdx);
  const [itemIdx, setItemIdx] = useState(0);
  const [progress, setProgress] = useState(0);
  const [paused, setPaused] = useState(false);
  const [muted, setMuted] = useState(false);

  const playerRef = useRef<StoryMusicPlayer | null>(null);
  const customAudioRef = useRef<HTMLAudioElement | null>(null);
  const videoRef = useRef<HTMLVideoElement | null>(null);

  const currentGroup = groups[groupIdx];
  const groupItems = currentGroup?.items || [];
  const story = groupItems[itemIdx];
  const mediaSrc = story ? mediaUrlMap[story.mediaId] || '' : '';
  const musicSrc = story?.musicMediaId ? mediaUrlMap[story.musicMediaId] || '' : '';

  const goNext = () => {
    setProgress(0);
    if (itemIdx < groupItems.length - 1) {
      setItemIdx((p) => p + 1);
    } else if (groupIdx < groups.length - 1) {
      setGroupIdx((g) => g + 1);
      setItemIdx(0);
    } else {
      onClose();
    }
  };

  const goPrev = () => {
    setProgress(0);
    if (itemIdx > 0) {
      setItemIdx((p) => p - 1);
    } else if (groupIdx > 0) {
      const prevGrp = groups[groupIdx - 1];
      setGroupIdx((g) => g - 1);
      setItemIdx(Math.max(0, prevGrp.items.length - 1));
    }
  };

  const canGoPrev = groupIdx > 0 || itemIdx > 0;
  const canGoNext = groupIdx < groups.length - 1 || itemIdx < groupItems.length - 1;

  // Keep bounds valid when a story gets deleted
  useEffect(() => {
    if (groups.length === 0) {
      onClose();
      return;
    }
    if (groupIdx >= groups.length) {
      setGroupIdx(groups.length - 1);
      setItemIdx(0);
    } else if (itemIdx >= groups[groupIdx].items.length) {
      setItemIdx(Math.max(0, groups[groupIdx].items.length - 1));
    }
  }, [groups.length, groupIdx, itemIdx]);

  // Mark viewed & play music
  useEffect(() => {
    if (!story) return;
    setProgress(0);
    onMarkViewed(story.id);
    if (!playerRef.current) playerRef.current = new StoryMusicPlayer();
    playerRef.current.stop();
    if (!muted && !paused && story.musicId && story.musicId !== 'none' && story.musicId !== 'custom') {
      playerRef.current.start(story.musicId, 0.22);
    }
    if (!muted && !paused && story.musicId === 'custom' && customAudioRef.current) {
      void customAudioRef.current.play().catch(() => {});
    } else if (customAudioRef.current) {
      customAudioRef.current.pause();
    }
    return () => {
      playerRef.current?.stop();
    };
  }, [story?.id, muted, paused, musicSrc]);

  // Play / pause video element
  useEffect(() => {
    const v = videoRef.current;
    if (!v) return;
    if (paused) v.pause();
    else void v.play().catch(() => {});
  }, [paused, story?.id, mediaSrc]);

  // WhatsApp-style animated duration progress bar for images (5s smooth RAF)
  useEffect(() => {
    if (!story || story.mediaType !== 'image' || !mediaSrc || paused) return;
    let rafId = 0;
    const startAt = performance.now() - (progress / 100) * IMAGE_STORY_DURATION_MS;
    const tick = (now: number) => {
      const pct = Math.min(100, ((now - startAt) / IMAGE_STORY_DURATION_MS) * 100);
      setProgress(pct);
      if (pct >= 100) {
        goNext();
        return;
      }
      rafId = requestAnimationFrame(tick);
    };
    rafId = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(rafId);
  }, [story?.id, mediaSrc, paused, groupIdx, itemIdx]);

  if (!story || !currentGroup) return null;

  const hasMusic = story.musicId !== 'none';
  const muteVideo = muted || (hasMusic && Boolean(story.replaceVideoAudio));
  const canDelete = story.authorId === currentUserId || isOwner;

  return (
    <div
      className="fixed inset-0 z-[115] bg-black/93 backdrop-blur-xl flex items-center justify-center p-2 sm:p-4"
      onClick={(e) => e.target === e.currentTarget && onClose()}
    >
      {musicSrc && <audio ref={customAudioRef} src={musicSrc} loop muted={muted} />}

      {/* Desktop / Mobile Outer Left Arrow */}
      <button
        type="button"
        disabled={!canGoPrev}
        onClick={goPrev}
        aria-label="Story sebelumnya"
        className="hidden sm:flex mr-3 w-12 h-12 rounded-full bg-white/15 hover:bg-white/28 border border-white/25 text-white items-center justify-center disabled:opacity-25 disabled:cursor-not-allowed transition cursor-pointer shrink-0 shadow-xl"
      >
        <ChevronLeft className="w-6 h-6" />
      </button>

      <div className="relative w-full max-w-[440px] h-[88dvh] max-h-[820px] rounded-[28px] overflow-hidden bg-[#041d17] border border-white/15 shadow-2xl flex flex-col">
        {/* WhatsApp-Style Segmented Live Duration Bars */}
        <div className="absolute top-3 inset-x-3 z-30 flex gap-1.5">
          {groupItems.map((s, i) => {
            const widthPct = i < itemIdx ? 100 : i === itemIdx ? progress : 0;
            return (
              <button
                key={s.id}
                type="button"
                aria-label={`Lihat story ke-${i + 1}`}
                onClick={() => {
                  setProgress(0);
                  setItemIdx(i);
                }}
                className="h-1.5 flex-1 rounded-full bg-white/30 overflow-hidden cursor-pointer"
              >
                <div
                  className="h-full bg-white rounded-full"
                  style={{
                    width: `${widthPct}%`,
                    transition: i === itemIdx ? 'none' : 'width 180ms ease',
                  }}
                />
              </button>
            );
          })}
        </div>

        {/* Header */}
        <div className="absolute top-7 inset-x-3 z-30 flex items-center justify-between gap-2">
          <div className="flex items-center gap-2.5 min-w-0">
            <AvatarFrame frameId={currentGroup.authorFrame} size={36}>
              <div className="w-9 h-9 rounded-full bg-gradient-to-br from-[#0a8a62] to-[#0284c7] flex items-center justify-center text-white font-extrabold text-sm">
                {(currentGroup.authorName[0] || '?').toUpperCase()}
              </div>
            </AvatarFrame>
            <div className="min-w-0 text-white drop-shadow">
              <div className="flex items-center gap-1.5">
                <span className="text-[13.5px] font-extrabold truncate">{currentGroup.authorName}</span>
                {groupItems.length > 1 && (
                  <span className="text-[10.5px] font-bold px-1.5 py-0.5 rounded-full bg-black/45 border border-white/20">
                    {itemIdx + 1}/{groupItems.length}
                  </span>
                )}
              </div>
              <div className="text-[11px] text-white/80">
                {new Date(story.createdAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' })}
              </div>
            </div>
          </div>

          <div className="flex items-center gap-1.5">
            <button
              type="button"
              onClick={() => setPaused((p) => !p)}
              className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer"
              aria-label={paused ? 'Lanjutkan' : 'Jeda'}
            >
              {paused ? <Play className="w-3.5 h-3.5 fill-current" /> : <Pause className="w-3.5 h-3.5" />}
            </button>
            <button
              type="button"
              onClick={() => setMuted((m) => !m)}
              className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer"
              aria-label={muted ? 'Nyalakan suara' : 'Bisukan'}
            >
              {muted ? <VolumeX className="w-4 h-4" /> : <Volume2 className="w-4 h-4" />}
            </button>
            {canDelete && (
              <button
                type="button"
                onClick={() => void onDelete(story.id)}
                className="w-8 h-8 rounded-full bg-rose-600/80 hover:bg-rose-500 text-white flex items-center justify-center cursor-pointer"
                aria-label="Hapus story"
              >
                <Trash2 className="w-4 h-4" />
              </button>
            )}
            <button
              type="button"
              onClick={onClose}
              className="w-8 h-8 rounded-full bg-black/45 hover:bg-black/70 text-white flex items-center justify-center cursor-pointer"
              aria-label="Tutup"
            >
              <X className="w-4 h-4" />
            </button>
          </div>
        </div>

        {/* Media Stage */}
        <div className="relative flex-1 flex items-center justify-center overflow-hidden bg-black">
          {!mediaSrc ? (
            <div className="inline-flex items-center gap-2 text-white/80 text-sm font-semibold">
              <Loader2 className="w-4 h-4 animate-spin" />
              <span>Memuat story…</span>
            </div>
          ) : story.mediaType === 'video' ? (
            <video
              ref={videoRef}
              key={story.id}
              src={mediaSrc}
              autoPlay
              playsInline
              muted={muteVideo}
              onTimeUpdate={(e) => {
                const v = e.currentTarget;
                if (v.duration && Number.isFinite(v.duration) && v.duration > 0) {
                  setProgress(Math.min(100, (v.currentTime / v.duration) * 100));
                }
              }}
              onEnded={goNext}
              className="w-full h-full object-contain"
              style={{ filter: getStoryFilterCss(story.filterId) }}
            />
          ) : (
            <img
              key={story.id}
              src={mediaSrc}
              alt={story.caption || 'Story'}
              className="w-full h-full object-contain"
              style={{ filter: getStoryFilterCss(story.filterId) }}
            />
          )}

          {/* Mobile/In-Card Visible `<` `>` Arrows */}
          <button
            type="button"
            disabled={!canGoPrev}
            onClick={goPrev}
            aria-label="Story sebelumnya"
            className="sm:hidden absolute left-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 border border-white/20 text-white flex items-center justify-center disabled:opacity-20 cursor-pointer"
          >
            <ChevronLeft className="w-5 h-5" />
          </button>
          <button
            type="button"
            disabled={!canGoNext}
            onClick={goNext}
            aria-label="Story berikutnya"
            className="sm:hidden absolute right-2 top-1/2 -translate-y-1/2 w-10 h-10 rounded-full bg-black/50 hover:bg-black/75 border border-white/20 text-white flex items-center justify-center disabled:opacity-20 cursor-pointer"
          >
            <ChevronRight className="w-5 h-5" />
          </button>
        </div>

        {/* Footer: Music pill + Caption */}
        <div className="absolute bottom-4 inset-x-4 z-30 flex flex-col items-center gap-2 pointer-events-none">
          {hasMusic && (
            <div className="inline-flex items-center gap-2 bg-black/60 backdrop-blur-md border border-white/20 text-white text-[11.5px] font-bold px-3.5 py-1.5 rounded-full">
              <div className="flex items-end gap-[2px] h-3">
                <span className={`w-[2.5px] h-full bg-emerald-400 rounded-full ${muted || paused ? '' : 'xz-eq-1'}`} />
                <span className={`w-[2.5px] h-full bg-cyan-300 rounded-full ${muted || paused ? '' : 'xz-eq-2'}`} />
                <span className={`w-[2.5px] h-full bg-emerald-300 rounded-full ${muted || paused ? '' : 'xz-eq-3'}`} />
              </div>
              <span>{story.musicTitle || 'Lagu Story'}</span>
            </div>
          )}
          {story.caption && (
            <div className="w-full bg-black/60 backdrop-blur-md border border-white/20 text-white text-center text-[14px] font-semibold px-4 py-2.5 rounded-2xl break-words [overflow-wrap:anywhere]">
              {story.caption}
            </div>
          )}
        </div>
      </div>

      {/* Desktop Outer Right Arrow */}
      <button
        type="button"
        disabled={!canGoNext}
        onClick={goNext}
        aria-label="Story berikutnya"
        className="hidden sm:flex ml-3 w-12 h-12 rounded-full bg-white/15 hover:bg-white/28 border border-white/25 text-white items-center justify-center disabled:opacity-25 disabled:cursor-not-allowed transition cursor-pointer shrink-0 shadow-xl"
      >
        <ChevronRight className="w-6 h-6" />
      </button>
    </div>
  );
};
