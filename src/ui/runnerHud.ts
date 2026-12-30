import type { CheckpointMeta, PortfolioData } from '../data/types';
import type { ColorGradePreset } from '../engine/shaders';
import type {
  AchievementToast,
  HudSnapshot,
  QualityPreset,
  RunnerController,
} from '../engine/runnerController';

function esc(str: string): string {
  return str
    .replaceAll('&', '&amp;')
    .replaceAll('<', '&lt;')
    .replaceAll('>', '&gt;')
    .replaceAll('"', '&quot;')
    .replaceAll("'", '&#39;');
}

export class RunnerHUD {
  private root: HTMLElement;
  private data: PortfolioData;
  private ctrl: RunnerController;

  private titleEl!: HTMLElement;
  private hudEl!: HTMLElement;
  private pauseEl!: HTMLElement;
  private cpOverlayEl!: HTMLElement;
  private cpPanelEl!: HTMLElement;
  private portfolioEl!: HTMLElement;
  private rotateEl!: HTMLElement;
  private gameOverEl!: HTMLElement;
  private billboardCardEl!: HTMLElement;
  private toastEl!: HTMLElement;
  private stateBadgeEl!: HTMLElement;
  private speedEl!: HTMLElement;
  private gearEl!: HTMLElement;
  private rpmFillEl!: HTMLElement;
  private nitroFillEl!: HTMLElement;
  private shieldsEl!: HTMLElement;
  private scoreEl!: HTMLElement;
  private bestEl!: HTMLElement;
  private driftEl!: HTMLElement;
  private fpsEl!: HTMLElement;
  private audioBtn!: HTMLButtonElement;
  private vehBtn!: HTMLButtonElement;
  private camBtn!: HTMLButtonElement;
  private gyroBtn!: HTMLButtonElement;
  private touchSteerEl!: HTMLElement;
  private minimapCanvas!: HTMLCanvasElement;
  private minimapCtx!: CanvasRenderingContext2D;
  private toastTimer = 0;
  private dismissRotate = false;
  private isTouchDevice = false;
  private lastMode: HudSnapshot['mode'] = 'title';

  constructor(root: HTMLElement, data: PortfolioData, ctrl: RunnerController) {
    this.root = root;
    this.data = data;
    this.ctrl = ctrl;
    this.isTouchDevice =
      typeof window !== 'undefined' &&
      ('ontouchstart' in window || navigator.maxTouchPoints > 0 || window.matchMedia('(pointer: coarse)').matches);
    this.mount();
    window.addEventListener('resize', () => this.updateRotateOverlay(this.lastMode));
    window.addEventListener('orientationchange', () => this.updateRotateOverlay(this.lastMode));
  }

  private renderFullPortfolioSections(): string {
    const p = this.data.profile;
    return `
      <div class="pf-section" id="pf-top">
        <div class="id-layout">
          <img class="id-photo" src="${esc(p.photoUrl)}" alt="${esc(p.name)}" />
          <div style="flex:1;min-width:220px">
            <div class="modal-kicker">${esc(p.role)} · ${esc(p.location)}</div>
            <h2 class="modal-title" style="margin-bottom:6px">${esc(p.name)}</h2>
            <p class="modal-desc" style="font-size:15px">${esc(p.bio)}</p>
          </div>
        </div>
        <div class="metrics-grid" style="margin-top:14px">
          ${p.stats.map((s) => `<div class="metric-card"><div class="metric-val">${esc(s.value)}</div><div class="metric-lbl">${esc(s.label)}</div></div>`).join('')}
        </div>
        <div class="tag-row" style="margin-top:14px">
          <a class="link-btn" href="${esc(p.cvUrl)}" target="_blank" rel="noreferrer">DOWNLOAD CV [PDF] ↗</a>
          <a class="link-btn" href="${esc(p.socials.github)}" target="_blank" rel="noreferrer">GITHUB ↗</a>
          <a class="link-btn" href="${esc(p.socials.linkedin)}" target="_blank" rel="noreferrer">LINKEDIN ↗</a>
          <a class="link-btn" href="mailto:${esc(p.email)}">EMAIL ↗</a>
        </div>
      </div>

      <div class="pf-section" id="pf-skills">
        <h3 class="pf-heading">SUPERPOWERS // ${this.data.skills.length} SKILLS</h3>
        <div class="cards-grid">
          ${this.data.skills
            .map(
              (sk) => `<div class="info-card" style="border-color:${sk.accent}66"><div class="card-kicker" style="color:${sk.accent}">${esc(sk.category)}</div><div class="card-title">${esc(sk.name)}</div></div>`
            )
            .join('')}
        </div>
      </div>

      <div class="pf-section" id="pf-projects">
        <h3 class="pf-heading">MASTERPIECES // ${this.data.projects.length} PROJECTS</h3>
        <div class="cards-grid cards-2">
          ${this.data.projects
            .map(
              (proj) => `<div class="info-card" style="border-color:${proj.accent}55">
                <div class="card-kicker" style="color:${proj.accent}">${esc(proj.code)} // ${esc(proj.category)}${proj.badge ? ` · ${esc(proj.badge)}` : ''}</div>
                <div class="card-title">${esc(proj.title)}</div>
                <p class="card-desc">${esc(proj.summary)}</p>
                ${proj.liveUrl ? `<a class="inline-link" href="${esc(proj.liveUrl)}" target="_blank" rel="noreferrer">OPEN LIVE SITE ↗</a>` : ''}
              </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="pf-section" id="pf-exp">
        <h3 class="pf-heading">CAREER LOG // EXPERIENCE &amp; EDUCATION</h3>
        <div class="timeline-grid">
          ${this.data.experience
            .map(
              (ex) => `<div class="info-card" style="border-left:3px solid ${ex.accent}">
                <div class="card-kicker" style="color:${ex.accent}">${esc(ex.period)}</div>
                <div class="card-title">${esc(ex.role)} — ${esc(ex.company)}</div>
                <p class="card-desc">${esc(ex.points[0] ?? '')}</p>
              </div>`
            )
            .join('')}
        </div>
        <div class="cards-grid cards-3" style="margin-top:10px">
          ${this.data.education
            .map(
              (ed) => `<div class="info-card"><div class="card-kicker">${esc(ed.period)}</div><div class="card-title" style="font-size:14px">${esc(ed.degree)}</div><p class="card-desc">${esc(ed.institution)} · ${esc(ed.location)}</p></div>`
            )
            .join('')}
        </div>
      </div>

      <div class="pf-section" id="pf-certs">
        <h3 class="pf-heading">CERTIFICATES // ${this.data.certificates.length} VERIFIED</h3>
        <div class="cards-grid cards-2">
          ${this.data.certificates
            .map(
              (c) => `<div class="info-card" style="border-color:${c.accent}77">
                <div class="card-kicker" style="color:${c.accent}">${esc(c.code)} // ${esc(c.date)}</div>
                <div class="card-title">${esc(c.title)}</div>
                <p class="card-desc"><strong>${esc(c.issuer)}</strong>${c.note ? ` — ${esc(c.note)}` : ''}</p>
              </div>`
            )
            .join('')}
        </div>
      </div>

      <div class="pf-section" id="pf-contact">
        <h3 class="pf-heading">DIRECT UPLINK // CONTACT</h3>
        <div class="tag-row">
          <a class="link-btn" href="mailto:${esc(p.email)}">${esc(p.email)}</a>
          <a class="link-btn" href="tel:${esc(p.whatsapp)}">${esc(p.phone)}</a>
          <a class="link-btn" href="${esc(p.cvUrl)}" target="_blank" rel="noreferrer">DOWNLOAD CV ↗</a>
          <a class="link-btn" href="${esc(p.socials.github)}" target="_blank" rel="noreferrer">GITHUB ↗</a>
          <a class="link-btn" href="${esc(p.socials.linkedin)}" target="_blank" rel="noreferrer">LINKEDIN ↗</a>
          <a class="link-btn" href="${esc(p.socials.instagram)}" target="_blank" rel="noreferrer">INSTAGRAM ↗</a>
        </div>
      </div>
    `;
  }

  private mount(): void {
    this.root.innerHTML = `
      <div class="vignette"></div>

      <!-- TITLE SCREEN -->
      <section class="title-screen" id="title-screen">
        <div class="title-badge">${esc(this.data.profile.brand)} &nbsp;•&nbsp; FREE-DRIVE PHYSICS CIRCUIT</div>
        <h1 class="title-name">ASHIF <span>SAHEER</span></h1>
        <p class="title-role">${esc(this.data.profile.headline)}</p>

        <div class="vehicle-picker">
          <button class="veh-pill active" data-veh="car">INTERCEPTOR-X [CAR]</button>
          <button class="veh-pill" data-veh="drone">AMY-DRONE [DRONE]</button>
        </div>

        <div class="title-actions">
          <button class="btn btn-primary" id="btn-start">START DRIVE [SPACE]</button>
          <button class="btn" id="btn-read-easy">READ PORTFOLIO</button>
          <button class="btn" id="btn-open-index">MENU</button>
        </div>

        <div class="title-meta">
          <span><b>W</b> GAS</span>
          <span><b>S</b> BRAKE / REV</span>
          <span><b>A/D</b> STEER</span>
          <span><b>SPACE</b> DRIFT</span>
          <span><b>MOBILE</b> TOUCH + GYRO</span>
          <span class="live-chip">REAL DATA · ASHIF.DEV</span>
        </div>
      </section>

      <!-- ACTIVE FREE-DRIVE HUD -->
      <div class="hud-layer ${this.isTouchDevice ? 'touch-mode' : ''}" id="hud-layer">
        <header class="runner-top-bar">
          <div class="runner-stats-left">
            <div class="stat-box"><span class="stat-lbl">SCORE</span><span class="stat-val" id="hud-score">0</span></div>
            <div class="stat-box hide-sm"><span class="stat-lbl">BEST</span><span class="stat-val accent-amb" id="hud-best">0</span></div>
            <div class="stat-box"><span class="stat-lbl">DRIFT</span><span class="stat-val accent-mag" id="hud-drift">0</span></div>
          </div>

          <div class="turn-hint-wrap">
            <div class="drift-badge" id="state-badge">PARKED</div>
          </div>

          <div class="hud-telemetry">
            <span id="hud-fps" class="hide-sm">60 FPS</span>
            <button id="hud-home" title="Go Home">HOME</button>
            <button id="hud-read" title="Easy Read Portfolio">READ</button>
            <button id="hud-cam" class="hide-sm">CAM [V]</button>
            <button id="hud-veh" class="hide-sm">CAR [C]</button>
            <button id="hud-gyro" class="gyro-pill">GYRO: OFF</button>
            <button id="hud-audio" class="hide-sm">SFX</button>
            <button id="hud-pause">MENU</button>
          </div>
        </header>

        <div class="minimap-wrap hide-sm">
          <canvas id="minimap" width="128" height="128"></canvas>
        </div>

        <div class="speed-cluster">
          <div class="speed-top-row">
            <div>
              <div class="speed-num" id="hud-speed">0</div>
              <div class="speed-unit">KM/H</div>
            </div>
            <div class="gear-box" id="hud-gear">N</div>
          </div>
          <div class="nitro-row">
            <span class="nitro-lbl">RPM</span>
            <div class="nitro-bar"><div class="rpm-fill" id="rpm-fill"></div></div>
          </div>
          <div class="nitro-row">
            <span class="nitro-lbl">NITRO</span>
            <div class="nitro-bar"><div class="nitro-fill" id="nitro-fill"></div></div>
          </div>
          <div class="shields-row" id="shields-row"></div>
        </div>

        <!-- NON-BLOCKING BILLBOARD CALLOUT -->
        <div class="billboard-card" id="billboard-card"></div>

        <div class="toast-pop" id="achievement-toast"></div>

        <!-- MOBILE MULTI-TOUCH DRIVING CONTROLS -->
        <div class="touch-controls" id="touch-controls">
          <div class="touch-left" id="touch-steer">
            <button class="touch-btn" data-tc="left" aria-label="Steer Left">◄</button>
            <button class="touch-btn" data-tc="right" aria-label="Steer Right">►</button>
          </div>
          <div class="touch-right">
            <div class="touch-sub-row">
              <button class="touch-btn touch-sm accent-amb-btn" data-tc="nitro">NITRO</button>
              <button class="touch-btn touch-sm accent-mag-btn" data-tc="drift">DRIFT</button>
            </div>
            <div class="touch-sub-row">
              <button class="touch-btn touch-pedal brake-btn" data-tc="brake">BRK<br/><small>REV</small></button>
              <button class="touch-btn touch-pedal gas-btn" data-tc="gas">GAS</button>
            </div>
          </div>
        </div>

        <div class="hud-controls-mini hide-sm">
          <b>W</b> Gas · <b>S</b> Brake/Rev · <b>A/D</b> Steer · <b>SPACE</b> Drift · <b>SHIFT</b> Nitro · <b>E</b> Read · <b>V</b> Cam · <b>C</b> Car/Drone
        </div>
      </div>

      <!-- SMART LANDSCAPE ROTATE PROMPT (Only shown on mobile portrait during driving!) -->
      <div class="rotate-overlay hidden" id="rotate-overlay">
        <div class="rotate-card">
          <div class="rotate-phone-icon">📱</div>
          <h2 class="modal-title" style="font-size:22px;margin-top:10px">ROTATE TO LANDSCAPE</h2>
          <p class="modal-desc" style="font-size:15px;margin-top:8px">
            Rotate your phone sideways for smooth wide-screen driving &amp; touch/gyro controls.
          </p>
          <div class="title-actions" style="justify-content:center;margin-top:18px">
            <button class="btn btn-primary" id="btn-play-anyway">PLAY ANYWAY</button>
            <button class="btn" id="btn-rotate-read">READ PORTFOLIO</button>
          </div>
        </div>
      </div>

      <!-- EASY FULL-PAGE PORTFOLIO READER (Works great in Portrait & Landscape!) -->
      <div class="overlay-backdrop hidden" id="portfolio-overlay">
        <div class="modal-panel pf-modal">
          <div class="modal-header pf-sticky-head">
            <div>
              <div class="modal-kicker">ASHIF.DEV // EASY READ MODE</div>
              <h2 class="modal-title" style="font-size:22px">FULL PORTFOLIO</h2>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="modal-close" id="pf-drive">DRIVE GAME</button>
              <button class="modal-close" id="pf-home">HOME</button>
            </div>
          </div>
          <div class="pf-nav-pills">
            <a href="#pf-top">PROFILE</a>
            <a href="#pf-skills">SKILLS</a>
            <a href="#pf-projects">PROJECTS</a>
            <a href="#pf-exp">CAREER</a>
            <a href="#pf-certs">CERTS</a>
            <a href="#pf-contact">CONTACT</a>
          </div>
          <div class="pf-body">${this.renderFullPortfolioSections()}</div>
        </div>
      </div>

      <!-- GAME OVER -->
      <div class="overlay-backdrop hidden" id="gameover-overlay">
        <div class="modal-panel gameover-panel">
          <div class="modal-kicker" style="color:var(--magenta)">SHIELD INTEGRITY DEPLETED</div>
          <h2 class="gameover-title">GAME OVER</h2>
          <div class="metrics-grid" id="go-metrics"></div>
          <div class="title-actions" style="justify-content:center;margin-top:22px">
            <button class="btn btn-primary" id="btn-retry">RETRY DRIVE [R]</button>
            <button class="btn" id="btn-go-read">READ PORTFOLIO</button>
            <button class="btn" id="btn-go-home">HOME</button>
          </div>
        </div>
      </div>

      <!-- PAUSE / INDEX / SETTINGS -->
      <div class="overlay-backdrop hidden" id="pause-overlay">
        <div class="modal-panel">
          <div class="modal-header">
            <div>
              <div class="modal-kicker">ASHIF.DEV // FREE-DRIVE CONTROL</div>
              <h2 class="modal-title">MENU &amp; BILLBOARD INDEX</h2>
            </div>
            <div style="display:flex;gap:8px;flex-wrap:wrap">
              <button class="modal-close" id="btn-menu-home">HOME</button>
              <button class="modal-close" id="btn-resume">RESUME [ESC]</button>
            </div>
          </div>

          <div class="menu-grid">
            <div class="menu-section">
              <h3>DRIVE / READ BILLBOARDS</h3>
              <div class="menu-list">
                <button class="menu-item" id="btn-menu-easyread" style="border-color:var(--emerald);color:var(--emerald)"><span>EASY READ ALL PORTFOLIO</span><span>☰</span></button>
                ${this.data.checkpoints
                  .map(
                    (cp) =>
                      `<div style="display:flex;gap:4px">
                        <button class="menu-item" data-jump="${cp.id}" style="flex:1"><span>${esc(cp.title)}</span><span style="color:${cp.accent};font-family:var(--font-mono);font-size:11px">[${cp.index + 1}]</span></button>
                        <button class="quality-btn" data-tp="${cp.id}" style="flex:0 0 46px;padding:4px">GO</button>
                      </div>`
                  )
                  .join('')}
              </div>
            </div>

            <div class="menu-section">
              <h3>VEHICLE &amp; CONTROLS</h3>
              <div class="menu-list">
                <button class="menu-item" data-veh="car"><span>INTERCEPTOR-X Car</span><span style="color:var(--cyan)">DRIVE</span></button>
                <button class="menu-item" data-veh="drone"><span>AMY-DRONE Quad</span><span style="color:var(--magenta)">FLY</span></button>
                <button class="menu-item" id="btn-menu-gyro"><span>Gyro Steering (Mobile)</span><span id="gyro-lbl" style="color:var(--amber)">OFF</span></button>
                <button class="menu-item" id="btn-gyro-cal" style="font-size:12px"><span>Recalibrate Gyro Center</span><span style="color:var(--cyan)">◎</span></button>
                <button class="menu-item" id="btn-restart"><span>Reset To Start</span><span style="color:var(--amber)">↻</span></button>
                <button class="menu-item" id="btn-title"><span>Go Home / Title</span><span>⌂</span></button>
              </div>
            </div>

            <div class="menu-section">
              <h3>GRAPHICS &amp; LUT GRADE</h3>
              <div class="grade-grid" style="margin-bottom:4px">
                <button class="quality-btn active" data-q="auto">AUTO</button>
                <button class="quality-btn" data-q="performance">LOW</button>
                <button class="quality-btn" data-q="balanced">MED</button>
                <button class="quality-btn" data-q="high">HIGH</button>
              </div>
              <div id="quality-resolved-lbl" style="font-family:var(--font-mono);font-size:9.5px;color:var(--text-muted);margin-bottom:6px">ACTIVE: AUTO</div>
              <div class="grade-grid">
                <button class="quality-btn active" data-grade="neo-noir">NOIR</button>
                <button class="quality-btn" data-grade="blade-runner">BLADE</button>
                <button class="quality-btn" data-grade="matrix">MATRIX</button>
                <button class="quality-btn" data-grade="clean">CLEAN</button>
              </div>
              <div class="menu-list" style="margin-top:8px">
                <button class="menu-item" id="btn-rain"><span>Rain Effect</span><span id="rain-lbl" style="color:var(--emerald)">ON</span></button>
                <button class="menu-item" id="btn-audio"><span>Audio Synth</span><span id="audio-lbl" style="color:var(--emerald)">ON</span></button>
              </div>
              <label class="vol-label">
                <span>MASTER VOLUME <b id="vol-pct">34%</b></span>
                <input type="range" id="vol-slider" min="0" max="100" step="2" value="34" />
              </label>
            </div>
          </div>
        </div>
      </div>

      <!-- BILLBOARD READER -->
      <div class="overlay-backdrop hidden" id="cp-overlay">
        <div class="modal-panel cp-modal" id="cp-panel"></div>
      </div>
    `;

    this.titleEl = this.root.querySelector('#title-screen')!;
    this.hudEl = this.root.querySelector('#hud-layer')!;
    this.pauseEl = this.root.querySelector('#pause-overlay')!;
    this.cpOverlayEl = this.root.querySelector('#cp-overlay')!;
    this.cpPanelEl = this.root.querySelector('#cp-panel')!;
    this.portfolioEl = this.root.querySelector('#portfolio-overlay')!;
    this.rotateEl = this.root.querySelector('#rotate-overlay')!;
    this.gameOverEl = this.root.querySelector('#gameover-overlay')!;
    this.billboardCardEl = this.root.querySelector('#billboard-card')!;
    this.toastEl = this.root.querySelector('#achievement-toast')!;
    this.stateBadgeEl = this.root.querySelector('#state-badge')!;
    this.speedEl = this.root.querySelector('#hud-speed')!;
    this.gearEl = this.root.querySelector('#hud-gear')!;
    this.rpmFillEl = this.root.querySelector('#rpm-fill')!;
    this.nitroFillEl = this.root.querySelector('#nitro-fill')!;
    this.shieldsEl = this.root.querySelector('#shields-row')!;
    this.scoreEl = this.root.querySelector('#hud-score')!;
    this.bestEl = this.root.querySelector('#hud-best')!;
    this.driftEl = this.root.querySelector('#hud-drift')!;
    this.fpsEl = this.root.querySelector('#hud-fps')!;
    this.audioBtn = this.root.querySelector('#hud-audio')!;
    this.vehBtn = this.root.querySelector('#hud-veh')!;
    this.camBtn = this.root.querySelector('#hud-cam')!;
    this.gyroBtn = this.root.querySelector('#hud-gyro')!;
    this.touchSteerEl = this.root.querySelector('#touch-steer')!;
    this.minimapCanvas = this.root.querySelector('#minimap')!;
    this.minimapCtx = this.minimapCanvas.getContext('2d')!;

    // Actions & Navigation
    this.root.querySelector('#btn-start')!.addEventListener('click', () => {
      this.dismissRotate = false;
      this.ctrl.startRun();
    });
    this.root.querySelector('#btn-read-easy')!.addEventListener('click', () => this.ctrl.openFullPortfolio());
    this.root.querySelector('#btn-menu-easyread')!.addEventListener('click', () => this.ctrl.openFullPortfolio());
    this.root.querySelector('#hud-read')!.addEventListener('click', () => this.ctrl.openFullPortfolio());
    this.root.querySelector('#btn-go-read')!.addEventListener('click', () => this.ctrl.openFullPortfolio());
    this.root.querySelector('#btn-rotate-read')!.addEventListener('click', () => this.ctrl.openFullPortfolio());
    this.root.querySelector('#btn-play-anyway')!.addEventListener('click', () => {
      this.dismissRotate = true;
      this.updateRotateOverlay(this.lastMode);
    });

    this.root.querySelector('#pf-drive')!.addEventListener('click', () => {
      this.dismissRotate = false;
      this.ctrl.startRun();
    });
    this.root.querySelector('#pf-home')!.addEventListener('click', () => this.ctrl.goHome());
    this.root.querySelector('#hud-home')!.addEventListener('click', () => this.ctrl.goHome());
    this.root.querySelector('#btn-menu-home')!.addEventListener('click', () => this.ctrl.goHome());
    this.root.querySelector('#btn-go-home')!.addEventListener('click', () => this.ctrl.goHome());
    this.root.querySelector('#btn-title')!.addEventListener('click', () => this.ctrl.goHome());

    this.root.querySelector('#btn-retry')!.addEventListener('click', () => this.ctrl.restartRun());
    this.root.querySelector('#btn-open-index')!.addEventListener('click', () => this.ctrl.setMode('paused'));
    this.root.querySelector('#btn-resume')!.addEventListener('click', () => this.ctrl.setMode('running'));
    this.root.querySelector('#hud-pause')!.addEventListener('click', () => this.ctrl.setMode('paused'));
    this.root.querySelector('#hud-audio')!.addEventListener('click', () => this.ctrl.toggleAudio());
    this.root.querySelector('#hud-veh')!.addEventListener('click', () => this.ctrl.toggleVehicle());
    this.root.querySelector('#hud-cam')!.addEventListener('click', () => this.ctrl.cycleCamera());
    this.root.querySelector('#hud-gyro')!.addEventListener('click', () => void this.ctrl.toggleGyro());
    this.root.querySelector('#btn-menu-gyro')!.addEventListener('click', () => void this.ctrl.toggleGyro());
    this.root.querySelector('#btn-gyro-cal')!.addEventListener('click', () => {
      this.ctrl.recalibrateGyro();
      this.showToast({ title: 'GYRO CALIBRATED', subtitle: 'Current tilt set as neutral straight', accent: '#00f0ff' });
    });
    this.root.querySelector('#vol-slider')!.addEventListener('input', (e) => {
      const pct = Number((e.target as HTMLInputElement).value);
      this.ctrl.setVolume(pct / 100);
    });
    this.root.querySelector('#btn-restart')!.addEventListener('click', () => this.ctrl.restartRun());
    this.root.querySelector('#btn-rain')!.addEventListener('click', () => this.ctrl.toggleRain());
    this.root.querySelector('#btn-audio')!.addEventListener('click', () => this.ctrl.toggleAudio());
    this.billboardCardEl.addEventListener('click', () => this.ctrl.readActiveBillboard());

    this.root.querySelectorAll<HTMLButtonElement>('[data-veh]').forEach((b) =>
      b.addEventListener('click', () => this.ctrl.setVehicle(b.dataset.veh as 'car' | 'drone'))
    );
    this.root.querySelectorAll<HTMLButtonElement>('[data-jump]').forEach((b) =>
      b.addEventListener('click', () => this.ctrl.openCheckpoint(b.dataset.jump!))
    );
    this.root.querySelectorAll<HTMLButtonElement>('[data-tp]').forEach((b) =>
      b.addEventListener('click', () => this.ctrl.teleportToBillboard(b.dataset.tp!))
    );
    this.root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) =>
      b.addEventListener('click', () => this.ctrl.applyQuality(b.dataset.q as QualityPreset))
    );
    this.root.querySelectorAll<HTMLButtonElement>('[data-grade]').forEach((b) =>
      b.addEventListener('click', () => this.ctrl.setColorGrade(b.dataset.grade as ColorGradePreset))
    );

    // Multi-touch virtual driving controls (pointer events support simultaneous steer + gas + nitro!)
    this.root.querySelectorAll<HTMLButtonElement>('[data-tc]').forEach((btn) => {
      const ctrlKey = btn.dataset.tc as 'gas' | 'brake' | 'left' | 'right' | 'drift' | 'nitro';
      const down = (e: Event) => {
        e.preventDefault();
        btn.classList.add('pressed');
        this.ctrl.setTouchInput(ctrlKey, true);
      };
      const up = () => {
        btn.classList.remove('pressed');
        this.ctrl.setTouchInput(ctrlKey, false);
      };
      btn.addEventListener('pointerdown', down);
      btn.addEventListener('pointerup', up);
      btn.addEventListener('pointercancel', up);
      btn.addEventListener('pointerleave', up);
    });
  }

  private updateRotateOverlay(mode: HudSnapshot['mode']): void {
    const isPortrait = window.innerHeight > window.innerWidth;
    const isCompactScreen = window.innerWidth <= 920;
    const needRotate = mode === 'running' && isPortrait && isCompactScreen && !this.dismissRotate;
    this.rotateEl.classList.toggle('hidden', !needRotate);
  }

  private drawMinimap(px: number, pz: number, yaw: number): void {
    const ctx = this.minimapCtx;
    const w = 128;
    const h = 128;
    ctx.clearRect(0, 0, w, h);

    const mapX = (x: number) => ((x + 320) / 530) * (w - 18) + 9;
    const mapY = (z: number) => ((z + 320) / 610) * (h - 18) + 9;

    ctx.strokeStyle = 'rgba(0, 240, 255, 0.55)';
    ctx.lineWidth = 3;
    ctx.beginPath();
    this.ctrl.minimapTrack.forEach((pt, i) => {
      if (i === 0) ctx.moveTo(mapX(pt.x), mapY(pt.z));
      else ctx.lineTo(mapX(pt.x), mapY(pt.z));
    });
    ctx.closePath();
    ctx.stroke();

    for (const bb of this.ctrl.minimapBillboards) {
      ctx.fillStyle = bb.accent;
      ctx.beginPath();
      ctx.arc(mapX(bb.x), mapY(bb.z), 3.6, 0, Math.PI * 2);
      ctx.fill();
    }

    ctx.save();
    ctx.translate(mapX(px), mapY(pz));
    ctx.rotate(-yaw);
    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.moveTo(0, -6);
    ctx.lineTo(4.2, 5);
    ctx.lineTo(-4.2, 5);
    ctx.closePath();
    ctx.fill();
    ctx.restore();
  }

  public showToast(toast: AchievementToast): void {
    window.clearTimeout(this.toastTimer);
    this.toastEl.style.borderColor = toast.accent;
    this.toastEl.innerHTML = `
      <div class="toast-title" style="color:${toast.accent}">${esc(toast.title)}</div>
      <div class="toast-sub">${esc(toast.subtitle)}</div>
    `;
    this.toastEl.classList.add('visible');
    this.toastTimer = window.setTimeout(() => this.toastEl.classList.remove('visible'), 1900);
  }

  public update(snap: HudSnapshot): void {
    this.lastMode = snap.mode;
    this.titleEl.classList.toggle('hidden', snap.mode !== 'title');
    this.hudEl.classList.toggle('visible', snap.mode === 'running');
    this.pauseEl.classList.toggle('hidden', snap.mode !== 'paused');
    this.cpOverlayEl.classList.toggle('hidden', snap.mode !== 'reading');
    this.portfolioEl.classList.toggle('hidden', snap.mode !== 'portfolio');
    this.gameOverEl.classList.toggle('hidden', snap.mode !== 'gameover');

    this.updateRotateOverlay(snap.mode);

    this.scoreEl.textContent = snap.score.toLocaleString();
    this.bestEl.textContent = snap.bestScore.toLocaleString();
    this.driftEl.textContent = snap.driftPoints.toLocaleString();
    this.speedEl.textContent = String(snap.speedKmh);
    this.speedEl.classList.toggle('boost', snap.isBoosting);
    this.speedEl.classList.toggle('brake', snap.isBraking || snap.isReversing);
    this.gearEl.textContent = snap.gear;
    this.gearEl.classList.toggle('rev', snap.gear === 'R');
    this.rpmFillEl.style.width = `${snap.rpmPct}%`;
    this.nitroFillEl.style.width = `${snap.nitroPct}%`;
    this.fpsEl.textContent = `${snap.fps} FPS`;
    this.vehBtn.textContent = snap.vehicle === 'car' ? 'CAR [C]' : 'DRONE [C]';
    this.camBtn.textContent = `CAM:${snap.cameraPreset.toUpperCase()} [V]`;
    this.audioBtn.textContent = snap.audioEnabled ? 'SFX: ON' : 'SFX: OFF';
    this.gyroBtn.textContent = snap.gyroEnabled ? 'GYRO: ON' : 'GYRO: OFF';
    this.gyroBtn.classList.toggle('on', snap.gyroEnabled);
    this.touchSteerEl.style.opacity = snap.gyroEnabled ? '0.28' : '1';

    let shieldHtml = '<span class="nitro-lbl">SHIELD</span>';
    for (let i = 0; i < snap.maxShields; i++) {
      shieldHtml += `<span class="shield-pip ${i < snap.shields ? 'on' : ''}"></span>`;
    }
    this.shieldsEl.innerHTML = shieldHtml;

    let badgeText = '';
    if (snap.isSlowMo) badgeText = 'SLO-MO DRIFT';
    else if (snap.isDrifting) badgeText = 'DRIFTING!';
    else if (snap.isReversing) badgeText = 'REVERSE [R]';
    else if (snap.isBraking) badgeText = 'BRAKING';
    else if (snap.speedKmh < 2) badgeText = this.isTouchDevice ? 'STOPPED · HOLD GAS' : 'STOPPED · HOLD [W]';
    this.stateBadgeEl.textContent = badgeText;
    this.stateBadgeEl.classList.toggle('visible', badgeText.length > 0);

    if (snap.mode === 'running') {
      this.drawMinimap(snap.playerX, snap.playerZ, snap.playerYaw);
    }

    if (snap.activeBillboard && snap.mode === 'running') {
      const bb = snap.activeBillboard;
      this.billboardCardEl.style.borderColor = bb.accent;
      this.billboardCardEl.innerHTML = `
        <div class="bb-kicker" style="color:${bb.accent}">${esc(bb.meta.code)} // ${esc(bb.meta.subtitle)}</div>
        <div class="bb-title">${esc(bb.meta.title)}</div>
        <ul class="bb-list">${bb.bullets.slice(0, 3).map((b) => `<li>${esc(b)}</li>`).join('')}</ul>
        <div class="bb-cta"><span>${this.isTouchDevice ? 'TAP' : '[E]'}</span> READ FULL BILLBOARD</div>
      `;
      this.billboardCardEl.classList.add('visible');
    } else {
      this.billboardCardEl.classList.remove('visible');
    }

    if (snap.mode === 'gameover') {
      this.root.querySelector('#go-metrics')!.innerHTML = `
        <div class="metric-card"><div class="metric-val">${snap.score.toLocaleString()}</div><div class="metric-lbl">FINAL SCORE</div></div>
        <div class="metric-card"><div class="metric-val" style="color:var(--amber)">${snap.bestScore.toLocaleString()}</div><div class="metric-lbl">BEST SCORE</div></div>
        <div class="metric-card"><div class="metric-val" style="color:var(--magenta)">${snap.driftPoints.toLocaleString()}</div><div class="metric-lbl">DRIFT PTS</div></div>
        <div class="metric-card"><div class="metric-val" style="color:var(--emerald)">${snap.seenBillboards.length}/${this.data.checkpoints.length}</div><div class="metric-lbl">BILLBOARDS</div></div>
      `;
    }

    const rainLbl = this.root.querySelector('#rain-lbl');
    if (rainLbl) rainLbl.textContent = snap.rainEnabled ? 'ON' : 'OFF';
    const audioLbl = this.root.querySelector('#audio-lbl');
    if (audioLbl) audioLbl.textContent = snap.audioEnabled ? 'ON' : 'OFF';
    const gyroLbl = this.root.querySelector('#gyro-lbl');
    if (gyroLbl) gyroLbl.textContent = snap.gyroEnabled ? 'ON' : 'OFF';
    const qLbl = this.root.querySelector('#quality-resolved-lbl');
    if (qLbl) {
      const label = snap.resolvedQuality === 'performance' ? 'LOW' : snap.resolvedQuality === 'balanced' ? 'MEDIUM' : 'HIGH';
      qLbl.textContent = snap.quality === 'auto' ? `ACTIVE: AUTO (${label})` : `ACTIVE: ${label}`;
    }
    const volPct = this.root.querySelector('#vol-pct');
    if (volPct) volPct.textContent = `${Math.round(snap.volume * 100)}%`;

    this.root.querySelectorAll<HTMLButtonElement>('[data-veh]').forEach((b) => b.classList.toggle('active', b.dataset.veh === snap.vehicle));
    this.root.querySelectorAll<HTMLButtonElement>('[data-q]').forEach((b) => b.classList.toggle('active', b.dataset.q === snap.quality));
    this.root.querySelectorAll<HTMLButtonElement>('[data-grade]').forEach((b) => b.classList.toggle('active', b.dataset.grade === snap.colorGrade));
  }

  public showBillboardReader(cp: CheckpointMeta): void {
    let bodyHtml = '';
    const p = this.data.profile;
    if (cp.id === 'identity') {
      bodyHtml = `
        <div class="id-layout">
          <img class="id-photo" src="${esc(p.photoUrl)}" alt="${esc(p.name)}" />
          <div>
            <p class="modal-desc" style="color:var(--cyan);font-weight:700">${esc(p.role)} · ${esc(p.location)}</p>
            <p class="modal-desc" style="margin-top:8px">${esc(p.bio)}</p>
          </div>
        </div>
        <div class="metrics-grid">${p.stats.map((s) => `<div class="metric-card"><div class="metric-val">${esc(s.value)}</div><div class="metric-lbl">${esc(s.label)}</div></div>`).join('')}</div>
        <div class="tag-row">
          <a class="link-btn" href="${esc(p.cvUrl)}" target="_blank" rel="noreferrer">DOWNLOAD CV [PDF] ↗</a>
          <a class="link-btn" href="${esc(p.socials.github)}" target="_blank" rel="noreferrer">GITHUB ↗</a>
          <a class="link-btn" href="${esc(p.socials.linkedin)}" target="_blank" rel="noreferrer">LINKEDIN ↗</a>
        </div>`;
    } else if (cp.id === 'skills') {
      bodyHtml = `<div class="cards-grid">${this.data.skills.map((sk) => `<div class="info-card" style="border-color:${sk.accent}66"><div class="card-kicker" style="color:${sk.accent}">${esc(sk.category)}</div><div class="card-title">${esc(sk.name)}</div></div>`).join('')}</div>`;
    } else if (cp.id === 'projects-a' || cp.id === 'projects-b') {
      const slice = cp.id === 'projects-a' ? this.data.projects.slice(0, 6) : this.data.projects.slice(6, 12);
      bodyHtml = `<div class="cards-grid cards-2">${slice.map((proj) => `<div class="info-card" style="border-color:${proj.accent}55"><div class="card-kicker" style="color:${proj.accent}">${esc(proj.code)} // ${esc(proj.category)}</div><div class="card-title">${esc(proj.title)}</div><p class="card-desc">${esc(proj.summary)}</p>${proj.liveUrl ? `<a class="inline-link" href="${esc(proj.liveUrl)}" target="_blank" rel="noreferrer">OPEN LIVE SITE ↗</a>` : ''}</div>`).join('')}</div>`;
    } else if (cp.id === 'experience') {
      bodyHtml = `<div class="timeline-grid">${this.data.experience.map((ex) => `<div class="info-card" style="border-left:3px solid ${ex.accent}"><div class="card-kicker" style="color:${ex.accent}">${esc(ex.period)}</div><div class="card-title">${esc(ex.role)} — ${esc(ex.company)}</div><p class="card-desc">${esc(ex.points[0] ?? '')}</p></div>`).join('')}</div>
        <div class="cards-grid cards-3">${this.data.education.map((ed) => `<div class="info-card"><div class="card-kicker">${esc(ed.period)}</div><div class="card-title" style="font-size:14px">${esc(ed.degree)}</div><p class="card-desc">${esc(ed.institution)}</p></div>`).join('')}</div>`;
    } else {
      bodyHtml = `<div class="cards-grid cards-2">${this.data.certificates.map((c) => `<div class="info-card" style="border-color:${c.accent}77"><div class="card-kicker" style="color:${c.accent}">${esc(c.code)} // ${esc(c.date)}</div><div class="card-title">${esc(c.title)}</div><p class="card-desc"><strong>${esc(c.issuer)}</strong>${c.note ? ` — ${esc(c.note)}` : ''}</p></div>`).join('')}</div>
        <div class="tag-row">
          <a class="link-btn" href="mailto:${esc(p.email)}">${esc(p.email)}</a>
          <a class="link-btn" href="tel:${esc(p.whatsapp)}">${esc(p.phone)}</a>
          <a class="link-btn" href="${esc(p.cvUrl)}" target="_blank" rel="noreferrer">DOWNLOAD CV ↗</a>
          <a class="link-btn" href="${esc(p.socials.github)}" target="_blank" rel="noreferrer">GITHUB ↗</a>
          <a class="link-btn" href="${esc(p.socials.linkedin)}" target="_blank" rel="noreferrer">LINKEDIN ↗</a>
          <a class="link-btn" href="${esc(p.socials.instagram)}" target="_blank" rel="noreferrer">INSTAGRAM ↗</a>
        </div>`;
    }

    this.cpPanelEl.innerHTML = `
      <div class="modal-header">
        <div>
          <div class="modal-kicker" style="color:${cp.accent}">${esc(cp.code)} // BILLBOARD READER</div>
          <h2 class="modal-title">${esc(cp.title)}</h2>
        </div>
        <div style="display:flex;gap:8px;flex-wrap:wrap">
          <button class="modal-close" id="cp-home">HOME</button>
          <button class="modal-close" id="cp-resume">BACK TO CAR</button>
        </div>
      </div>
      <div class="modal-body">${bodyHtml}</div>
    `;
    this.cpPanelEl.querySelector('#cp-resume')!.addEventListener('click', () => this.ctrl.resumeFromRead());
    this.cpPanelEl.querySelector('#cp-home')!.addEventListener('click', () => this.ctrl.goHome());
  }
}
