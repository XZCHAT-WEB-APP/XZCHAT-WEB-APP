import { STORY_MUSIC_TRACKS } from './chatLogic';

/**
 * Clean Web Audio procedural music loop player for built-in Story soundtracks.
 * Zero external broken URLs, instant playback, clean fade-out stop.
 */
export class StoryMusicPlayer {
  private ctx: AudioContext | null = null;
  private timer: number | null = null;
  private step = 0;

  start(trackId: string, volume = 0.2): void {
    this.stop();
    const track = STORY_MUSIC_TRACKS.find((t) => t.id === trackId);
    if (!track || track.id === 'none' || track.notes.length === 0) return;

    const AudioCtx = window.AudioContext || (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
    if (!AudioCtx) return;

    try {
      const ctx = new AudioCtx();
      this.ctx = ctx;
      this.step = 0;
      const beatMs = Math.max(240, Math.round((60 / track.bpm) * 1000));

      const playStep = () => {
        if (!this.ctx || this.ctx.state === 'closed') return;
        const now = this.ctx.currentTime;
        const freq = track.notes[this.step % track.notes.length];
        this.step++;

        // Warm filtered chord/melody oscillator
        const osc = this.ctx.createOscillator();
        const filter = this.ctx.createBiquadFilter();
        const gain = this.ctx.createGain();
        osc.type = track.wave;
        osc.frequency.setValueAtTime(freq, now);
        filter.type = 'lowpass';
        filter.frequency.setValueAtTime(track.wave === 'sawtooth' ? 900 : 1800, now);

        gain.gain.setValueAtTime(0.0001, now);
        gain.gain.linearRampToValueAtTime(volume * 0.45, now + 0.04);
        gain.gain.exponentialRampToValueAtTime(0.0001, now + beatMs / 1000 - 0.03);

        osc.connect(filter);
        filter.connect(gain);
        gain.connect(this.ctx.destination);
        osc.start(now);
        osc.stop(now + beatMs / 1000);

        // Soft pulsing bass on even beats
        if (this.step % 2 === 1) {
          const bass = this.ctx.createOscillator();
          const bGain = this.ctx.createGain();
          bass.type = 'sine';
          bass.frequency.setValueAtTime(freq / 2, now);
          bGain.gain.setValueAtTime(0.0001, now);
          bGain.gain.linearRampToValueAtTime(volume * 0.35, now + 0.02);
          bGain.gain.exponentialRampToValueAtTime(0.0001, now + 0.28);
          bass.connect(bGain);
          bGain.connect(this.ctx.destination);
          bass.start(now);
          bass.stop(now + 0.32);
        }
      };

      playStep();
      this.timer = window.setInterval(playStep, beatMs);
    } catch {
      // autoplay blocked or unavailable
    }
  }

  stop(): void {
    if (this.timer !== null) {
      window.clearInterval(this.timer);
      this.timer = null;
    }
    if (this.ctx) {
      try {
        void this.ctx.close();
      } catch {
        // ignore
      }
      this.ctx = null;
    }
  }
}
