import type * as THREE from 'three';

export type SoundStemId = 'waves' | 'cicadas' | 'chimes' | 'ticket' | 'rails';

export interface StemSpatialInput {
  id: SoundStemId;
  position: THREE.Vector3;
  collected: boolean;
  consoleActive: boolean;
}

interface StemAudioChannel {
  gain: GainNode;
  panner: PannerNode | null;
  nodes: AudioNode[];
  sources: AudioScheduledSourceNode[];
}

/**
 * Self-contained 5-stem procedural Web Audio synthesizer for D06 Tidal Tram Station.
 * - Generates five distinct continuous loops (waves, cicadas, wind chimes, ticket machine, rails).
 * - Scales per-stem gain smoothly from both spatial proximity beacons and station console toggles.
 * - Safely no-ops in headless/Node environments and disposes all Web Audio nodes cleanly.
 */
export class TidalStationAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;
  private channels = new Map<SoundStemId, StemAudioChannel>();
  private initialized = false;
  private disposed = false;
  private muted = false;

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

  public setMuted(muted: boolean): void {
    this.muted = muted;
    if (this.masterGain && this.ctx) {
      this.masterGain.gain.setTargetAtTime(muted ? 0 : 1, this.ctx.currentTime, 0.08);
    }
  }

  public isMuted(): boolean {
    return this.muted;
  }

  /**
   * Lazily initializes AudioContext and all five procedural stem loops.
   * Safe to call repeatedly; no-ops in headless browsers or when disposed.
   */
  public ensureStarted(): boolean {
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
    master.gain.value = this.muted ? 0 : 1;
    master.connect(ctx.destination);
    this.masterGain = master;

    this.channels.set('waves', this.buildWavesStem(ctx, master));
    this.channels.set('cicadas', this.buildCicadasStem(ctx, master));
    this.channels.set('chimes', this.buildChimesStem(ctx, master));
    this.channels.set('ticket', this.buildTicketStem(ctx, master));
    this.channels.set('rails', this.buildRailsStem(ctx, master));

    this.initialized = true;
    if (ctx.state === 'suspended') {
      void ctx.resume().catch(() => {});
    }
    return true;
  }

  /**
   * Updates live gain and 3D HRTF spatial panning for each stem based on player camera
   * position/orientation (acoustic navigation beacon) and station console toggles.
   */
  public updateSpatialMix(
    playerPos: THREE.Vector3,
    stems: StemSpatialInput[],
    listenerForward?: THREE.Vector3,
    listenerUp?: THREE.Vector3
  ): void {
    if (this.disposed || !this.initialized || !this.ctx) return;

    const now = this.ctx.currentTime;
    this.syncListener(this.ctx, playerPos, listenerForward, listenerUp, now);

    for (const stem of stems) {
      const channel = this.channels.get(stem.id);
      if (!channel) continue;

      if (channel.panner) {
        this.syncPannerPosition(channel.panner, stem.position, now);
      }

      const dist = playerPos.distanceTo(stem.position);
      // Uncollected beacons sing louder as player approaches; collected sources retain a gentle local presence
      const beaconPeak = stem.collected ? 0.032 : 0.095;
      const beaconGain = beaconPeak / (1 + (dist / 5.2) * (dist / 5.2));
      const consoleGain = stem.consoleActive ? 0.085 : 0;
      const targetGain = this.muted ? 0 : Math.min(0.14, Math.max(beaconGain, consoleGain));

      channel.gain.gain.setTargetAtTime(targetGain, now, 0.12);
    }
  }

  public getPannerCount(): number {
    let count = 0;
    for (const ch of this.channels.values()) {
      if (ch.panner) count++;
    }
    return count;
  }

  private createStemPanner(ctx: AudioContext, dest: AudioNode): { panner: PannerNode | null; output: AudioNode } {
    if (typeof ctx.createPanner !== 'function') {
      return { panner: null, output: dest };
    }
    try {
      const panner = ctx.createPanner();
      panner.panningModel = 'HRTF';
      panner.distanceModel = 'inverse';
      panner.refDistance = 2.5;
      panner.maxDistance = 42;
      panner.rolloffFactor = 1.1;
      panner.connect(dest);
      return { panner, output: panner };
    } catch {
      return { panner: null, output: dest };
    }
  }

  private syncListener(
    ctx: AudioContext,
    pos: THREE.Vector3,
    forward: THREE.Vector3 | undefined,
    up: THREE.Vector3 | undefined,
    now: number
  ): void {
    const listener = ctx.listener;
    if (!listener) return;

    const fx = forward ? forward.x : 0;
    const fy = forward ? forward.y : 0;
    const fz = forward ? forward.z : -1;
    const ux = up ? up.x : 0;
    const uy = up ? up.y : 1;
    const uz = up ? up.z : 0;

    try {
      if (listener.positionX && typeof listener.positionX.setTargetAtTime === 'function') {
        listener.positionX.setTargetAtTime(pos.x, now, 0.04);
        listener.positionY.setTargetAtTime(pos.y, now, 0.04);
        listener.positionZ.setTargetAtTime(pos.z, now, 0.04);
      } else if (typeof listener.setPosition === 'function') {
        listener.setPosition(pos.x, pos.y, pos.z);
      }

      if (listener.forwardX && typeof listener.forwardX.setTargetAtTime === 'function') {
        listener.forwardX.setTargetAtTime(fx, now, 0.04);
        listener.forwardY.setTargetAtTime(fy, now, 0.04);
        listener.forwardZ.setTargetAtTime(fz, now, 0.04);
        listener.upX.setTargetAtTime(ux, now, 0.04);
        listener.upY.setTargetAtTime(uy, now, 0.04);
        listener.upZ.setTargetAtTime(uz, now, 0.04);
      } else if (typeof listener.setOrientation === 'function') {
        listener.setOrientation(fx, fy, fz, ux, uy, uz);
      }
    } catch {
      // Ignore listener errors in restricted Web Audio environments
    }
  }

  private syncPannerPosition(panner: PannerNode, pos: THREE.Vector3, now: number): void {
    try {
      if (panner.positionX && typeof panner.positionX.setTargetAtTime === 'function') {
        panner.positionX.setTargetAtTime(pos.x, now, 0.06);
        panner.positionY.setTargetAtTime(pos.y, now, 0.06);
        panner.positionZ.setTargetAtTime(pos.z, now, 0.06);
      } else if (typeof panner.setPosition === 'function') {
        panner.setPosition(pos.x, pos.y, pos.z);
      }
    } catch {
      // Ignore panner errors in restricted Web Audio environments
    }
  }

  /**
   * Plays a brief one-shot accent cue when collecting or toggling a stem.
   */
  public playStemCue(id: SoundStemId): void {
    if (this.muted || !this.ensureStarted() || !this.ctx || !this.masterGain) return;
    const ctx = this.ctx;
    const now = ctx.currentTime;

    const baseFreqs: Record<SoundStemId, number> = {
      waves: 261.63,
      cicadas: 587.33,
      chimes: 783.99,
      ticket: 440.0,
      rails: 329.63
    };

    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = id === 'chimes' ? 'sine' : id === 'ticket' ? 'square' : 'triangle';
    osc.frequency.setValueAtTime(baseFreqs[id], now);
    osc.frequency.exponentialRampToValueAtTime(baseFreqs[id] * 1.25, now + 0.18);

    gain.gain.setValueAtTime(0.001, now);
    gain.gain.exponentialRampToValueAtTime(0.07, now + 0.02);
    gain.gain.exponentialRampToValueAtTime(0.0008, now + 0.45);

    osc.connect(gain);
    gain.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.48);
  }

  public dispose(): void {
    this.disposed = true;
    for (const channel of this.channels.values()) {
      for (const src of channel.sources) {
        try {
          src.stop();
        } catch {
          // Ignore already stopped sources
        }
      }
      for (const node of channel.nodes) {
        try {
          node.disconnect();
        } catch {
          // Ignore already disconnected nodes
        }
      }
    }
    this.channels.clear();

    if (this.masterGain) {
      try {
        this.masterGain.disconnect();
      } catch {
        // Ignore
      }
      this.masterGain = null;
    }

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

  private createNoiseBuffer(ctx: AudioContext, seconds: number, pinkness: number): AudioBuffer {
    const length = Math.max(1, Math.floor(ctx.sampleRate * seconds));
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    let last = 0;
    for (let i = 0; i < length; i++) {
      const white = Math.random() * 2 - 1;
      last = (last + pinkness * white) / (1 + pinkness);
      data[i] = Math.max(-1, Math.min(1, last * 2.2));
    }
    return buffer;
  }

  private buildWavesStem(ctx: AudioContext, dest: AudioNode): StemAudioChannel {
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 3.0, 0.035);
    noise.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'lowpass';
    filter.frequency.value = 320;
    filter.Q.value = 0.8;

    const lfo = ctx.createOscillator();
    lfo.type = 'sine';
    lfo.frequency.value = 0.14;
    const lfoGain = ctx.createGain();
    lfoGain.gain.value = 175;
    lfo.connect(lfoGain);
    lfoGain.connect(filter.frequency);

    const gain = ctx.createGain();
    gain.gain.value = 0;
    const { panner, output } = this.createStemPanner(ctx, dest);

    noise.connect(filter);
    filter.connect(gain);
    gain.connect(output);

    noise.start();
    lfo.start();
    return {
      gain,
      panner,
      sources: [noise, lfo],
      nodes: panner ? [noise, filter, lfo, lfoGain, gain, panner] : [noise, filter, lfo, lfoGain, gain]
    };
  }

  private buildCicadasStem(ctx: AudioContext, dest: AudioNode): StemAudioChannel {
    const noise = ctx.createBufferSource();
    noise.buffer = this.createNoiseBuffer(ctx, 2.0, 0.45);
    noise.loop = true;

    const bp = ctx.createBiquadFilter();
    bp.type = 'bandpass';
    bp.frequency.value = 3700;
    bp.Q.value = 6.5;

    const tremoloGain = ctx.createGain();
    tremoloGain.gain.value = 0.55;

    const buzzLfo = ctx.createOscillator();
    buzzLfo.type = 'sine';
    buzzLfo.frequency.value = 12.5;
    const buzzDepth = ctx.createGain();
    buzzDepth.gain.value = 0.35;
    buzzLfo.connect(buzzDepth);
    buzzDepth.connect(tremoloGain.gain);

    const gain = ctx.createGain();
    gain.gain.value = 0;
    const { panner, output } = this.createStemPanner(ctx, dest);

    noise.connect(bp);
    bp.connect(tremoloGain);
    tremoloGain.connect(gain);
    gain.connect(output);

    noise.start();
    buzzLfo.start();
    return {
      gain,
      panner,
      sources: [noise, buzzLfo],
      nodes: panner
        ? [noise, bp, tremoloGain, buzzLfo, buzzDepth, gain, panner]
        : [noise, bp, tremoloGain, buzzLfo, buzzDepth, gain]
    };
  }

  private buildChimesStem(ctx: AudioContext, dest: AudioNode): StemAudioChannel {
    // Warm glass pentatonic shimmer (C6, E6, G6) with gentle slow swell LFOs
    const gain = ctx.createGain();
    gain.gain.value = 0;
    const { panner, output } = this.createStemPanner(ctx, dest);
    gain.connect(output);

    const nodes: AudioNode[] = panner ? [gain, panner] : [gain];
    const sources: AudioScheduledSourceNode[] = [];
    const freqs = [1046.5, 1318.5, 1567.98];

    freqs.forEach((freq, idx) => {
      const osc = ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.value = freq;

      const partialGain = ctx.createGain();
      partialGain.gain.value = 0.14;

      const lfo = ctx.createOscillator();
      lfo.type = 'sine';
      lfo.frequency.value = 0.28 + idx * 0.17;
      const lfoDepth = ctx.createGain();
      lfoDepth.gain.value = 0.11;

      lfo.connect(lfoDepth);
      lfoDepth.connect(partialGain.gain);
      osc.connect(partialGain);
      partialGain.connect(gain);

      osc.start();
      lfo.start();
      sources.push(osc, lfo);
      nodes.push(osc, partialGain, lfo, lfoDepth);
    });

    return { gain, panner, sources, nodes };
  }

  private buildTicketStem(ctx: AudioContext, dest: AudioNode): StemAudioChannel {
    // Procedural mechanical ticket-punch double-click loop (~0.95s cycle)
    const seconds = 0.95;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const clickPositions = [0.06, 0.24, 0.56];

    for (const posSec of clickPositions) {
      const start = Math.floor(posSec * ctx.sampleRate);
      const clickLen = Math.floor(0.025 * ctx.sampleRate);
      for (let i = 0; i < clickLen && start + i < length; i++) {
        const env = Math.exp(-i / (clickLen * 0.22));
        data[start + i] += (Math.random() * 2 - 1) * env * 0.9;
      }
    }

    const src = ctx.createBufferSource();
    src.buffer = buffer;
    src.loop = true;

    const filter = ctx.createBiquadFilter();
    filter.type = 'bandpass';
    filter.frequency.value = 1550;
    filter.Q.value = 2.4;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    const { panner, output } = this.createStemPanner(ctx, dest);

    src.connect(filter);
    filter.connect(gain);
    gain.connect(output);

    src.start();
    return {
      gain,
      panner,
      sources: [src],
      nodes: panner ? [src, filter, gain, panner] : [src, filter, gain]
    };
  }

  private buildRailsStem(ctx: AudioContext, dest: AudioNode): StemAudioChannel {
    // Warm metallic rail drone + rhythmic "clack-clack" track-joint loop
    const seconds = 1.1;
    const length = Math.floor(ctx.sampleRate * seconds);
    const buffer = ctx.createBuffer(1, length, ctx.sampleRate);
    const data = buffer.getChannelData(0);
    const jointHits = [0.05, 0.22];

    for (const hitSec of jointHits) {
      const start = Math.floor(hitSec * ctx.sampleRate);
      const hitLen = Math.floor(0.055 * ctx.sampleRate);
      for (let i = 0; i < hitLen && start + i < length; i++) {
        const env = Math.exp(-i / (hitLen * 0.3));
        const metallic = Math.sin((i / ctx.sampleRate) * Math.PI * 2 * 220) * 0.55;
        data[start + i] += ((Math.random() * 2 - 1) * 0.45 + metallic) * env;
      }
    }

    const clack = ctx.createBufferSource();
    clack.buffer = buffer;
    clack.loop = true;

    const clackFilter = ctx.createBiquadFilter();
    clackFilter.type = 'bandpass';
    clackFilter.frequency.value = 460;
    clackFilter.Q.value = 3.0;

    const hum = ctx.createOscillator();
    hum.type = 'triangle';
    hum.frequency.value = 110;
    const humGain = ctx.createGain();
    humGain.gain.value = 0.22;

    const gain = ctx.createGain();
    gain.gain.value = 0;
    const { panner, output } = this.createStemPanner(ctx, dest);

    clack.connect(clackFilter);
    clackFilter.connect(gain);
    hum.connect(humGain);
    humGain.connect(gain);
    gain.connect(output);

    clack.start();
    hum.start();
    return {
      gain,
      panner,
      sources: [clack, hum],
      nodes: panner
        ? [clack, clackFilter, hum, humGain, gain, panner]
        : [clack, clackFilter, hum, humGain, gain]
    };
  }
}
