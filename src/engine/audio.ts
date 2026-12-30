/**
 * Full Multi-Layer Procedural Web Audio Engine for the Cyberpunk Drift Circuit:
 * - Layered realistic rainfall bed + wet-road tire water hiss (scales with speed!)
 * - Multi-gear engine synth (RPM climbs per gear, shifts smoothly, turbo whine on Nitro!)
 * - Hard braking / drift tire screech (bandpass filtered noise modulated by slip!)
 * - Reverse gear whine + subtle rhythmic reverse chime ("beep... beep...")
 * - Crisp orb pickup harmonic chime, wall scrape sparks, barrier hit thud & checkpoint chord
 */
export class RunnerAudio {
  private ctx: AudioContext | null = null;
  private masterGain: GainNode | null = null;

  // Continuous channels
  private rainGain: GainNode | null = null;
  private sprayGain: GainNode | null = null;
  private engineOsc1: OscillatorNode | null = null;
  private engineOsc2: OscillatorNode | null = null;
  private engineGain: GainNode | null = null;
  private engineFilter: BiquadFilterNode | null = null;
  private turboOsc: OscillatorNode | null = null;
  private turboGain: GainNode | null = null;
  private screechGain: GainNode | null = null;
  private screechFilter: BiquadFilterNode | null = null;

  private enabled = false;
  private initialized = false;
  private volume = 0.34;
  private lastBeepTime = 0;
  private suspendedByTab = false;

  public get isEnabled(): boolean {
    return this.enabled;
  }

  public get masterVolume(): number {
    return this.volume;
  }

  public setVolume(level: number): void {
    this.volume = Math.max(0, Math.min(1, level));
    if (this.ctx && this.masterGain && this.enabled && !this.suspendedByTab) {
      this.masterGain.gain.setTargetAtTime(this.volume, this.ctx.currentTime, 0.06);
    }
  }

  public setTabHidden(hidden: boolean): void {
    this.suspendedByTab = hidden;
    if (!this.ctx || !this.masterGain) return;
    const target = hidden || !this.enabled ? 0 : this.volume;
    this.masterGain.gain.setTargetAtTime(target, this.ctx.currentTime, 0.08);
  }

  public unlock(): void {
    if (this.initialized) {
      if (this.ctx && this.ctx.state === 'suspended') {
        void this.ctx.resume();
      }
      return;
    }
    try {
      const AudioCtx =
        window.AudioContext ||
        (window as unknown as { webkitAudioContext: typeof AudioContext }).webkitAudioContext;
      this.ctx = new AudioCtx();
      this.masterGain = this.ctx.createGain();
      this.masterGain.gain.value = this.volume;
      this.masterGain.connect(this.ctx.destination);

      this.buildNoiseBuffers();
      this.buildEngineRig();

      this.initialized = true;
      this.enabled = true;
    } catch {
      this.initialized = false;
    }
  }

  public toggle(): boolean {
    if (!this.initialized) {
      this.unlock();
      return this.enabled;
    }
    this.enabled = !this.enabled;
    if (this.ctx && this.masterGain) {
      this.masterGain.gain.setTargetAtTime(
        this.enabled && !this.suspendedByTab ? this.volume : 0,
        this.ctx.currentTime,
        0.08
      );
    }
    return this.enabled;
  }

  private createPinkNoiseBuffer(seconds = 3): AudioBuffer {
    const ctx = this.ctx!;
    const len = ctx.sampleRate * seconds;
    const buf = ctx.createBuffer(1, len, ctx.sampleRate);
    const d = buf.getChannelData(0);
    let b0 = 0, b1 = 0, b2 = 0, b3 = 0, b4 = 0;
    for (let i = 0; i < len; i++) {
      const w = Math.random() * 2 - 1;
      b0 = 0.998 * b0 + w * 0.055;
      b1 = 0.993 * b1 + w * 0.075;
      b2 = 0.969 * b2 + w * 0.153;
      b3 = 0.866 * b3 + w * 0.310;
      b4 = 0.550 * b4 + w * 0.532;
      d[i] = (b0 + b1 + b2 + b3 + b4 + w * 0.15) * 0.055;
    }
    return buf;
  }

  private buildNoiseBuffers(): void {
    if (!this.ctx || !this.masterGain) return;
    const pink = this.createPinkNoiseBuffer(3);

    // 1. Rainfall ambience bed
    const rainSrc = this.ctx.createBufferSource();
    rainSrc.buffer = pink;
    rainSrc.loop = true;
    const rainFilter = this.ctx.createBiquadFilter();
    rainFilter.type = 'bandpass';
    rainFilter.frequency.value = 1650;
    rainFilter.Q.value = 0.4;
    this.rainGain = this.ctx.createGain();
    this.rainGain.gain.value = 0.42;
    rainSrc.connect(rainFilter);
    rainFilter.connect(this.rainGain);
    this.rainGain.connect(this.masterGain);
    rainSrc.start();

    // 2. Wet-road tire water spray hiss (scales dynamically with speed!)
    const spraySrc = this.ctx.createBufferSource();
    spraySrc.buffer = pink;
    spraySrc.loop = true;
    const sprayFilter = this.ctx.createBiquadFilter();
    sprayFilter.type = 'highpass';
    sprayFilter.frequency.value = 1100;
    this.sprayGain = this.ctx.createGain();
    this.sprayGain.gain.value = 0;
    spraySrc.connect(sprayFilter);
    sprayFilter.connect(this.sprayGain);
    this.sprayGain.connect(this.masterGain);
    spraySrc.start();

    // 3. Tire screech / hard brake skid noise
    const screechSrc = this.ctx.createBufferSource();
    screechSrc.buffer = pink;
    screechSrc.loop = true;
    this.screechFilter = this.ctx.createBiquadFilter();
    this.screechFilter.type = 'bandpass';
    this.screechFilter.frequency.value = 1050;
    this.screechFilter.Q.value = 6.5;
    this.screechGain = this.ctx.createGain();
    this.screechGain.gain.value = 0;
    screechSrc.connect(this.screechFilter);
    this.screechFilter.connect(this.screechGain);
    this.screechGain.connect(this.masterGain);
    screechSrc.start();
  }

  private buildEngineRig(): void {
    if (!this.ctx || !this.masterGain) return;

    this.engineFilter = this.ctx.createBiquadFilter();
    this.engineFilter.type = 'lowpass';
    this.engineFilter.frequency.value = 320;
    this.engineFilter.Q.value = 2.0;

    this.engineGain = this.ctx.createGain();
    this.engineGain.gain.value = 0.04;

    this.engineOsc1 = this.ctx.createOscillator();
    this.engineOsc1.type = 'sawtooth';
    this.engineOsc1.frequency.value = 58;

    this.engineOsc2 = this.ctx.createOscillator();
    this.engineOsc2.type = 'triangle';
    this.engineOsc2.frequency.value = 116;

    this.engineOsc1.connect(this.engineFilter);
    this.engineOsc2.connect(this.engineFilter);
    this.engineFilter.connect(this.engineGain);
    this.engineGain.connect(this.masterGain);
    this.engineOsc1.start();
    this.engineOsc2.start();

    // Turbo spool / nitro whine oscillator
    this.turboOsc = this.ctx.createOscillator();
    this.turboOsc.type = 'sine';
    this.turboOsc.frequency.value = 420;
    this.turboGain = this.ctx.createGain();
    this.turboGain.gain.value = 0;
    this.turboOsc.connect(this.turboGain);
    this.turboGain.connect(this.masterGain);
    this.turboOsc.start();
  }

  /**
   * Real-time continuous audio update driven by car physics state!
   */
  public updateVehicleAudio(opts: {
    rpmPct: number;
    speedRatio: number;
    accelerating: boolean;
    boosting: boolean;
    braking: boolean;
    drifting: boolean;
    reversing: boolean;
    slipIntensity: number; // 0..1
    rainOn: boolean;
    isDrone: boolean;
    inGame: boolean;
  }): void {
    if (!this.ctx || !this.enabled) return;
    const now = this.ctx.currentTime;
    const rpm = Math.max(0.08, Math.min(1, opts.rpmPct / 100));

    // Rain ambience
    if (this.rainGain) {
      this.rainGain.gain.setTargetAtTime(opts.rainOn ? 0.44 : 0.0, now, 0.25);
    }

    // Wet road tire spray hiss scales with speed when rain is on
    if (this.sprayGain) {
      const targetSpray = opts.inGame && opts.rainOn && !opts.isDrone ? opts.speedRatio * 0.36 : 0;
      this.sprayGain.gain.setTargetAtTime(targetSpray, now, 0.12);
    }

    // Engine / drone RPM synth
    if (this.engineOsc1 && this.engineOsc2 && this.engineFilter && this.engineGain) {
      const baseFreq = opts.isDrone ? 130 : opts.reversing ? 72 : 52;
      const span = opts.isDrone ? 120 : 128;
      const f1 = baseFreq + rpm * span + (opts.boosting ? 28 : 0);
      this.engineOsc1.type = opts.isDrone ? 'triangle' : 'sawtooth';
      this.engineOsc1.frequency.setTargetAtTime(f1, now, 0.05);
      this.engineOsc2.frequency.setTargetAtTime(f1 * (opts.reversing ? 1.5 : 2.01), now, 0.05);
      this.engineFilter.frequency.setTargetAtTime(
        opts.accelerating || opts.boosting ? 420 + rpm * 1250 : 240 + rpm * 360,
        now,
        0.08
      );
      const vol = opts.inGame
        ? opts.accelerating || opts.boosting
          ? 0.17 + rpm * 0.09
          : 0.06 + opts.speedRatio * 0.05
        : 0.025;
      this.engineGain.gain.setTargetAtTime(vol, now, 0.08);
    }

    // Turbo / Nitro whine
    if (this.turboOsc && this.turboGain) {
      this.turboOsc.frequency.setTargetAtTime(480 + opts.speedRatio * 820 + (opts.boosting ? 320 : 0), now, 0.08);
      this.turboGain.gain.setTargetAtTime(opts.inGame && opts.boosting ? 0.065 : 0, now, 0.09);
    }

    // Braking & Drift tire screech
    if (this.screechGain && this.screechFilter) {
      const activeSkid =
        opts.inGame && !opts.isDrone && (opts.drifting || (opts.braking && opts.speedRatio > 0.14));
      const targetScreech = activeSkid
        ? Math.min(0.32, 0.11 + opts.slipIntensity * 0.2 + (opts.braking ? 0.08 : 0))
        : 0;
      this.screechFilter.frequency.setTargetAtTime(opts.braking ? 900 : 1180 + opts.slipIntensity * 380, now, 0.05);
      this.screechGain.gain.setTargetAtTime(targetScreech, now, 0.04);
    }

    // Rhythmic Reverse Gear chime ("beep... beep...")
    if (opts.inGame && opts.reversing && now - this.lastBeepTime > 0.62) {
      this.lastBeepTime = now;
      const osc = this.ctx.createOscillator();
      osc.type = 'sine';
      osc.frequency.setValueAtTime(980, now);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now);
      g.gain.linearRampToValueAtTime(0.085, now + 0.02);
      g.gain.exponentialRampToValueAtTime(0.001, now + 0.22);
      osc.connect(g);
      g.connect(this.masterGain!);
      osc.start(now);
      osc.stop(now + 0.23);
    }
  }

  public playLaneShift(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sine';
    osc.frequency.setValueAtTime(240, now);
    osc.frequency.exponentialRampToValueAtTime(420, now + 0.06);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.08, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.08);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.09);
  }

  public playPickup(combo: number): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const pitch = Math.min(1320, 520 + combo * 42);
    const osc = this.ctx.createOscillator();
    osc.type = 'triangle';
    osc.frequency.setValueAtTime(pitch, now);
    osc.frequency.exponentialRampToValueAtTime(pitch * 1.48, now + 0.1);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.16, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.2);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.22);
  }

  public playHit(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    const osc = this.ctx.createOscillator();
    osc.type = 'sawtooth';
    osc.frequency.setValueAtTime(145, now);
    osc.frequency.exponentialRampToValueAtTime(38, now + 0.28);
    const g = this.ctx.createGain();
    g.gain.setValueAtTime(0.28, now);
    g.gain.exponentialRampToValueAtTime(0.001, now + 0.3);
    osc.connect(g);
    g.connect(this.masterGain);
    osc.start(now);
    osc.stop(now + 0.32);
  }

  public playCheckpoint(): void {
    if (!this.ctx || !this.masterGain || !this.enabled) return;
    const now = this.ctx.currentTime;
    [440, 554.37, 659.25, 880].forEach((freq, i) => {
      if (!this.ctx || !this.masterGain) return;
      const osc = this.ctx.createOscillator();
      osc.type = 'triangle';
      osc.frequency.setValueAtTime(freq, now + i * 0.06);
      const g = this.ctx.createGain();
      g.gain.setValueAtTime(0.001, now + i * 0.06);
      g.gain.linearRampToValueAtTime(0.14, now + i * 0.06 + 0.03);
      g.gain.exponentialRampToValueAtTime(0.001, now + i * 0.06 + 0.55);
      osc.connect(g);
      g.connect(this.masterGain);
      osc.start(now + i * 0.06);
      osc.stop(now + i * 0.06 + 0.56);
    });
  }

  public dispose(): void {
    if (this.ctx) {
      void this.ctx.close().catch(() => {});
      this.ctx = null;
    }
    this.initialized = false;
    this.enabled = false;
  }
}
