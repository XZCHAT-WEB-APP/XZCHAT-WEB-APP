import { Download, X } from 'lucide-react';

interface MediaViewerProps {
  media: { kind: 'image' | 'video'; src: string; name: string } | null;
  onClose: () => void;
}

export function MediaViewer({ media, onClose }: MediaViewerProps) {
  if (!media) return null;

  return (
    <div
      className="fixed inset-0 z-50 bg-black/92 backdrop-blur-md flex flex-col"
      onClick={onClose}
      role="dialog"
      aria-modal="true"
      aria-label="Penampil media"
    >
      <div
        className="flex items-center justify-between gap-3 px-4 py-3 bg-gradient-to-b from-black/60 to-transparent"
        onClick={(e) => e.stopPropagation()}
      >
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-full bg-white text-[var(--ink)] px-4 py-2 text-[13px] font-bold shadow cursor-pointer"
        >
          <X className="w-4 h-4" />
          Tutup
        </button>
        <span className="text-white/90 text-[13px] font-semibold truncate max-w-[46vw]">
          {media.name}
        </span>
        <a
          href={media.src}
          download={media.name}
          className="inline-flex items-center gap-1.5 rounded-full bg-white text-[var(--ink)] px-4 py-2 text-[13px] font-bold shadow no-underline"
        >
          <Download className="w-4 h-4" />
          Unduh
        </a>
      </div>

      <div className="flex-1 min-h-0 flex items-center justify-center p-4">
        {media.kind === 'video' ? (
          <video
            src={media.src}
            controls
            autoPlay
            loop={false}
            playsInline
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-full rounded-xl bg-black"
          />
        ) : (
          <img
            src={media.src}
            alt={media.name}
            onClick={(e) => e.stopPropagation()}
            className="max-w-full max-h-full object-contain rounded-xl"
          />
        )}
      </div>
    </div>
  );
}
