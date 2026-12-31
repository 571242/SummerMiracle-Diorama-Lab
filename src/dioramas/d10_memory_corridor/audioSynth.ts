export type AudioRuleMode = 'silence-chime' | 'wind-drone' | 'tidal-bell' | 'starlight-chord';

interface SynthVoice {
  osc: OscillatorNode;
  gain: GainNode;
  lfo?: OscillatorNode;
  lfoGain?: GainNode;
}

/**
 * Self-contained procedural Web Audio drone & chime synthesizer for D10 White Memory Corridor.
 * - Generates gentle harmonic drones for wind-drone, tidal-bell, and starlight-chord modes.
 * - Triggers crystalline pentatonic chimes whenever any rule axis is rewritten.
 * - Safely no-ops in headless/Node environments (e.g. Vitest) and disposes all Web Audio nodes cleanly.
 */
export class MemoryCorridorAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private droneGain: GainNode | null = null;
  private filter: BiquadFilterNode | null = null;
  private voices: SynthVoice[] = [];
  private activeMode: AudioRuleMode = 'silence-chime';
  private initialized = false;
  private disposed = false;

  private getAudioContextCtor(): (typeof AudioContext) | null {
    if (typeof window === 'undefined') return null;
    const win = window as unknown as {
      AudioContext?: typeof AudioContext;
      webkitAudioContext?: typeof AudioContext;
    };
    return win.AudioContext ?? win.webkitAudioContext ?? null;
  }

  public isAvailable(): boolean {
    return this.getAudioContextCtor() !== null;
  }

  public getMode(): AudioRuleMode {
    return this.activeMode;
  }

  private ensureStarted(): boolean {
    if (this.disposed) return false;
    if (this.initialized && this.ctx) {
      if (this.ctx.state === 'suspended') {
        void this.ctx.resume().catch(() => {});
      }
      return true;
    }

    const AudioCtx = this.getAudioContextCtor();
    if (!AudioCtx) return false;

    try {
      this.ctx = new AudioCtx();
    } catch {
      return false;
    }

    const ctx = this.ctx;
    const master = ctx.createGain();
    master.gain.value = 0.85;
    master.connect(ctx.destination);
    this.masterGain = master;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 1100;
    filter.Q.value = 0.7;
    filter.connect(master);
    this.filter = filter;

    const droneGain = ctx.createGain();
    droneGain.gain.value = 0;
    droneGain.connect(filter);
    this.droneGain = droneGain;

    // 4-voice harmonic pad bank (frequencies retuned smoothly per audio rule mode)
    const initialFreqs = [174.61, 261.63, 329.63, 392.0];
    for (let i = 0; i < initialFreqs.length; i++) {
      const osc = ctx.createOscillator();
      osc.type = i % 2 === 0 ? 'sine' : 'triangle';
      osc.frequency.value = initialFreqs[i];

      const gain = ctx.createGain();
      gain.gain.value = 0.22;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.12 + i * 0.07;

      const lfoGain = ctx.createGain();
      lfoGain.gain.value = 0.07;

      lfo.connect(lfoGain);
      lfoGain.connect(gain.gain);
      osc.connect(gain);
      gain.connect(droneGain);

      osc.start();
      lfo.start();
      this.voices.push({ osc, gain, lfo, lfoGain });
    }

    this.initialized = true;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return true;
  }

  /**
   * Switches the active soundscape mode and smoothly retunes the harmonic drone bank.
   */
  public setMode(mode: AudioRuleMode): void {
    this.activeMode = mode;
    if (this.disposed || !this.ensureStarted() || !this.ctx || !this.droneGain || !this.filter) {
      return;
    }

    const now = this.ctx.currentTime;

    if (mode === 'silence-chime') {
      this.droneGain.gain.setTargetAtTime(0.0, now, 0.25);
      return;
    }

    const presets: Record<
      Exclude<AudioRuleMode, 'silence-chime'>,
      { freqs: [number, number, number, number]; cutoff: number; level: number }
    > = {
      'wind-drone': {
        // Open airy C-G fifth drone
        freqs: [130.81, 196.0, 261.63, 392.0],
        cutoff: 780,
        level: 0.045
      },
      'tidal-bell': {
        // Shimmering Dsus2 coastal bell overtones
        freqs: [146.83, 220.0, 329.63, 587.33],
        cutoff: 1450,
        level: 0.042
      },
      'starlight-chord': {
        // Lush Fmaj9 twilight pad
        freqs: [174.61, 261.63, 329.63, 440.0],
        cutoff: 1200,
        level: 0.052
      }
    };

    const preset = presets[mode];
    this.filter.frequency.setTargetAtTime(preset.cutoff, now, 0.35);
    this.droneGain.gain.setTargetAtTime(preset.level, now, 0.3);

    this.voices.forEach((voice, idx) => {
      const targetFreq = preset.freqs[idx] ?? preset.freqs[0];
      voice.osc.frequency.setTargetAtTime(targetFreq, now, 0.28);
    });
  }

  /**
   * Plays a brief crystalline harmonic chime tuned to the rewritten rule axis.
   */
  public playRuleChime(step = 0, bright = false): void {
    if (this.disposed || !this.ensureStarted() || !this.ctx || !this.masterGain) {
      return;
    }

    const ctx = this.ctx;
    const now = ctx.currentTime;
    const scale = bright
      ? [587.33, 659.25, 783.99, 880.0, 1046.5, 1174.66]
      : [440.0, 523.25, 587.33, 659.25, 783.99, 880.0];
    const freq = scale[Math.abs(step) % scale.length];

    const osc = ctx.createOscillator();
    const overtone = ctx.createOscillator();
    const gain = ctx.createGain();
    const overtoneGain = ctx.createGain();

    osc.type = 'sine';
    osc.frequency.setValueAtTime(freq, now);

    overtone.type = 'triangle';
    overtone.frequency.setValueAtTime(freq * 2, now);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.085, now + 0.025);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 1.05);

    overtoneGain.gain.setValueAtTime(0.0008, now);
    overtoneGain.gain.exponentialRampToValueAtTime(0.025, now + 0.02);
    overtoneGain.gain.exponentialRampToValueAtTime(0.0006, now + 0.55);

    osc.connect(gain);
    overtone.connect(overtoneGain);
    overtoneGain.connect(gain);
    gain.connect(this.masterGain);

    osc.start(now);
    overtone.start(now);
    osc.stop(now + 1.1);
    overtone.stop(now + 0.6);
  }

  public dispose(): void {
    this.disposed = true;
    for (const voice of this.voices) {
      try {
        voice.osc.stop();
      } catch {
        // Ignore already stopped oscillator
      }
      try {
        voice.lfo?.stop();
      } catch {
        // Ignore already stopped LFO
      }
      try {
        voice.osc.disconnect();
        voice.gain.disconnect();
        voice.lfo?.disconnect();
        voice.lfoGain?.disconnect();
      } catch {
        // Ignore already disconnected nodes
      }
    }
    this.voices = [];

    for (const node of [this.droneGain, this.filter, this.masterGain]) {
      if (!node) continue;
      try {
        node.disconnect();
      } catch {
        // Ignore
      }
    }
    this.droneGain = null;
    this.filter = null;
    this.masterGain = null;

    if (this.ctx) {
      const ctxToClose = this.ctx;
      this.ctx = null;
      try {
        if (ctxToClose.state !== 'closed') {
          void ctxToClose.close().catch(() => {});
        }
      } catch {
        // Ignore
      }
    }
    this.initialized = false;
  }
}
