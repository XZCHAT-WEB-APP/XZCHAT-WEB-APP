import React, { useEffect, useRef, useState } from 'react';
import { Download, Mic, Pause, Play } from 'lucide-react';

interface VoiceNotePlayerProps {
  src: string;
  name?: string;
  mine?: boolean;
}

const WAVE_BARS = [32, 58, 44, 76, 92, 60, 38, 84, 68, 48, 96, 72, 42, 66, 80, 52, 36, 70, 54, 40, 62, 46, 74, 34];

function formatAudioTime(sec: number): string {
  if (!Number.isFinite(sec) || sec < 0) return '0:00';
  const total = Math.floor(sec);
  const m = Math.floor(total / 60);
  const s = total % 60;
  return `${m}:${String(s).padStart(2, '0')}`;
}

export const VoiceNotePlayer: React.FC<VoiceNotePlayerProps> = ({ src, name, mine }) => {
  const audioRef = useRef<HTMLAudioElement | null>(null);
  const [playing, setPlaying] = useState(false);
  const [currentTime, setCurrentTime] = useState(0);
  const [duration, setDuration] = useState(0);
  const [rate, setRate] = useState<1 | 1.5 | 2>(1);

  const isVoiceNote = Boolean(name && /^pesan-suara|^voice-note/i.test(name));

  useEffect(() => {
    const el = audioRef.current;
    if (!el) return;
    el.playbackRate = rate;
  }, [rate]);

  useEffect(() => {
    setPlaying(false);
    setCurrentTime(0);
    setDuration(0);
  }, [src]);

  const togglePlay = async () => {
    const el = audioRef.current;
    if (!el) return;
    if (playing) {
      el.pause();
      setPlaying(false);
    } else {
      try {
        await el.play();
        setPlaying(true);
      } catch {
        setPlaying(false);
      }
    }
  };

  const handleSeek = (ratio: number) => {
    const el = audioRef.current;
    if (!el || !Number.isFinite(el.duration) || el.duration <= 0) return;
    const next = Math.max(0, Math.min(el.duration, ratio * el.duration));
    el.currentTime = next;
    setCurrentTime(next);
  };

  const cycleRate = () => {
    setRate((r) => (r === 1 ? 1.5 : r === 1.5 ? 2 : 1));
  };

  const progress = duration > 0 ? Math.max(0, Math.min(1, currentTime / duration)) : 0;

  return (
    <div
      className={`flex items-center gap-2.5 min-w-[230px] max-w-[300px] py-1 px-0.5 ${
        mine ? 'text-white' : 'text-[var(--ink)]'
      }`}
    >
      <audio
        ref={audioRef}
        src={src}
        preload="metadata"
        loop={false}
        onLoadedMetadata={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onDurationChange={(e) => {
          const d = e.currentTarget.duration;
          if (Number.isFinite(d) && d > 0) setDuration(d);
        }}
        onTimeUpdate={(e) => setCurrentTime(e.currentTarget.currentTime)}
        onEnded={() => {
          setPlaying(false);
          setCurrentTime(0);
        }}
        onPause={() => setPlaying(false)}
        onPlay={() => setPlaying(true)}
      />

      <button
        type="button"
        onClick={() => void togglePlay()}
        aria-label={playing ? 'Jeda pesan suara' : 'Putar pesan suara'}
        className={`w-10 h-10 rounded-full flex items-center justify-center shrink-0 cursor-pointer transition active:scale-95 ${
          mine
            ? 'bg-white/22 hover:bg-white/32 text-white'
            : 'bg-[#0a8a62] hover:bg-[#087351] text-white'
        }`}
      >
        {playing ? <Pause className="w-4 h-4 fill-current" /> : <Play className="w-4 h-4 fill-current ml-0.5" />}
      </button>

      <div className="flex-1 min-w-0 flex flex-col gap-1.5">
        <div className="relative h-6 flex items-center gap-[2px]">
          {WAVE_BARS.map((h, i) => {
            const barPos = (i + 1) / WAVE_BARS.length;
            const active = barPos <= progress;
            return (
              <span
                key={i}
                style={{ height: `${Math.max(24, h)}%` }}
                className={`flex-1 rounded-full transition-colors ${
                  active
                    ? mine
                      ? 'bg-white'
                      : 'bg-[#0a8a62]'
                    : mine
                      ? 'bg-white/35'
                      : 'bg-black/20'
                }`}
              />
            );
          })}
          <input
            type="range"
            min={0}
            max={1000}
            value={Math.round(progress * 1000)}
            onChange={(e) => handleSeek(Number(e.target.value) / 1000)}
            aria-label="Geser posisi audio"
            className="absolute inset-0 w-full h-full opacity-0 cursor-pointer"
          />
        </div>

        <div
          className={`flex items-center justify-between text-[11px] font-semibold tabular-nums leading-none ${
            mine ? 'text-white/80' : 'text-[var(--mute)]'
          }`}
        >
          <span className="inline-flex items-center gap-1">
            {isVoiceNote && <Mic className="w-3 h-3" />}
            <span>{playing || currentTime > 0 ? formatAudioTime(currentTime) : formatAudioTime(duration)}</span>
          </span>
          <div className="inline-flex items-center gap-1.5">
            <button
              type="button"
              onClick={cycleRate}
              aria-label={`Kecepatan putar ${rate}x`}
              className={`px-1.5 py-0.5 rounded text-[10px] font-bold cursor-pointer transition ${
                mine ? 'bg-white/20 hover:bg-white/30 text-white' : 'bg-black/8 hover:bg-black/14 text-[var(--ink)]'
              }`}
            >
              {rate}x
            </button>
            {!isVoiceNote && (
              <a
                href={src}
                download={name || 'audio'}
                aria-label={`Unduh ${name || 'audio'}`}
                className="opacity-80 hover:opacity-100"
              >
                <Download className="w-3 h-3" />
              </a>
            )}
          </div>
        </div>
      </div>
    </div>
  );
};
