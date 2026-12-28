import { useEffect, useRef, useState } from 'react';
import { Play, Plus, RotateCcw, Star, Trash2, Volume2, X } from 'lucide-react';
import type { StickerLibraryItem } from '../types/xzchat';
import {
  MAX_STICKER_BYTES,
  generateUid,
  inferMime,
  isImageFile,
  isVideoFile,
} from '../utils/chatLogic';
import { compressImageBlob } from '../utils/demoSticker';
import { deleteStickerItem, saveMediaBlob, saveStickerItem } from '../utils/vault';
import { StickerPlayer } from './StickerPlayer';

interface StickerDrawerProps {
  open: boolean;
  userId: string;
  stickers: StickerLibraryItem[];
  onClose: () => void;
  onRefreshLibrary: () => Promise<void>;
  onSendSticker: (item: StickerLibraryItem) => Promise<void>;
  onToast: (msg: string) => void;
}

export function StickerDrawer({
  open,
  userId,
  stickers,
  onClose,
  onRefreshLibrary,
  onSendSticker,
  onToast,
}: StickerDrawerProps) {
  const [tab, setTab] = useState<'all' | 'fav' | 'create'>('all');
  const [visualFile, setVisualFile] = useState<File | null>(null);
  const [audioFile, setAudioFile] = useState<File | null>(null);
  const [stickerName, setStickerName] = useState('');
  const [previewUrl, setPreviewUrl] = useState('');
  const [previewAudioUrl, setPreviewAudioUrl] = useState('');
  const [previewPlaying, setPreviewPlaying] = useState(false);
  const [previewEnded, setPreviewEnded] = useState(false);
  const [creating, setCreating] = useState(false);

  const previewVidRef = useRef<HTMLVideoElement | null>(null);
  const previewAudRef = useRef<HTMLAudioElement | null>(null);

  useEffect(() => {
    if (!visualFile) {
      setPreviewUrl('');
      return;
    }
    const u = URL.createObjectURL(visualFile);
    setPreviewUrl(u);
    setPreviewPlaying(false);
    setPreviewEnded(false);
    return () => URL.revokeObjectURL(u);
  }, [visualFile]);

  useEffect(() => {
    if (!audioFile) {
      setPreviewAudioUrl('');
      return;
    }
    const u = URL.createObjectURL(audioFile);
    setPreviewAudioUrl(u);
    setPreviewPlaying(false);
    setPreviewEnded(false);
    return () => URL.revokeObjectURL(u);
  }, [audioFile]);

  if (!open) return null;

  const filtered = tab === 'fav' ? stickers.filter((s) => s.fav) : stickers;
  const visualIsVideo = visualFile ? isVideoFile(visualFile) : false;

  const handleToggleFav = async (item: StickerLibraryItem) => {
    await saveStickerItem(userId, { ...item, fav: !item.fav });
    await onRefreshLibrary();
  };

  const handleDeleteSticker = async (item: StickerLibraryItem) => {
    await deleteStickerItem(userId, item.id);
    await onRefreshLibrary();
    onToast('Stiker dihapus dari koleksi.');
  };

  const playPreviewOnce = async () => {
    try {
      if (visualIsVideo && previewVidRef.current) {
        previewVidRef.current.loop = false;
        previewVidRef.current.currentTime = 0;
        await previewVidRef.current.play();
        setPreviewPlaying(true);
        setPreviewEnded(false);
      } else if (previewAudRef.current) {
        previewAudRef.current.loop = false;
        previewAudRef.current.currentTime = 0;
        await previewAudRef.current.play();
        setPreviewPlaying(true);
        setPreviewEnded(false);
      }
    } catch {
      onToast('Tekan tombol putar sekali lagi untuk memutar pratinjau.');
    }
  };

  const handleCreate = async () => {
    if (!visualFile) {
      onToast('Pilih gambar atau video pendek terlebih dahulu.');
      return;
    }
    const vid = isVideoFile(visualFile);
    const img = isImageFile(visualFile);
    if (!vid && !img) {
      onToast('Format file harus berupa gambar, GIF, atau video.');
      return;
    }
    if (visualFile.size + (audioFile?.size || 0) > MAX_STICKER_BYTES) {
      onToast('Ukuran total stiker maksimal 20 MB.');
      return;
    }

    setCreating(true);
    try {
      const mime = inferMime(visualFile.type, visualFile.name, vid ? 'video' : 'image');
      const vBlob =
        vid || mime === 'image/gif' || mime === 'image/svg+xml'
          ? new Blob([visualFile], { type: mime })
          : await compressImageBlob(visualFile, 512, 'image/png');
      const hasAudio = Boolean(audioFile) && !vid;
      const aMime = hasAudio && audioFile ? inferMime(audioFile.type, audioFile.name, 'audio') : '';
      const id = generateUid('stk');

      await saveMediaBlob(userId, `stk:${id}`, vBlob);
      if (hasAudio && audioFile) {
        await saveMediaBlob(userId, `stk:${id}:a`, new Blob([audioFile], { type: aMime }));
      }

      const newItem: StickerLibraryItem = {
        id,
        name: stickerName.trim().slice(0, 32) || (vid ? 'Stiker Video' : hasAudio ? 'Stiker Audio' : 'Stiker'),
        vid,
        snd: hasAudio,
        fav: false,
        mime: vBlob.type || mime,
        amime: aMime,
        createdAt: Date.now(),
      };

      await saveStickerItem(userId, newItem);
      await onRefreshLibrary();
      await onSendSticker(newItem);

      setVisualFile(null);
      setAudioFile(null);
      setStickerName('');
      setTab('all');
      onClose();
      onToast('Stiker tersimpan! Ketuk tombol Putar / Ulang kapan saja.');
    } catch {
      onToast('Gagal memproses file stiker.');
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
        aria-label="Koleksi Stiker"
        onClick={(e) => e.stopPropagation()}
        className="xz-glass w-full sm:max-w-[460px] rounded-t-[30px] sm:rounded-[30px] p-5 flex flex-col gap-4 max-h-[86dvh]"
      >
        <div className="flex items-center justify-between gap-2">
          <h3 className="text-[19px] font-extrabold text-[var(--ink)]">Stiker &amp; Audio</h3>
          <button
            type="button"
            onClick={onClose}
            aria-label="Tutup panel stiker"
            className="w-9 h-9 rounded-full bg-white/80 hover:bg-white flex items-center justify-center cursor-pointer"
          >
            <X className="w-4 h-4" />
          </button>
        </div>

        <div className="flex gap-1 p-1 rounded-2xl bg-[#00684a]/10">
          {(
            [
              ['all', `Semua (${stickers.length})`],
              ['fav', 'Favorit'],
              ['create', 'Buat Baru'],
            ] as const
          ).map(([key, label]) => (
            <button
              key={key}
              type="button"
              onClick={() => setTab(key)}
              className={`flex-1 min-h-[38px] rounded-xl text-[13px] font-bold transition cursor-pointer ${
                tab === key ? 'bg-white text-[var(--ink)] shadow-sm' : 'text-[var(--mute)] hover:text-[var(--ink)]'
              }`}
            >
              {label}
            </button>
          ))}
        </div>

        {tab === 'create' ? (
          <div className="grid gap-3 overflow-y-auto xz-scroll pr-1">
            <label className="grid gap-1 text-[13px] font-bold text-[var(--ink-soft)]">
              Nama stiker (opsional)
              <input
                className="xz-field min-h-[44px] rounded-xl px-3.5 text-[14px]"
                value={stickerName}
                onChange={(e) => setStickerName(e.target.value)}
                maxLength={32}
                placeholder="Mis. Halo Pagi"
              />
            </label>

            <label className="grid gap-1 text-[13px] font-bold text-[var(--ink-soft)]">
              Gambar, GIF, atau video pendek
              <input
                type="file"
                accept="image/*,video/*"
                onChange={(e) => {
                  const f = e.target.files?.[0] || null;
                  setVisualFile(f);
                  if (f && isVideoFile(f)) setAudioFile(null);
                }}
                className="xz-field rounded-xl px-3 py-2.5 text-[13px] cursor-pointer"
              />
            </label>

            <label className="grid gap-1 text-[13px] font-bold text-[var(--ink-soft)]">
              Audio (opsional untuk gambar)
              <input
                type="file"
                accept="audio/*"
                disabled={visualIsVideo}
                onChange={(e) => setAudioFile(e.target.files?.[0] || null)}
                className="xz-field rounded-xl px-3 py-2.5 text-[13px] cursor-pointer disabled:opacity-50"
              />
            </label>

            {/* Live single-shot + replayable preview */}
            {previewUrl && (
              <div className="rounded-2xl bg-[#0b232e]/90 p-3 flex flex-col items-center gap-2.5 text-white">
                <div className="w-full max-h-[180px] flex items-center justify-center overflow-hidden rounded-xl">
                  {visualIsVideo ? (
                    <video
                      ref={previewVidRef}
                      src={previewUrl}
                      playsInline
                      loop={false}
                      onEnded={() => {
                        setPreviewPlaying(false);
                        setPreviewEnded(true);
                      }}
                      className="max-h-[180px] object-contain rounded-xl"
                    />
                  ) : (
                    <img src={previewUrl} alt="Pratinjau stiker" className="max-h-[180px] object-contain rounded-xl" />
                  )}
                </div>
                {previewAudioUrl && !visualIsVideo && (
                  <audio
                    ref={previewAudRef}
                    src={previewAudioUrl}
                    loop={false}
                    onEnded={() => {
                      setPreviewPlaying(false);
                      setPreviewEnded(true);
                    }}
                  />
                )}
                {(visualIsVideo || previewAudioUrl) && (
                  <button
                    type="button"
                    onClick={() => void playPreviewOnce()}
                    className="inline-flex items-center gap-1.5 rounded-full bg-white text-[var(--ink)] px-3.5 py-1.5 text-[12px] font-bold cursor-pointer"
                  >
                    {previewEnded ? <RotateCcw className="w-3.5 h-3.5" /> : <Play className="w-3.5 h-3.5 fill-current" />}
                    {previewPlaying
                      ? 'Sedang diputar sekali…'
                      : previewEnded
                        ? 'Putar ulang pratinjau'
                        : 'Uji putar sekali'}
                  </button>
                )}
              </div>
            )}

            <p className="text-[12px] text-[var(--mute)] leading-snug">
              Stiker audio &amp; video berhenti otomatis setelah satu kali putar (tidak mengulang sendiri), dan bisa diputar ulang kapan saja tanpa batas.
            </p>

            <button
              type="button"
              onClick={() => void handleCreate()}
              disabled={creating || !visualFile}
              className="xz-btn-primary min-h-[48px] rounded-2xl text-[14px] font-extrabold inline-flex items-center justify-center gap-2 cursor-pointer"
            >
              <Plus className="w-4 h-4" />
              {creating ? 'Menyimpan…' : 'Simpan & Kirim Stiker'}
            </button>
          </div>
        ) : (
          <div className="grid grid-cols-3 gap-2.5 overflow-y-auto xz-scroll max-h-[46dvh] pr-0.5">
            {filtered.map((item) => (
              <div
                key={item.id}
                className="relative group rounded-2xl bg-white/65 border border-white/85 p-1.5 flex flex-col items-center justify-between hover:bg-white transition"
              >
                <button
                  type="button"
                  onClick={() => {
                    void onSendSticker(item);
                    onClose();
                  }}
                  aria-label={`Kirim ${item.name}`}
                  className="w-full aspect-square flex items-center justify-center cursor-pointer overflow-hidden rounded-xl"
                >
                  <StickerPlayer
                    userId={userId}
                    mediaKey={`stk:${item.id}`}
                    audioKey={item.snd ? `stk:${item.id}:a` : undefined}
                    vid={item.vid}
                    snd={item.snd}
                    mime={item.mime}
                    amime={item.amime}
                    sizeClass="w-full h-full"
                    compact
                  />
                </button>
                {(item.snd || item.vid) && (
                  <span className="absolute left-1.5 bottom-1.5 w-5 h-5 rounded-full bg-[#00684a] text-white flex items-center justify-center pointer-events-none">
                    <Volume2 className="w-3 h-3" />
                  </span>
                )}
                <button
                  type="button"
                  onClick={() => void handleToggleFav(item)}
                  aria-label={item.fav ? 'Hapus dari favorit' : 'Tambah ke favorit'}
                  className={`absolute right-1.5 top-1.5 w-7 h-7 rounded-full bg-white/95 shadow-sm flex items-center justify-center cursor-pointer ${
                    item.fav ? 'text-[var(--gold)]' : 'text-slate-400'
                  }`}
                >
                  <Star className={`w-3.5 h-3.5 ${item.fav ? 'fill-current' : ''}`} />
                </button>
                <button
                  type="button"
                  onClick={() => void handleDeleteSticker(item)}
                  aria-label={`Hapus ${item.name}`}
                  className="absolute left-1.5 top-1.5 w-7 h-7 rounded-full bg-white/90 text-[var(--danger)] shadow-sm opacity-0 group-hover:opacity-100 focus:opacity-100 flex items-center justify-center cursor-pointer transition-opacity"
                >
                  <Trash2 className="w-3 h-3" />
                </button>
              </div>
            ))}
            {filtered.length === 0 && (
              <div className="col-span-3 py-8 text-center text-[13px] font-medium text-[var(--mute)]">
                Belum ada stiker di tab ini. Pilih <b>Buat Baru</b> untuk membuat stiker audio atau video.
              </div>
            )}
          </div>
        )}
      </div>
    </div>
  );
}
