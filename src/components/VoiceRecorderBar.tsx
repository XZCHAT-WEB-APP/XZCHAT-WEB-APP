import React, { useEffect, useRef, useState } from 'react';
import { Mic, Pause, Play, Send, Trash2 } from 'lucide-react';

interface VoiceRecorderBarProps {
  onSend: (blob: Blob, ext: string, mime: string, durationSec: number) => Promise<void>;
  onCancel: () => void;
  onError: (message: string) => void;
  lang: 'id' | 'en';
}

function formatTimer(sec: number): string {
  const m = Math.floor(sec / 60);
  const s = sec % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

function pickSupportedAudioMime(): { mime: string; ext: string } {
  const candidates = [
    { mime: 'audio/webm;codecs=opus', ext: 'webm' },
    { mime: 'audio/webm', ext: 'webm' },
    { mime: 'audio/mp4', ext: 'm4a' },
    { mime: 'audio/ogg;codecs=opus', ext: 'ogg' },
  ];
  if (typeof MediaRecorder !== 'undefined' && typeof MediaRecorder.isTypeSupported === 'function') {
    for (const c of candidates) {
      if (MediaRecorder.isTypeSupported(c.mime)) return c;
    }
  }
  return { mime: 'audio/webm', ext: 'webm' };
}

export const VoiceRecorderBar: React.FC<VoiceRecorderBarProps> = ({
  onSend,
  onCancel,
  onError,
  lang,
}) => {
  const [elapsed, setElapsed] = useState(0);
  const [paused, setPaused] = useState(false);
  const [sending, setSending] = useState(false);
  const [levels, setLevels] = useState<number[]>(() => Array(20).fill(18));

  const recorderRef = useRef<MediaRecorder | null>(null);
  const streamRef = useRef<MediaStream | null>(null);
  const chunksRef = useRef<Blob[]>([]);
  const mimeRef = useRef<{ mime: string; ext: string }>({ mime: 'audio/webm', ext: 'webm' });
  const elapsedRef = useRef(0);
  const audioCtxRef = useRef<AudioContext | null>(null);
  const rafRef = useRef<number | null>(null);
  const pausedRef = useRef(false);
  const mountedRef = useRef(true);
  const discardRef = useRef(false);

  useEffect(() => {
    elapsedRef.current = elapsed;
  }, [elapsed]);

  useEffect(() => {
    pausedRef.current = paused;
  }, [paused]);

  const stopHardware = () => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (audioCtxRef.current) {
      void audioCtxRef.current.close().catch(() => {});
      audioCtxRef.current = null;
    }
    if (streamRef.current) {
      streamRef.current.getTracks().forEach((t) => t.stop());
      streamRef.current = null;
    }
  };

  useEffect(() => {
    mountedRef.current = true;
    discardRef.current = false;

    void (async () => {
      if (!navigator.mediaDevices?.getUserMedia || typeof MediaRecorder === 'undefined') {
        onError(
          lang === 'en'
            ? 'Voice recording is not supported on this browser or HTTP page.'
            : 'Rekam pesan suara tidak didukung di browser ini (pastikan memakai HTTPS).'
        );
        onCancel();
        return;
      }

      try {
        const stream = await navigator.mediaDevices.getUserMedia({
          audio: { echoCancellation: true, noiseSuppression: true, autoGainControl: true },
        });
        if (!mountedRef.current) {
          stream.getTracks().forEach((t) => t.stop());
          return;
        }
        streamRef.current = stream;
        const picked = pickSupportedAudioMime();
        mimeRef.current = picked;
        chunksRef.current = [];

        const rec = new MediaRecorder(stream, {
          mimeType: picked.mime,
          audioBitsPerSecond: 48_000,
        });
        recorderRef.current = rec;
        rec.ondataavailable = (evt) => {
          if (evt.data && evt.data.size > 0) chunksRef.current.push(evt.data);
        };
        rec.start(250);

        // Live microphone meter
        try {
          const AC =
            window.AudioContext ||
            (window as unknown as { webkitAudioContext?: typeof AudioContext }).webkitAudioContext;
          if (AC) {
            const ctx = new AC();
            audioCtxRef.current = ctx;
            const src = ctx.createMediaStreamSource(stream);
            const analyser = ctx.createAnalyser();
            analyser.fftSize = 64;
            src.connect(analyser);
            const data = new Uint8Array(analyser.frequencyBinCount);
            let lastPush = 0;
            const tick = (now: number) => {
              if (!mountedRef.current) return;
              if (!pausedRef.current && now - lastPush > 90) {
                lastPush = now;
                analyser.getByteFrequencyData(data);
                const avg =
                  data.slice(0, 12).reduce((sum, v) => sum + v, 0) / 12;
                const heightPct = Math.max(16, Math.min(100, Math.round((avg / 140) * 100)));
                setLevels((prev) => [...prev.slice(1), heightPct]);
              }
              rafRef.current = requestAnimationFrame(tick);
            };
            rafRef.current = requestAnimationFrame(tick);
          }
        } catch {
          // ignore meter errors, recording continues normally
        }
      } catch {
        onError(
          lang === 'en'
            ? 'Microphone permission denied. Allow mic access to send voice messages.'
            : 'Izin mikrofon ditolak. Izinkan akses mikrofon untuk merekam pesan suara.'
        );
        onCancel();
      }
    })();

    return () => {
      mountedRef.current = false;
      discardRef.current = true;
      const rec = recorderRef.current;
      if (rec && rec.state !== 'inactive') {
        try {
          rec.stop();
        } catch {
          // ignore
        }
      }
      stopHardware();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (paused || sending) return;
    const id = window.setInterval(() => {
      setElapsed((prev) => prev + 1);
    }, 1000);
    return () => window.clearInterval(id);
  }, [paused, sending]);

  const handleTogglePause = () => {
    const rec = recorderRef.current;
    if (!rec || sending) return;
    try {
      if (paused && rec.state === 'paused') {
        rec.resume();
        setPaused(false);
      } else if (!paused && rec.state === 'recording') {
        rec.pause();
        setPaused(true);
      }
    } catch {
      // ignore if browser doesn't support pause
    }
  };

  const handleCancelClick = () => {
    discardRef.current = true;
    const rec = recorderRef.current;
    if (rec && rec.state !== 'inactive') {
      try {
        rec.stop();
      } catch {
        // ignore
      }
    }
    stopHardware();
    onCancel();
  };

  const handleSendClick = () => {
    const rec = recorderRef.current;
    if (!rec || sending) return;
    setSending(true);
    discardRef.current = false;

    const finalize = async () => {
      stopHardware();
      if (discardRef.current) return;
      const cleanMime = mimeRef.current.mime.split(';')[0] || 'audio/webm';
      const blob = new Blob(chunksRef.current, { type: cleanMime });
      if (blob.size < 256) {
        onError(
          lang === 'en' ? 'Voice recording is too short.' : 'Rekaman suara terlalu pendek.'
        );
        onCancel();
        return;
      }
      await onSend(blob, mimeRef.current.ext, cleanMime, Math.max(1, elapsedRef.current));
    };

    if (rec.state === 'inactive') {
      void finalize();
      return;
    }
    rec.onstop = () => {
      void finalize();
    };
    try {
      rec.stop();
    } catch {
      void finalize();
    }
  };

  return (
    <div className="xz-glass m-2 sm:m-2.5 mt-1.5 p-1.5 sm:p-2 pb-[max(0.5rem,env(safe-area-inset-bottom))] rounded-[26px] sm:rounded-[28px] flex items-center gap-2">
      <button
        type="button"
        onClick={handleCancelClick}
        disabled={sending}
        aria-label={lang === 'en' ? 'Cancel voice recording' : 'Batalkan rekaman suara'}
        className="w-10 h-10 rounded-full bg-rose-500/12 hover:bg-rose-500/22 text-rose-600 flex items-center justify-center shrink-0 cursor-pointer transition disabled:opacity-50"
      >
        <Trash2 className="w-4.5 h-4.5" />
      </button>

      <div className="flex-1 min-w-0 flex items-center gap-2.5 px-2">
        <span
          className={`w-2.5 h-2.5 rounded-full shrink-0 ${
            paused ? 'bg-amber-500' : 'bg-rose-500 animate-pulse'
          }`}
        />
        <span className="text-[13.5px] font-bold text-[var(--ink)] tabular-nums shrink-0 min-w-[38px]">
          {formatTimer(elapsed)}
        </span>
        <div className="flex-1 min-w-0 h-7 flex items-center gap-[2px]" aria-hidden="true">
          {levels.map((lvl, i) => (
            <span
              key={i}
              style={{ height: `${lvl}%` }}
              className={`flex-1 rounded-full transition-[height] duration-100 ${
                paused ? 'bg-amber-500/45' : 'bg-[#0a8a62]/75'
              }`}
            />
          ))}
        </div>
      </div>

      <button
        type="button"
        onClick={handleTogglePause}
        disabled={sending}
        aria-label={paused ? (lang === 'en' ? 'Resume recording' : 'Lanjutkan rekaman') : (lang === 'en' ? 'Pause recording' : 'Jeda rekaman')}
        className="xz-btn-icon w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-50"
      >
        {paused ? <Play className="w-4 h-4 fill-current" /> : <Pause className="w-4 h-4" />}
      </button>

      <button
        type="button"
        onClick={handleSendClick}
        disabled={sending}
        aria-label={lang === 'en' ? 'Send voice message' : 'Kirim pesan suara'}
        className="xz-btn-primary w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer disabled:opacity-60"
      >
        {sending ? <Mic className="w-4 h-4 animate-pulse" /> : <Send className="w-4 h-4" />}
      </button>
    </div>
  );
};
