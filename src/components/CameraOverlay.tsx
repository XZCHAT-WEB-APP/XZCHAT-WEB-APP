import { useCallback, useEffect, useRef, useState } from 'react';
import { RefreshCw, X } from 'lucide-react';

interface CameraOverlayProps {
  open: boolean;
  onClose: () => void;
  onCapture: (blob: Blob) => void;
}

const REAR_RE = /(back|rear|environment|belakang|world|wide|macro|tele|main|camera2\s*0|facing\s*back)/i;
const FRONT_RE = /(front|user|selfie|depan|facetime|camera2\s*1|facing\s*front)/i;

export function CameraOverlay({ open, onClose, onCapture }: CameraOverlayProps) {
  const videoRef = useRef<HTMLVideoElement | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const deviceIdRef = useRef<string | null>(null);

  const [facing, setFacing] = useState<'environment' | 'user'>('environment');
  const [mirrored, setMirrored] = useState(false);
  const [status, setStatus] = useState<string>('');
  const [ready, setReady] = useState(false);
  const [label, setLabel] = useState('Kamera Belakang');

  const stopStream = useCallback(() => {
    streamRef.current?.getTracks().forEach((t) => {
      try {
        t.stop();
      } catch {
        // ignore
      }
    });
    streamRef.current = null;
    if (videoRef.current) videoRef.current.srcObject = null;
  }, []);

  const startCamera = useCallback(
    async (targetFace: 'environment' | 'user', isFlip = false) => {
      stopStream();
      setReady(false);
      setStatus(targetFace === 'environment' ? 'Membuka kamera belakang…' : 'Membuka kamera depan…');

      if (!navigator.mediaDevices?.getUserMedia) {
        setStatus('Kamera memerlukan HTTPS dan browser modern.');
        return;
      }

      try {
        const devs = (await navigator.mediaDevices.enumerateDevices().catch(() => [])).filter(
          (d) => d.kind === 'videoinput'
        );
        const re = targetFace === 'environment' ? REAR_RE : FRONT_RE;
        const matching = devs.filter((d) => re.test(d.label || ''));
        const chosen = isFlip
          ? matching.find((d) => d.deviceId !== deviceIdRef.current) ||
            devs.find((d) => d.deviceId !== deviceIdRef.current) ||
            devs[0]
          : matching[0];

        const tries: MediaTrackConstraints[] = [];
        if (chosen?.deviceId) {
          tries.push({ deviceId: { exact: chosen.deviceId }, width: { ideal: 1280 }, height: { ideal: 720 } });
        }
        tries.push(
          { facingMode: { exact: targetFace }, width: { ideal: 1280 }, height: { ideal: 720 } },
          { facingMode: { ideal: targetFace }, width: { ideal: 1280 }, height: { ideal: 720 } },
          {}
        );

        let stream: MediaStream | null = null;
        for (const vc of tries) {
          try {
            stream = await navigator.mediaDevices.getUserMedia({ video: vc, audio: false });
            break;
          } catch (err) {
            if ((err as Error)?.name === 'NotAllowedError') {
              setStatus('Izin kamera ditolak. Aktifkan izin kamera di browser.');
              return;
            }
          }
        }
        if (!stream) {
          setStatus('Kamera tidak dapat diakses di perangkat ini.');
          return;
        }

        streamRef.current = stream;
        const track = stream.getVideoTracks()[0];
        const settings = track?.getSettings?.() || {};
        deviceIdRef.current = settings.deviceId || null;
        const activeFace =
          settings.facingMode || (FRONT_RE.test(track?.label || '') ? 'user' : targetFace);
        const isFront = activeFace === 'user';
        setFacing(isFront ? 'user' : 'environment');
        setMirrored(isFront);
        setLabel(`${isFront ? 'Kamera Depan' : 'Kamera Belakang'}${devs.length > 1 ? ` · ${devs.length} lensa` : ''}`);

        if (videoRef.current) {
          videoRef.current.srcObject = stream;
          await videoRef.current.play().catch(() => {});
        }
        setStatus('');
        setReady(true);
      } catch {
        setStatus('Terjadi kesalahan saat membuka kamera.');
      }
    },
    [stopStream]
  );

  useEffect(() => {
    if (!open) {
      stopStream();
      return;
    }
    void startCamera('environment', false);
    return () => stopStream();
  }, [open, startCamera, stopStream]);

  if (!open) return null;

  const handleShutter = () => {
    const v = videoRef.current;
    if (!v || !v.videoWidth || !streamRef.current) return;
    const scale = Math.min(1, 1600 / Math.max(v.videoWidth, v.videoHeight));
    const canvas = document.createElement('canvas');
    canvas.width = Math.round(v.videoWidth * scale);
    canvas.height = Math.round(v.videoHeight * scale);
    const ctx = canvas.getContext('2d');
    if (!ctx) return;
    if (mirrored) {
      ctx.translate(canvas.width, 0);
      ctx.scale(-1, 1);
    }
    ctx.drawImage(v, 0, 0, canvas.width, canvas.height);
    canvas.toBlob(
      (blob) => {
        if (blob) {
          onCapture(blob);
          onClose();
        }
      },
      'image/jpeg',
      0.88
    );
  };

  return (
    <div
      className="fixed inset-0 z-50 bg-black flex flex-col overflow-hidden"
      role="dialog"
      aria-modal="true"
      aria-label="Kamera layar penuh"
    >
      <video
        ref={videoRef}
        autoPlay
        muted
        playsInline
        className={`absolute inset-0 w-full h-full object-cover ${mirrored ? '-scale-x-100' : ''}`}
      />

      <div className="relative z-10 flex items-center justify-between px-4 pt-5 pb-3 bg-gradient-to-b from-black/70 to-transparent">
        <button
          type="button"
          onClick={onClose}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/20 border border-white/35 backdrop-blur-md text-white px-4 py-2 text-[13px] font-bold cursor-pointer"
        >
          <X className="w-4 h-4" />
          Tutup
        </button>
        <span className="rounded-full bg-black/55 border border-white/25 backdrop-blur-md text-white/95 px-3.5 py-1.5 text-[12px] font-bold">
          {label}
        </span>
        <button
          type="button"
          onClick={() => void startCamera(facing === 'user' ? 'environment' : 'user', true)}
          className="inline-flex items-center gap-1.5 rounded-full bg-white/20 border border-white/35 backdrop-blur-md text-white px-4 py-2 text-[13px] font-bold cursor-pointer"
        >
          <RefreshCw className="w-4 h-4" />
          Balik
        </button>
      </div>

      {status && (
        <div className="relative z-10 m-auto rounded-2xl bg-black/70 backdrop-blur-md px-6 py-5 text-white text-center max-w-[320px] grid gap-3">
          <p className="text-[14px] font-semibold">{status}</p>
          <button
            type="button"
            onClick={() => void startCamera(facing, false)}
            className="xz-btn-primary rounded-xl py-2 px-4 text-[13px] font-bold cursor-pointer"
          >
            Coba Lagi
          </button>
        </div>
      )}

      <div className="relative z-10 mt-auto pb-8 pt-4 flex items-center justify-center bg-gradient-to-t from-black/70 to-transparent">
        <button
          type="button"
          disabled={!ready}
          onClick={handleShutter}
          aria-label="Ambil foto"
          className="w-[74px] h-[74px] rounded-full bg-white border-[5px] border-white/60 shadow-[0_0_0_4px_rgba(0,0,0,0.35)] flex items-center justify-center disabled:opacity-45 cursor-pointer active:scale-95 transition"
        >
          <span className="w-[56px] h-[56px] rounded-full border-2 border-[#04201c]/20" />
        </button>
      </div>
    </div>
  );
}
