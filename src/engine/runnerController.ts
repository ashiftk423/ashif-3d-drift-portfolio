import * as THREE from 'three';
import { EffectComposer } from 'three/examples/jsm/postprocessing/EffectComposer.js';
import { RenderPass } from 'three/examples/jsm/postprocessing/RenderPass.js';
import { UnrealBloomPass } from 'three/examples/jsm/postprocessing/UnrealBloomPass.js';
import { OutputPass } from 'three/examples/jsm/postprocessing/OutputPass.js';
import { ShaderPass } from 'three/examples/jsm/postprocessing/ShaderPass.js';
import type { CheckpointMeta, PortfolioData, VehicleType } from '../data/types';
import { RunnerAudio } from './audio';
import { DevPerfMonitor } from './perfMonitor';
import {
  COLOR_GRADE_PRESETS,
  ColorGradeShader,
  createRainWaterOverlayMaterial,
  createVolumetricBeamMaterial,
  type ColorGradePreset,
} from './shaders';
import {
  createBrushedMetalPBR,
  createBuildingWindowTexture,
  createContactShadowTexture,
  createCornerBillboardTexture,
  createNeonSignTexture,
  createNightSkyTexture,
  createSoftParticleTexture,
  createWetConcreteMaps,
} from './textures';
import { buildCyberCar, buildReconDrone, type VehicleRig } from './vehicles';

export type GameMode = 'title' | 'running' | 'reading' | 'portfolio' | 'paused' | 'gameover';
export type QualityPreset = 'auto' | 'high' | 'balanced' | 'performance';
export type ResolvedQuality = 'high' | 'balanced' | 'performance';
export type CameraPreset = 'chase' | 'drift' | 'showroom';

export interface ActiveBillboardBanner {
  meta: CheckpointMeta;
  bullets: string[];
  accent: string;
}

export interface MinimapPoint {
  x: number;
  z: number;
}

export interface HudSnapshot {
  mode: GameMode;
  fps: number;
  speedKmh: number;
  signedSpeedMs: number;
  gear: string; // 'R' | 'N' | '1'..'6'
  rpmPct: number; // 0-100
  distanceM: number;
  score: number;
  bestScore: number;
  driftPoints: number;
  isDrifting: boolean;
  isSlowMo: boolean;
  isBraking: boolean;
  isReversing: boolean;
  isBoosting: boolean;
  nitroPct: number;
  shields: number;
  maxShields: number;
  combo: number;
  seenBillboards: number[];
  activeBillboard: ActiveBillboardBanner | null;
  vehicle: VehicleType;
  cameraPreset: CameraPreset;
  playerX: number;
  playerZ: number;
  playerYaw: number;
  gyroEnabled: boolean;
  gyroSupported: boolean;
  audioEnabled: boolean;
  volume: number;
  rainEnabled: boolean;
  quality: QualityPreset;
  resolvedQuality: ResolvedQuality;
  colorGrade: ColorGradePreset;
}

export interface AchievementToast {
  title: string;
  subtitle: string;
  accent: string;
}

interface TrackSample {
  pos: THREE.Vector3;
  tangent: THREE.Vector3;
  right: THREE.Vector3;
  curvature: number;
}

interface ObstacleEntity {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  hit: boolean;
}

interface OrbEntity {
  mesh: THREE.Group;
  pos: THREE.Vector3;
  label: string;
  accent: string;
  collected: boolean;
}

interface BillboardEntity {
  meta: CheckpointMeta;
  roadPos: THREE.Vector3;
  bullets: string[];
  seen: boolean;
}

interface SmokeParticle {
  sprite: THREE.Sprite;
  vel: THREE.Vector3;
  life: number;
  maxLife: number;
  isSpark: boolean;
}

interface Callbacks {
  onHudUpdate: (snap: HudSnapshot) => void;
  onReadBillboard: (cp: CheckpointMeta) => void;
  onAchievement: (toast: AchievementToast) => void;
}

const ROAD_HALF_W = 8.4; // generous width for free driving, reversing, J-turns & donuts!
const CAR_HALF_W = 1.25;
const MAX_FWD_SPEED = 56; // ~238 km/h
const NITRO_MAX_SPEED = 78; // ~330 km/h!
const MAX_REV_SPEED = 20; // ~85 km/h reverse!
const ENGINE_ACCEL = 32;
const NITRO_ACCEL = 58;
const BRAKE_DECEL = 48;
const REV_ACCEL = 22;
const MAX_SHIELDS = 3;

export class RunnerController {
  private container: HTMLElement;
  private data: PortfolioData;
  private callbacks: Callbacks;
  public audio: RunnerAudio;

  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;
  private camera: THREE.PerspectiveCamera;
  private composer: EffectComposer;
  private bloomPass: UnrealBloomPass;
  private colorGradePass: ShaderPass;

  // Closed-loop sweeping circuit (used for road geometry & guardrail collision)
  private curve!: THREE.CatmullRomCurve3;
  private trackLength = 1200;
  private samples: TrackSample[] = [];
  private sampleCount = 420;
  public minimapTrack: MinimapPoint[] = [];
  public minimapBillboards: Array<{ x: number; z: number; accent: string; code: string; id: string }> = [];

  private mode: GameMode = 'title';
  private quality: QualityPreset = 'auto';
  private resolvedQuality: ResolvedQuality = 'balanced';
  private colorGrade: ColorGradePreset = 'neo-noir';
  private cameraPreset: CameraPreset = 'chase';
  private rainEnabled = true;
  private vehicleType: VehicleType = 'car';

  private perfMonitor!: DevPerfMonitor;
  private moonLight!: THREE.DirectionalLight;
  private envTex: THREE.Texture | null = null;
  private tabHidden = false;
  private physicsAccum = 0;
  private readonly FIXED_DT = 1 / 60;

  // Adaptive quality frame-time governor with hysteresis (never oscillates!)
  private frameTimeSum = 0;
  private frameTimeCount = 0;
  private lowPerfStreak = 0;
  private highPerfStreak = 0;
  private qualityCooldown = 4.0;

  // Reusable zero-allocation scratch objects for animation loop!
  private readonly _v1 = new THREE.Vector3();
  private readonly _v2 = new THREE.Vector3();
  private readonly _v3 = new THREE.Vector3();
  private readonly _v4 = new THREE.Vector3();
  private readonly _dummy = new THREE.Object3D();

  // Gyro calibration + smoothing state
  private gyroBaseline = 0;
  private gyroRawLast = 0;
  private gyroCalibrated = false;

  private carRig!: VehicleRig;
  private droneRig!: VehicleRig;
  private activeRig!: VehicleRig;
  private playerRoot = new THREE.Group();

  // FREE-DRIVE REAL PHYSICS STATE (zero auto-cruise!)
  private pos = new THREE.Vector3();
  private vel = new THREE.Vector3(); // world-space velocity vector!
  private heading = 0; // radians (0 = facing -Z)
  private steerAngle = 0; // smoothed front wheel steering (-1..+1)
  private vForward = 0;
  private jumpY = 0;
  private timeScale = 1.0;

  private totalDist = 0;
  private nitro = 100;
  private shields = MAX_SHIELDS;
  private invulnTimer = 0;
  private driftPoints = 0;
  private score = 0;
  private bestScore = 0;
  private combo = 0;
  private shakeTimer = 0;
  private nearestSampleIdx = 0;

  private seenBillboards = new Set<number>();
  private activeBillboard: ActiveBillboardBanner | null = null;
  private isDrifting = false;
  private isBraking = false;
  private isReversing = false;

  private keys = new Set<string>();
  // Virtual touch controls state (supports multi-touch steering + gas + nitro!)
  private touchControls = {
    gas: false,
    brake: false,
    left: false,
    right: false,
    drift: false,
    nitro: false,
  };
  private gyroEnabled = false;
  private gyroSteer = 0; // -1..+1 from phone tilt
  private gyroSupported = typeof window !== 'undefined' && 'DeviceOrientationEvent' in window;
  private onOrientationBound: (e: DeviceOrientationEvent) => void;
  private billboards: BillboardEntity[] = [];
  private obstacles: ObstacleEntity[] = [];
  private orbs: OrbEntity[] = [];
  private beamMats: THREE.ShaderMaterial[] = [];
  private waterMats: THREE.ShaderMaterial[] = [];
  private redBeaconMat!: THREE.MeshBasicMaterial;
  private rainGeo!: THREE.BufferGeometry;
  private rainLines!: THREE.LineSegments;
  private rainSpeed!: Float32Array;
  private speedLines!: THREE.LineSegments;

  // Persistent wet tire skid mark ring buffer
  private skidInst!: THREE.InstancedMesh;
  private skidCursor = 0;
  private skidMax = 360;
  private skidCooldown = 0;

  // Tire smoke + drift sparks pool
  private smokePool: SmokeParticle[] = [];
  private smokeCursor = 0;
  private softTex!: THREE.CanvasTexture;

  private rafId = 0;
  private clock = new THREE.Clock();
  private elapsed = 0;
  private fpsFrames = 0;
  private fpsAccum = 0;
  private currentFps = 60;
  private hudAccum = 0;
  private camPos = new THREE.Vector3();
  private camLook = new THREE.Vector3();

  private onResizeBound: () => void;
  private onKeyDownBound: (e: KeyboardEvent) => void;
  private onKeyUpBound: (e: KeyboardEvent) => void;
  private onVisibilityBound: () => void;
  private onTouchMoveBound: (e: TouchEvent) => void;

  constructor(container: HTMLElement, data: PortfolioData, callbacks: Callbacks) {
    this.container = container;
    this.data = data;
    this.callbacks = callbacks;
    this.audio = new RunnerAudio();
    this.bestScore = Number(localStorage.getItem('ashif_runner_best') || '0') || 0;

    const w = container.clientWidth || window.innerWidth;
    const h = container.clientHeight || window.innerHeight;

    this.scene = new THREE.Scene();
    this.scene.background = new THREE.Color('#040812');
    this.scene.fog = new THREE.FogExp2('#080d1d', 0.0054);

    this.camera = new THREE.PerspectiveCamera(64, w / h, 0.2, 540);

    this.renderer = new THREE.WebGLRenderer({
      antialias: true,
      powerPreference: 'high-performance',
    });
    this.renderer.setSize(w, h);
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio, 1.4));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.15;
    this.renderer.info.autoReset = false; // report full scene + post-FX calls accurately!
    container.appendChild(this.renderer.domElement);

    this.composer = new EffectComposer(this.renderer);
    this.composer.addPass(new RenderPass(this.scene, this.camera));
    this.bloomPass = new UnrealBloomPass(new THREE.Vector2(w, h), 0.34, 0.52, 0.96);
    this.composer.addPass(this.bloomPass);
    this.composer.addPass(new OutputPass());
    this.colorGradePass = new ShaderPass(ColorGradeShader);
    this.composer.addPass(this.colorGradePass);

    this.buildTrackSpline();
    this.buildWorld();
    this.perfMonitor = new DevPerfMonitor(this.renderer);
    this.setColorGrade('neo-noir');
    this.resolvedQuality = this.detectInitialQuality();
    this.applyResolvedQuality(this.resolvedQuality);
    this.placeAtStart();

    this.onResizeBound = () => this.handleResize();
    this.onKeyDownBound = (e) => this.handleKeyDown(e);
    this.onKeyUpBound = (e) => this.keys.delete(e.code);
    this.onOrientationBound = (e) => this.handleDeviceOrientation(e);
    this.onVisibilityBound = () => this.handleVisibilityChange();
    this.onTouchMoveBound = (e) => {
      if (this.mode === 'running') e.preventDefault();
    };
    window.addEventListener('resize', this.onResizeBound);
    window.addEventListener('keydown', this.onKeyDownBound);
    window.addEventListener('keyup', this.onKeyUpBound);
    window.addEventListener('deviceorientation', this.onOrientationBound);
    document.addEventListener('visibilitychange', this.onVisibilityBound);
    document.addEventListener('touchmove', this.onTouchMoveBound, { passive: false });

    this.emitHud();
    this.animate();
  }

  private detectInitialQuality(): ResolvedQuality {
    const pixels = window.innerWidth * window.innerHeight * Math.min(window.devicePixelRatio || 1, 2);
    const coarse = window.matchMedia('(pointer: coarse)').matches;
    let rendererHint = '';
    try {
      const gl = this.renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      rendererHint = dbg ? String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)).toLowerCase() : '';
    } catch {
      rendererHint = '';
    }
    const isSoftware = /swiftshader|llvmpipe|software/.test(rendererHint);
    const isDedicated = /nvidia|geforce|rtx|gtx|radeon rx|apple m[2-9]|apple m1 pro|apple m1 max/.test(rendererHint);
    if (isSoftware) return 'performance';
    if (isDedicated && !coarse) return 'high';
    if (coarse || pixels > 2600000) return 'balanced';
    return 'balanced';
  }

  private handleVisibilityChange(): void {
    this.tabHidden = document.hidden;
    this.audio.setTabHidden(this.tabHidden);
    if (!this.tabHidden) {
      // Clear accumulated clock delta so returning never spikes physics!
      this.clock.getDelta();
      this.physicsAccum = 0;
    }
  }

  private buildTrackSpline(): void {
    const pts = [
      new THREE.Vector3(0, 0, 0),
      new THREE.Vector3(0, 0, -135),
      new THREE.Vector3(-42, 0, -245),
      new THREE.Vector3(-155, 0, -290),
      new THREE.Vector3(-245, 0, -225),
      new THREE.Vector3(-290, 0, -100),
      new THREE.Vector3(-270, 0, 35),
      new THREE.Vector3(-175, 0, 125),
      new THREE.Vector3(-90, 0, 175),
      new THREE.Vector3(-5, 0, 260),
      new THREE.Vector3(105, 0, 260),
      new THREE.Vector3(175, 0, 175),
      new THREE.Vector3(135, 0, 65),
      new THREE.Vector3(42, 0, 88),
    ];
    this.curve = new THREE.CatmullRomCurve3(pts, true, 'catmullrom', 0.45);
    this.trackLength = this.curve.getLength();

    const up = new THREE.Vector3(0, 1, 0);
    for (let i = 0; i < this.sampleCount; i++) {
      const t = i / this.sampleCount;
      const pos = this.curve.getPointAt(t);
      const tangent = this.curve.getTangentAt(t).normalize();
      const right = new THREE.Vector3().crossVectors(tangent, up).normalize();
      this.samples.push({ pos, tangent, right, curvature: 0 });
      if (i % 4 === 0) this.minimapTrack.push({ x: pos.x, z: pos.z });
    }

    for (let i = 0; i < this.sampleCount; i++) {
      const prev = this.samples[(i - 4 + this.sampleCount) % this.sampleCount].tangent;
      const next = this.samples[(i + 4) % this.sampleCount].tangent;
      this.samples[i].curvature = prev.z * next.x - prev.x * next.z;
    }
  }

  private sampleAtT(t: number): TrackSample {
    const wt = ((t % 1) + 1) % 1;
    const f = wt * this.sampleCount;
    const idx = Math.floor(f) % this.sampleCount;
    return this.samples[idx];
  }

  /**
   * Finds the closest point on the curved track to any free-roaming world position.
   * Local search window around previous index gives O(1) fast collision every frame!
   */
  private findClosestTrackSample(worldPos: THREE.Vector3): {
    sample: TrackSample;
    idx: number;
    signedLat: number;
    distSq: number;
  } {
    let bestIdx = this.nearestSampleIdx;
    let bestDistSq = Infinity;
    const window = 26;
    for (let d = -window; d <= window; d++) {
      const idx = (this.nearestSampleIdx + d + this.sampleCount) % this.sampleCount;
      const p = this.samples[idx].pos;
      const dx = worldPos.x - p.x;
      const dz = worldPos.z - p.z;
      const dSq = dx * dx + dz * dz;
      if (dSq < bestDistSq) {
        bestDistSq = dSq;
        bestIdx = idx;
      }
    }
    this.nearestSampleIdx = bestIdx;
    const s = this.samples[bestIdx];
    const relX = worldPos.x - s.pos.x;
    const relZ = worldPos.z - s.pos.z;
    const signedLat = relX * s.right.x + relZ * s.right.z;
    return { sample: s, idx: bestIdx, signedLat, distSq: bestDistSq };
  }

  private buildCurvedRoadMesh(halfW: number, mat: THREE.Material, yOffset = 0, uvTileX = 2.6, uvTileY = 190): THREE.Mesh {
    const positions: number[] = [];
    const normals: number[] = [];
    const uvs: number[] = [];
    const indices: number[] = [];

    for (let i = 0; i <= this.sampleCount; i++) {
      const s = this.samples[i % this.sampleCount];
      const left = s.pos.clone().addScaledVector(s.right, -halfW);
      const right = s.pos.clone().addScaledVector(s.right, halfW);
      positions.push(left.x, yOffset, left.z, right.x, yOffset, right.z);
      normals.push(0, 1, 0, 0, 1, 0);
      const v = (i / this.sampleCount) * uvTileY;
      uvs.push(0, v, uvTileX, v);
      if (i < this.sampleCount) {
        const b = i * 2;
        // Correct CCW winding order so normal points UP (+Y) and surface is solid from above!
        indices.push(b, b + 1, b + 2, b + 1, b + 3, b + 2);
      }
    }
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(positions, 3));
    geo.setAttribute('normal', new THREE.Float32BufferAttribute(normals, 3));
    geo.setAttribute('uv', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setAttribute('uv2', new THREE.Float32BufferAttribute(uvs, 2));
    geo.setIndex(indices);
    const m = new THREE.Mesh(geo, mat);
    m.receiveShadow = true;
    return m;
  }

  private buildWorld(): void {
    const maxAniso = this.renderer.capabilities.getMaxAnisotropy();
    this.softTex = createSoftParticleTexture();
    const shadowTex = createContactShadowTexture();

    const skyTex = createNightSkyTexture();
    this.scene.add(
      new THREE.Mesh(
        new THREE.SphereGeometry(420, 32, 18),
        new THREE.MeshBasicMaterial({ map: skyTex, side: THREE.BackSide, fog: false })
      )
    );
    const pmrem = new THREE.PMREMGenerator(this.renderer);
    pmrem.compileEquirectangularShader();
    this.envTex = pmrem.fromEquirectangular(skyTex).texture;
    this.scene.environment = this.envTex;
    this.scene.environmentIntensity = 0.85;
    pmrem.dispose();

    this.scene.add(new THREE.HemisphereLight('#5c86cf', '#1d0d2c', 0.72));
    // Tight dynamic shadow frustum follows the car -> 9x sharper shadows at lower GPU cost!
    this.moonLight = new THREE.DirectionalLight('#a8d8ff', 1.4);
    this.moonLight.position.set(18, 34, 16);
    this.moonLight.castShadow = true;
    this.moonLight.shadow.mapSize.set(1024, 1024);
    this.moonLight.shadow.camera.near = 4;
    this.moonLight.shadow.camera.far = 96;
    const sc = 24;
    this.moonLight.shadow.camera.left = -sc;
    this.moonLight.shadow.camera.right = sc;
    this.moonLight.shadow.camera.top = sc;
    this.moonLight.shadow.camera.bottom = -sc;
    this.moonLight.shadow.bias = -0.0004;
    this.scene.add(this.moonLight);
    this.scene.add(this.moonLight.target);

    const rim = new THREE.DirectionalLight('#ff2e93', 0.65);
    rim.position.set(-140, 45, -160);
    this.scene.add(rim);

    const wetMaps = createWetConcreteMaps(1);
    [wetMaps.map, wetMaps.roughnessMap, wetMaps.normalMap, wetMaps.aoMap].forEach((t) => (t.anisotropy = maxAniso));
    const metalPBR = createBrushedMetalPBR('#1a2332', 2);
    const darkMetalMat = new THREE.MeshStandardMaterial({
      map: metalPBR.map,
      roughnessMap: metalPBR.roughnessMap,
      normalMap: metalPBR.normalMap,
      roughness: 0.38,
      metalness: 0.86,
    });

    const roadMat = new THREE.MeshStandardMaterial({
      map: wetMaps.map,
      roughnessMap: wetMaps.roughnessMap,
      normalMap: wetMaps.normalMap,
      normalScale: new THREE.Vector2(1.3, 1.3),
      aoMap: wetMaps.aoMap,
      aoMapIntensity: 0.78,
      roughness: 0.72,
      metalness: 0.42,
      envMapIntensity: 1.5,
      side: THREE.FrontSide,
    });
    // Solid wet asphalt highway surface (FrontSide — correct CCW +Y normals!)
    this.scene.add(this.buildCurvedRoadMesh(ROAD_HALF_W + 0.6, roadMat, 0, 3.0, 195));

    // Thick dark concrete bridge underside slab so highway NEVER looks paper-thin or floating
    const deckUnderMat = new THREE.MeshStandardMaterial({
      color: '#121822',
      roughness: 0.85,
      metalness: 0.25,
      side: THREE.BackSide,
    });
    this.scene.add(this.buildCurvedRoadMesh(ROAD_HALF_W + 0.7, deckUnderMat, -1.15, 1, 60));

    // Animated GLSL standing water & expanding concentric raindrop ripples right on top of the road!
    const roadWaterMat = createRainWaterOverlayMaterial(0.72);
    this.waterMats.push(roadWaterMat);
    this.scene.add(this.buildCurvedRoadMesh(ROAD_HALF_W, roadWaterMat, 0.018, 1, 1));

    // Grounded Wet City Floor at y = -18m so NO skyscraper or bridge ever floats!
    const CITY_GROUND_Y = -18;
    const cityFloorMat = new THREE.MeshStandardMaterial({
      map: wetMaps.map,
      roughnessMap: wetMaps.roughnessMap,
      color: '#0c1220',
      roughness: 0.58,
      metalness: 0.48,
      envMapIntensity: 1.25,
    });
    const cityGround = new THREE.Mesh(new THREE.PlaneGeometry(1600, 1600), cityFloorMat);
    cityGround.rotation.x = -Math.PI / 2;
    cityGround.position.set(-70, CITY_GROUND_Y, -15);
    cityGround.receiveShadow = true;
    this.scene.add(cityGround);

    // Subtle rain puddles & ripples gleaming across the city ground floor below too
    const groundWaterMat = createRainWaterOverlayMaterial(0.45);
    this.waterMats.push(groundWaterMat);
    const groundWater = new THREE.Mesh(new THREE.PlaneGeometry(1400, 1400), groundWaterMat);
    groundWater.rotation.x = -Math.PI / 2;
    groundWater.position.set(-70, CITY_GROUND_Y + 0.08, -15);
    this.scene.add(groundWater);

    // Subtle glowing city avenue grid down on ground level
    const grid = new THREE.GridHelper(1200, 48, '#0b3556', '#0a1f36');
    grid.position.set(-70, CITY_GROUND_Y + 0.14, -15);
    this.scene.add(grid);

    // Guardrails + glowing lane rails
    const neonCyan = new THREE.MeshBasicMaterial({ color: new THREE.Color('#00f0ff').multiplyScalar(2.4), toneMapped: false });
    const neonMag = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff2e93').multiplyScalar(2.4), toneMapped: false });
    const neonAmber = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ffb800').multiplyScalar(2.6), toneMapped: false });

    const dummy = new THREE.Object3D();
    const guardGeo = new THREE.BoxGeometry(0.45, 0.95, 5.2);
    const railCount = Math.floor(this.trackLength / 5.4);
    const leftGuard = new THREE.InstancedMesh(guardGeo, darkMetalMat, railCount);
    const rightGuard = new THREE.InstancedMesh(guardGeo, darkMetalMat, railCount);
    const leftLed = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.12, 4.9), neonCyan, railCount);
    const rightLed = new THREE.InstancedMesh(new THREE.BoxGeometry(0.12, 0.12, 4.9), neonMag, railCount);
    const dashInst = new THREE.InstancedMesh(new THREE.BoxGeometry(0.14, 0.03, 3.2), new THREE.MeshBasicMaterial({ color: '#c8ecff' }), Math.floor(railCount / 2));

    let dashIdx = 0;
    for (let i = 0; i < railCount; i++) {
      const s = this.sampleAtT(i / railCount);
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);

      const lp = s.pos.clone().addScaledVector(s.right, -(ROAD_HALF_W + 0.25));
      dummy.position.set(lp.x, 0.47, lp.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.updateMatrix();
      leftGuard.setMatrixAt(i, dummy.matrix);
      dummy.position.set(lp.x + s.right.x * 0.26, 0.86, lp.z + s.right.z * 0.26);
      dummy.updateMatrix();
      leftLed.setMatrixAt(i, dummy.matrix);

      const rp = s.pos.clone().addScaledVector(s.right, ROAD_HALF_W + 0.25);
      dummy.position.set(rp.x, 0.47, rp.z);
      dummy.updateMatrix();
      rightGuard.setMatrixAt(i, dummy.matrix);
      dummy.position.set(rp.x - s.right.x * 0.26, 0.86, rp.z - s.right.z * 0.26);
      dummy.updateMatrix();
      rightLed.setMatrixAt(i, dummy.matrix);

      if (i % 2 === 0 && dashIdx < dashInst.count) {
        dummy.position.set(s.pos.x, 0.025, s.pos.z);
        dummy.updateMatrix();
        dashInst.setMatrixAt(dashIdx++, dummy.matrix);
      }
    }
    this.scene.add(leftGuard, rightGuard, leftLed, rightLed, dashInst);

    // Heavy reinforced concrete viaduct bridge pillars anchoring the highway into the city ground!
    const pillarCount = 46;
    const pillarH = 18.2;
    const pillarInst = new THREE.InstancedMesh(
      new THREE.CylinderGeometry(1.15, 1.55, pillarH, 8),
      new THREE.MeshStandardMaterial({ color: '#18202c', roughness: 0.78, metalness: 0.35 }),
      pillarCount
    );
    const capInst = new THREE.InstancedMesh(
      new THREE.BoxGeometry(ROAD_HALF_W * 2.05, 1.15, 3.2),
      darkMetalMat,
      pillarCount
    );
    for (let i = 0; i < pillarCount; i++) {
      const s = this.sampleAtT(i / pillarCount);
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      dummy.position.set(s.pos.x, -1.15 - pillarH / 2, s.pos.z);
      dummy.rotation.set(0, yaw, 0);
      dummy.scale.set(1, 1, 1);
      dummy.updateMatrix();
      pillarInst.setMatrixAt(i, dummy.matrix);

      dummy.position.set(s.pos.x, -0.62, s.pos.z);
      dummy.updateMatrix();
      capInst.setMatrixAt(i, dummy.matrix);
    }
    this.scene.add(pillarInst, capInst);

    // Streetlight arches with Fresnel volumetric cones
    for (let i = 0; i < 24; i++) {
      const s = this.sampleAtT(i / 24);
      const yaw = Math.atan2(-s.tangent.x, -s.tangent.z);
      const g = new THREE.Group();
      g.position.copy(s.pos);
      g.rotation.y = yaw;
      for (const sx of [-(ROAD_HALF_W + 0.3), ROAD_HALF_W + 0.3]) {
        const p = new THREE.Mesh(new THREE.BoxGeometry(0.32, 7.6, 0.32), darkMetalMat);
        p.position.set(sx, 3.8, 0);
        g.add(p);
      }
      const bar = new THREE.Mesh(new THREE.BoxGeometry((ROAD_HALF_W + 0.5) * 2, 0.32, 0.35), darkMetalMat);
      bar.position.set(0, 7.6, 0);
      g.add(bar);
      const col = i % 2 === 0 ? '#00f0ff' : '#ff2e93';
      const led = new THREE.Mesh(new THREE.BoxGeometry(ROAD_HALF_W * 1.8, 0.08, 0.14), new THREE.MeshBasicMaterial({ color: new THREE.Color(col).multiplyScalar(2.6), toneMapped: false }));
      led.position.set(0, 7.4, 0);
      g.add(led);
      const bm = createVolumetricBeamMaterial(col, 0.08, 0.3);
      this.beamMats.push(bm);
      const cone = new THREE.Mesh(new THREE.ConeGeometry(4.6, 7.2, 14, 1, true), bm);
      cone.position.set(0, 3.7, 0);
      g.add(cone);
      this.scene.add(g);
    }

    // Amber drift chevrons along curves
    for (let i = 0; i < this.sampleCount; i += 6) {
      const s = this.samples[i];
      if (Math.abs(s.curvature) > 0.055) {
        const outSign = s.curvature > 0 ? -1 : 1;
        const p = s.pos.clone().addScaledVector(s.right, outSign * (ROAD_HALF_W + 1.1));
        const chev = new THREE.Mesh(new THREE.BoxGeometry(0.18, 1.4, 1.8), neonAmber);
        chev.position.set(p.x, 1.45, p.z);
        chev.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
        this.scene.add(chev);
      }
    }

    // 6 Double-Sided Corner Portfolio Billboards (readable from BOTH forward & reverse!)
    const cpBulletsMap: Record<string, string[]> = {
      identity: [
        'Head of Dev Dept @ VSTACK IT SOLUTIONS',
        'Full Stack · Flutter · Firebase · C# · Python',
        '12 Projects · 11 Skills · 6 Roles · 4 Certs',
        'Live Data from Ashif.dev',
      ],
      skills: [
        'Flutter · Dart · Firebase · REST APIs',
        'C# · .NET · Python · SQLite · SQL Server',
        'Git · GitHub · Full-Stack Architecture',
        'Cross-Platform Mobile, Desktop & Web',
      ],
      'projects-a': [
        'Project Amy — AI Cognitive Assistant',
        'QRBite POS — Desktop + Mobile + QR Menu',
        'VSTACK Business OS & Licensing Software',
        'QuickRent & Labhonitta Live Website',
      ],
      'projects-b': [
        'La Mente Hospital CRM Suite',
        'Cleaning Service Management System',
        'MizhiOnline · Kattar · Buddy Bag',
        'ECORecoverer — Python File Recovery',
      ],
      experience: [
        'Head of Dev — VSTACK IT SOLUTIONS',
        'Flutter Dev — Mefux Technologies',
        'Intern — BigBurry Hypersystems & AVODHA',
        'Trainee & Analyst — EQSOFT Solutions',
      ],
      certificates: [
        'PROJECT AMY — CC Robotics (2026)',
        'FULLSTACK DEV — EQ Soft (2025)',
        'FLUTTER DEV — AVODHA (2024)',
        'SAP FI/CO — CIA Cochi (2022)',
      ],
    };

    const cornerFractions = [0.06, 0.22, 0.39, 0.56, 0.72, 0.88];
    this.data.checkpoints.forEach((cp, idx) => {
      const t = cornerFractions[idx] ?? (idx + 1) / 7;
      const s = this.sampleAtT(t);
      const signSide = s.curvature >= 0 ? -1 : 1;
      const bullets = cpBulletsMap[cp.id] ?? [cp.subtitle];
      const tex = createCornerBillboardTexture(cp.code, cp.title, cp.subtitle, bullets, cp.accent);

      const grp = new THREE.Group();
      const bPos = s.pos.clone().addScaledVector(s.right, signSide * (ROAD_HALF_W + 7.2));
      grp.position.set(bPos.x, 7.2, bPos.z);

      const lookTarget = this.sampleAtT(t - 0.025).pos;
      grp.lookAt(lookTarget.x, 4.5, lookTarget.z);

      const frame = new THREE.Mesh(new THREE.BoxGeometry(16.6, 8.6, 0.55), darkMetalMat);
      grp.add(frame);
      const faceMat = new THREE.MeshBasicMaterial({ map: tex });
      const front = new THREE.Mesh(new THREE.PlaneGeometry(15.8, 7.9), faceMat);
      front.position.z = 0.3;
      grp.add(front);
      // Readable back face when reversing past a billboard!
      const back = new THREE.Mesh(new THREE.PlaneGeometry(15.8, 7.9), faceMat);
      back.position.z = -0.3;
      back.rotation.y = Math.PI;
      grp.add(back);

      const leg = new THREE.Mesh(new THREE.BoxGeometry(0.95, 21.5, 0.95), darkMetalMat);
      leg.position.set(0, -15.05, 0);
      grp.add(leg);

      this.scene.add(grp);
      this.billboards.push({ meta: cp, roadPos: s.pos.clone(), bullets, seen: false });
      this.minimapBillboards.push({ x: s.pos.x, z: s.pos.z, accent: cp.accent, code: cp.code, id: cp.id });
    });

    // GPU-Instanced Skyline City
    this.redBeaconMat = new THREE.MeshBasicMaterial({ color: '#ff2244', toneMapped: false });
    const winSets = [
      createBuildingWindowTexture(101),
      createBuildingWindowTexture(202),
      createBuildingWindowTexture(303),
      createBuildingWindowTexture(404),
    ];
    const bMats = winSets.map(
      (s) =>
        new THREE.MeshStandardMaterial({
          map: s.map,
          emissiveMap: s.emissiveMap,
          emissive: new THREE.Color('#ccebff'),
          emissiveIntensity: 1.05,
          roughness: 0.58,
          metalness: 0.42,
        })
    );

    let seed = 91827;
    const rand = () => {
      seed = (seed * 1664525 + 1013904223) >>> 0;
      return seed / 4294967296;
    };
    const buckets: THREE.Matrix4[][] = [[], [], [], []];
    const spires: THREE.Matrix4[] = [];
    const beacons: THREE.Matrix4[] = [];
    const crowns: THREE.Matrix4[] = [];
    const crownColors: THREE.Color[] = [];
    const crownPalette = ['#00f0ff', '#ff2e93', '#ffb800', '#9d4edd'];

    for (let i = 0; i < 205; i++) {
      const x = (rand() - 0.5) * 760 - 70;
      const z = (rand() - 0.5) * 760 - 15;
      let tooClose = false;
      for (let k = 0; k < this.sampleCount; k += 8) {
        const dx = this.samples[k].pos.x - x;
        const dz = this.samples[k].pos.z - z;
        if (dx * dx + dz * dz < 31 * 31) {
          tooClose = true;
          break;
        }
      }
      if (tooClose) continue;
      const w = 14 + rand() * 24;
      const d = 14 + rand() * 24;
      const h = 48 + rand() * 145;
      const baseY = -18; // firmly grounded on the wet city street floor!
      const topY = baseY + h;

      dummy.position.set(x, baseY + h / 2, z);
      dummy.rotation.set(0, rand() > 0.7 ? Math.PI * 0.25 : 0, 0);
      dummy.scale.set(w, h, d);
      dummy.updateMatrix();
      buckets[i % 4].push(dummy.matrix.clone());

      // Subtle glowing rooftop crown rim band for richer cyberpunk skyline silhouettes!
      if (h > 84 && i % 3 === 0) {
        dummy.position.set(x, topY - 1.2, z);
        dummy.scale.set(w + 0.5, 0.85, d + 0.5);
        dummy.updateMatrix();
        crowns.push(dummy.matrix.clone());
        crownColors.push(new THREE.Color(crownPalette[i % crownPalette.length]).multiplyScalar(1.8));
      }

      if (h > 105) {
        const sh = 14 + rand() * 22;
        dummy.position.set(x, topY + sh / 2, z);
        dummy.scale.set(0.4, sh, 0.4);
        dummy.updateMatrix();
        spires.push(dummy.matrix.clone());
        dummy.position.set(x, topY + sh + 0.5, z);
        dummy.scale.set(1, 1, 1);
        dummy.updateMatrix();
        beacons.push(dummy.matrix.clone());
      }
    }

    const unitBox = new THREE.BoxGeometry(1, 1, 1);
    buckets.forEach((mats, idx) => {
      if (!mats.length) return;
      const inst = new THREE.InstancedMesh(unitBox, bMats[idx], mats.length);
      mats.forEach((m, k) => inst.setMatrixAt(k, m));
      this.scene.add(inst);
    });
    if (crowns.length) {
      const cInst = new THREE.InstancedMesh(
        unitBox,
        new THREE.MeshBasicMaterial({ color: '#ffffff', toneMapped: false }),
        crowns.length
      );
      crowns.forEach((m, k) => {
        cInst.setMatrixAt(k, m);
        cInst.setColorAt(k, crownColors[k]);
      });
      this.scene.add(cInst);
    }
    if (spires.length) {
      const sInst = new THREE.InstancedMesh(unitBox, darkMetalMat, spires.length);
      spires.forEach((m, k) => sInst.setMatrixAt(k, m));
      this.scene.add(sInst);
    }
    if (beacons.length) {
      const bInst = new THREE.InstancedMesh(new THREE.SphereGeometry(0.55, 8, 8), this.redBeaconMat, beacons.length);
      beacons.forEach((m, k) => bInst.setMatrixAt(k, m));
      this.scene.add(bInst);
    }

    const heroSign = new THREE.Mesh(
      new THREE.PlaneGeometry(34, 8.5),
      new THREE.MeshBasicMaterial({
        map: createNeonSignTexture('ASHIF.DEV', 'FREE-DRIVE DRIFT CIRCUIT', '#00f0ff'),
        side: THREE.DoubleSide,
      })
    );
    heroSign.position.set(-100, 42, -320);
    this.scene.add(heroSign);

    // Skill Orbs & Laser Obstacles
    const orbGeo = new THREE.OctahedronGeometry(0.68, 0);
    const orbRingGeo = new THREE.TorusGeometry(0.95, 0.05, 8, 22);
    const orbItems = [
      ...this.data.skills.map((s) => ({ label: s.name, accent: s.accent })),
      ...this.data.projects.slice(0, 7).map((p) => ({ label: p.title, accent: p.accent })),
    ];
    orbItems.forEach((info, i) => {
      const t = (i + 0.6) / (orbItems.length + 1);
      const laneOffset = ((i % 3) - 1) * 3.8;
      const s = this.sampleAtT(t);
      const grp = new THREE.Group();
      const pos = s.pos.clone().addScaledVector(s.right, laneOffset);
      grp.position.set(pos.x, 1.35, pos.z);
      grp.add(
        new THREE.Mesh(orbGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(info.accent).multiplyScalar(2.2), toneMapped: false })),
        new THREE.Mesh(orbRingGeo, new THREE.MeshBasicMaterial({ color: new THREE.Color(info.accent).multiplyScalar(2.6), toneMapped: false }))
      );
      this.scene.add(grp);
      this.orbs.push({ mesh: grp, pos: new THREE.Vector3(pos.x, 0, pos.z), label: info.label, accent: info.accent, collected: false });
    });

    const obsMat = new THREE.MeshBasicMaterial({ color: new THREE.Color('#ff1b4b').multiplyScalar(2.8), toneMapped: false });
    for (let i = 0; i < 14; i++) {
      const t = (i + 0.5) / 14;
      const s = this.sampleAtT(t);
      if (Math.abs(s.curvature) > 0.065) continue;
      const laneOffset = ((i * 2) % 3 - 1) * 4.4;
      const g = new THREE.Group();
      const p = s.pos.clone().addScaledVector(s.right, laneOffset);
      g.position.set(p.x, 0, p.z);
      g.rotation.y = Math.atan2(-s.tangent.x, -s.tangent.z);
      for (const sx of [-1.2, 1.2]) {
        const post = new THREE.Mesh(new THREE.BoxGeometry(0.24, 1.25, 0.24), darkMetalMat);
        post.position.set(sx, 0.625, 0);
        g.add(post);
      }
      const laser = new THREE.Mesh(new THREE.BoxGeometry(2.45, 0.2, 0.14), obsMat);
      laser.position.set(0, 0.92, 0);
      g.add(laser);
      this.scene.add(g);
      this.obstacles.push({ mesh: g, pos: new THREE.Vector3(p.x, 0, p.z), hit: false });
    }

    // Smooth overlapping skid-mark patches
    const skidGeo = new THREE.PlaneGeometry(0.38, 1.15);
    skidGeo.rotateX(-Math.PI / 2);
    this.skidInst = new THREE.InstancedMesh(
      skidGeo,
      new THREE.MeshBasicMaterial({ color: '#05070b', transparent: true, opacity: 0.6, depthWrite: false }),
      this.skidMax
    );
    this.skidInst.frustumCulled = false;
    dummy.position.set(0, -100, 0);
    dummy.scale.set(0.01, 0.01, 0.01);
    dummy.updateMatrix();
    for (let i = 0; i < this.skidMax; i++) this.skidInst.setMatrixAt(i, dummy.matrix);
    this.scene.add(this.skidInst);

    // Tire smoke + spark pool
    for (let i = 0; i < 64; i++) {
      const isSpark = i >= 44;
      const sp = new THREE.Sprite(
        new THREE.SpriteMaterial({
          map: this.softTex,
          color: isSpark ? '#ffae2b' : '#b8d4ee',
          transparent: true,
          opacity: 0,
          blending: isSpark ? THREE.AdditiveBlending : THREE.NormalBlending,
          depthWrite: false,
        })
      );
      sp.visible = false;
      this.scene.add(sp);
      this.smokePool.push({ sprite: sp, vel: new THREE.Vector3(), life: 0, maxLife: 1, isSpark });
    }

    // Rain
    const rainCount = 2000;
    const rainPos = new Float32Array(rainCount * 6);
    this.rainSpeed = new Float32Array(rainCount);
    for (let i = 0; i < rainCount; i++) {
      this.rainSpeed[i] = 20 + Math.random() * 10;
      const k = i * 6;
      rainPos[k] = (Math.random() - 0.5) * 48;
      rainPos[k + 1] = Math.random() * 24;
      rainPos[k + 2] = (Math.random() - 0.5) * 48;
      rainPos[k + 3] = rainPos[k] + 0.08;
      rainPos[k + 4] = rainPos[k + 1] + 0.72;
      rainPos[k + 5] = rainPos[k + 2] + 0.14;
    }
    this.rainGeo = new THREE.BufferGeometry();
    this.rainGeo.setAttribute('position', new THREE.BufferAttribute(rainPos, 3));
    this.rainLines = new THREE.LineSegments(
      this.rainGeo,
      new THREE.LineBasicMaterial({ color: '#9ed8ff', transparent: true, opacity: 0.3, depthWrite: false })
    );
    this.rainLines.frustumCulled = false;
    this.scene.add(this.rainLines);

    // Speed lines
    const slPos = new Float32Array(54 * 6);
    for (let i = 0; i < 54; i++) {
      const a = Math.random() * Math.PI * 2;
      const r = 4.5 + Math.random() * 7;
      const z = -8 - Math.random() * 35;
      const k = i * 6;
      slPos[k] = Math.cos(a) * r; slPos[k + 1] = 2 + Math.sin(a) * r * 0.6; slPos[k + 2] = z;
      slPos[k + 3] = Math.cos(a) * r; slPos[k + 4] = 2 + Math.sin(a) * r * 0.6; slPos[k + 5] = z + 3.4;
    }
    const slGeo = new THREE.BufferGeometry();
    slGeo.setAttribute('position', new THREE.BufferAttribute(slPos, 3));
    this.speedLines = new THREE.LineSegments(
      slGeo,
      new THREE.LineBasicMaterial({ color: '#00f0ff', transparent: true, opacity: 0, depthWrite: false })
    );
    this.scene.add(this.speedLines);

    this.carRig = buildCyberCar(darkMetalMat, shadowTex);
    this.droneRig = buildReconDrone(darkMetalMat, shadowTex);
    this.droneRig.root.visible = false;
    this.playerRoot.add(this.carRig.root, this.droneRig.root);
    this.activeRig = this.carRig;
    this.scene.add(this.playerRoot);
  }

  private placeAtStart(): void {
    const startIdx = 8;
    this.nearestSampleIdx = startIdx;
    const s = this.samples[startIdx];
    this.pos.copy(s.pos);
    this.vel.set(0, 0, 0);
    this.heading = Math.atan2(-s.tangent.x, -s.tangent.z);
    this.steerAngle = 0;
    this.vForward = 0;
    this.jumpY = 0;
    this.totalDist = 0;
    this.nitro = 100;
    this.shields = MAX_SHIELDS;
    this.invulnTimer = 0;
    this.driftPoints = 0;
    this.score = 0;
    this.combo = 0;
    this.seenBillboards.clear();
    this.activeBillboard = null;
    this.billboards.forEach((b) => (b.seen = false));
    this.orbs.forEach((o) => { o.collected = false; o.mesh.visible = true; });
    this.obstacles.forEach((o) => { o.hit = false; o.mesh.visible = true; });

    this.playerRoot.position.copy(this.pos);
    this.playerRoot.rotation.set(0, this.heading, 0);
    this.camPos.copy(s.pos).addScaledVector(s.tangent, -9.2).add(new THREE.Vector3(0, 3.6, 0));
    this.camLook.copy(s.pos).addScaledVector(s.tangent, 12);
  }

  private spawnSmoke(worldPos: THREE.Vector3, isSpark: boolean): void {
    const p = this.smokePool[this.smokeCursor % this.smokePool.length];
    this.smokeCursor++;
    p.isSpark = isSpark;
    p.life = 0;
    p.maxLife = isSpark ? 0.28 + Math.random() * 0.22 : 0.65 + Math.random() * 0.4;
    p.sprite.position.copy(worldPos);
    p.sprite.visible = true;
    const mat = p.sprite.material as THREE.SpriteMaterial;
    mat.color.set(isSpark ? '#ffae2b' : '#b8d4ee');
    mat.blending = isSpark ? THREE.AdditiveBlending : THREE.NormalBlending;
    p.sprite.scale.setScalar(isSpark ? 0.35 : 0.9);
    p.vel.set(
      (Math.random() - 0.5) * (isSpark ? 8 : 2.2),
      isSpark ? 2.5 + Math.random() * 3.5 : 0.9 + Math.random() * 1.4,
      (Math.random() - 0.5) * (isSpark ? 8 : 2.2)
    );
  }

  private stampSkidMark(worldPos: THREE.Vector3, yaw: number): void {
    this._dummy.position.set(worldPos.x, 0.032, worldPos.z);
    this._dummy.rotation.set(0, yaw, 0);
    this._dummy.scale.set(1, 1, 1);
    this._dummy.updateMatrix();
    this.skidInst.setMatrixAt(this.skidCursor % this.skidMax, this._dummy.matrix);
    this.skidInst.instanceMatrix.needsUpdate = true;
    this.skidCursor++;
  }

  // Public API
  public setTouchInput(control: keyof typeof this.touchControls, pressed: boolean): void {
    this.touchControls[control] = pressed;
    if (pressed) this.audio.unlock();
  }

  public goHome(): void {
    this.audio.unlock();
    this.mode = 'title';
    if (window.location.hash) {
      window.history.replaceState(null, '', window.location.pathname + window.location.search);
    }
    this.emitHud();
  }

  public openFullPortfolio(): void {
    this.audio.unlock();
    this.mode = 'portfolio';
    this.emitHud();
  }

  public async toggleGyro(): Promise<boolean> {
    if (!this.gyroSupported) return false;
    if (this.gyroEnabled) {
      this.gyroEnabled = false;
      this.gyroSteer = 0;
      this.emitHud();
      return false;
    }
    try {
      // iOS 13+ requires explicit permission request inside user click gesture
      const DOE = DeviceOrientationEvent as unknown as {
        requestPermission?: () => Promise<'granted' | 'denied'>;
      };
      if (typeof DOE.requestPermission === 'function') {
        const res = await DOE.requestPermission();
        if (res !== 'granted') return false;
      }
      this.gyroEnabled = true;
      this.gyroCalibrated = false; // auto-captures comfortable holding angle on first reading
      this.emitHud();
      return true;
    } catch {
      return false;
    }
  }

  public recalibrateGyro(): void {
    this.gyroBaseline = this.gyroRawLast;
    this.gyroCalibrated = true;
    this.gyroSteer = 0;
  }

  private handleDeviceOrientation(e: DeviceOrientationEvent): void {
    if (!this.gyroEnabled) return;
    const angle =
      screen.orientation?.angle ??
      (window as unknown as { orientation?: number }).orientation ??
      0;
    let rawTilt = 0;
    if (angle === 90) rawTilt = e.beta ?? 0;
    else if (angle === -90 || angle === 270) rawTilt = -(e.beta ?? 0);
    else rawTilt = e.gamma ?? 0;

    this.gyroRawLast = rawTilt;
    if (!this.gyroCalibrated) {
      this.gyroBaseline = rawTilt;
      this.gyroCalibrated = true;
    }

    const rel = rawTilt - this.gyroBaseline;
    const dead = 3.2;
    let target = 0;
    if (Math.abs(rel) >= dead) {
      target = THREE.MathUtils.clamp((rel - Math.sign(rel) * dead) / 22, -1, 1);
    }
    // Exponential low-pass smoothing eliminates handheld micro-jitter
    this.gyroSteer += (target - this.gyroSteer) * 0.25;
  }

  public tryLockLandscape(): void {
    try {
      const orient = screen.orientation as unknown as { lock?: (mode: string) => Promise<void> };
      if (orient && typeof orient.lock === 'function') {
        void orient.lock('landscape').catch(() => {});
      }
    } catch {
      // iOS Safari ignores orientation.lock — our sleek rotate prompt handles it smoothly!
    }
  }

  public startRun(): void {
    this.audio.unlock();
    this.audio.playCheckpoint();
    this.tryLockLandscape();
    this.placeAtStart();
    this.mode = 'running';
    this.emitHud();
  }

  public restartRun(): void { this.startRun(); }
  public resumeFromRead(): void { this.mode = 'running'; this.emitHud(); }

  public readActiveBillboard(): void {
    if (!this.activeBillboard) return;
    this.audio.playCheckpoint();
    this.mode = 'reading';
    this.callbacks.onReadBillboard(this.activeBillboard.meta);
    this.emitHud();
  }

  public openCheckpoint(cpId: string): void {
    const meta = this.data.checkpoints.find((c) => c.id === cpId);
    if (!meta) return;
    this.audio.unlock();
    this.audio.playCheckpoint();
    this.mode = 'reading';
    this.callbacks.onReadBillboard(meta);
    this.emitHud();
  }

  public teleportToBillboard(cpId: string): void {
    const bb = this.billboards.find((b) => b.meta.id === cpId);
    if (!bb) return;
    this.pos.copy(bb.roadPos);
    this.vel.set(0, 0, 0);
    this.vForward = 0;
    const closest = this.findClosestTrackSample(this.pos);
    this.heading = Math.atan2(-closest.sample.tangent.x, -closest.sample.tangent.z);
    this.mode = 'running';
    this.emitHud();
  }

  public setMode(m: GameMode): void { this.mode = m; this.emitHud(); }

  public setVehicle(v: VehicleType): void {
    this.vehicleType = v;
    this.carRig.root.visible = v === 'car';
    this.droneRig.root.visible = v === 'drone';
    this.activeRig = v === 'car' ? this.carRig : this.droneRig;
    this.audio.playLaneShift();
    this.emitHud();
  }

  public toggleVehicle(): void { this.setVehicle(this.vehicleType === 'car' ? 'drone' : 'car'); }
  public cycleCamera(): void {
    this.cameraPreset = this.cameraPreset === 'chase' ? 'drift' : this.cameraPreset === 'drift' ? 'showroom' : 'chase';
    this.emitHud();
  }
  public toggleAudio(): void { this.audio.toggle(); this.emitHud(); }
  public setVolume(level: number): void { this.audio.setVolume(level); this.emitHud(); }
  public toggleRain(): void {
    this.rainEnabled = !this.rainEnabled;
    this.rainLines.visible = this.rainEnabled;
    const activeStrength = this.resolvedQuality === 'performance' ? 0.42 : 0.72;
    this.waterMats.forEach((m) => (m.uniforms.uStrength.value = this.rainEnabled ? activeStrength : 0.08));
    this.emitHud();
  }

  public setColorGrade(preset: ColorGradePreset): void {
    this.colorGrade = preset;
    const p = COLOR_GRADE_PRESETS[preset];
    const u = this.colorGradePass.uniforms;
    (u.uShadowTint.value as THREE.Vector3).set(...p.shadowTint);
    (u.uHighlightTint.value as THREE.Vector3).set(...p.highlightTint);
    u.uContrast.value = p.contrast;
    u.uSaturation.value = p.saturation;
    u.uAberration.value = p.aberration;
    u.uGrain.value = p.grain;
    u.uVignette.value = p.vignette;
    this.emitHud();
  }

  public applyQuality(q: QualityPreset): void {
    this.quality = q;
    this.lowPerfStreak = 0;
    this.highPerfStreak = 0;
    this.qualityCooldown = 5.0;
    if (q === 'auto') {
      this.applyResolvedQuality(this.detectInitialQuality());
    } else {
      this.applyResolvedQuality(q);
    }
    this.emitHud();
  }

  private applyResolvedQuality(q: ResolvedQuality): void {
    this.resolvedQuality = q;
    const dpr = window.devicePixelRatio || 1;
    if (q === 'high') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.5));
      this.bloomPass.strength = 0.4;
      this.bloomPass.enabled = true;
      this.colorGradePass.enabled = true;
      this.moonLight.castShadow = true;
      this.moonLight.shadow.mapSize.set(2048, 2048);
      this.moonLight.shadow.map?.dispose();
      this.moonLight.shadow.map = null;
      this.rainGeo.setDrawRange(0, 4000);
      this.waterMats.forEach((m, idx) => {
        m.uniforms.uDetail.value = idx === 0 ? 1.0 : 0.45;
        m.uniforms.uStrength.value = this.rainEnabled ? 0.72 : 0.08;
      });
    } else if (q === 'balanced') {
      this.renderer.setPixelRatio(Math.min(dpr, 1.05));
      this.bloomPass.strength = 0.3;
      this.bloomPass.enabled = true;
      this.colorGradePass.enabled = true;
      this.moonLight.castShadow = true;
      this.moonLight.shadow.mapSize.set(1024, 1024);
      this.moonLight.shadow.map?.dispose();
      this.moonLight.shadow.map = null;
      this.rainGeo.setDrawRange(0, 2800);
      this.waterMats.forEach((m, idx) => {
        m.uniforms.uDetail.value = idx === 0 ? 0.55 : 0.0;
        m.uniforms.uStrength.value = this.rainEnabled ? 0.62 : 0.08;
      });
    } else {
      this.renderer.setPixelRatio(Math.min(dpr, 0.95));
      this.bloomPass.enabled = false;
      this.colorGradePass.enabled = true;
      this.moonLight.castShadow = false;
      this.rainGeo.setDrawRange(0, 1400);
      this.waterMats.forEach((m) => {
        m.uniforms.uDetail.value = 0.0;
        m.uniforms.uStrength.value = this.rainEnabled ? 0.42 : 0.05;
      });
    }
    this.handleResize();
  }

  private handleResize(): void {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h);
    this.composer.setSize(w, h);
    this.bloomPass.setSize(w, h);
  }

  private handleKeyDown(e: KeyboardEvent): void {
    if (e.code === 'F3') {
      e.preventDefault();
      this.perfMonitor.toggle();
      return;
    }
    this.keys.add(e.code);
    if (e.code === 'KeyM') { this.toggleAudio(); return; }
    if (e.code === 'KeyC') { this.toggleVehicle(); return; }
    if (e.code === 'KeyV') { this.cycleCamera(); return; }

    if (this.mode === 'title' && (e.code === 'Space' || e.code === 'Enter')) {
      this.startRun();
      return;
    }
    if (this.mode === 'gameover' && (e.code === 'KeyR' || e.code === 'Space' || e.code === 'Enter')) {
      this.restartRun();
      return;
    }
    if (this.mode === 'reading' && (e.code === 'Escape' || e.code === 'Space' || e.code === 'Enter' || e.code === 'KeyE')) {
      this.resumeFromRead();
      return;
    }
    if (e.code === 'KeyE' && this.mode === 'running' && this.activeBillboard) {
      this.readActiveBillboard();
      return;
    }
    if (e.code === 'Escape' || e.code === 'KeyP') {
      if (this.mode === 'running') this.setMode('paused');
      else if (this.mode === 'paused') this.setMode('running');
      return;
    }
    const cpMap: Record<string, string> = {
      Digit1: 'identity', Digit2: 'skills', Digit3: 'projects-a',
      Digit4: 'projects-b', Digit5: 'experience', Digit6: 'certificates',
    };
    if (cpMap[e.code] && this.mode !== 'title') {
      this.openCheckpoint(cpMap[e.code]);
    }
  }

  private computeGear(): { gear: string; rpmPct: number } {
    const absSpd = Math.abs(this.vForward) * 4.25;
    if (this.vForward < -0.6) return { gear: 'R', rpmPct: Math.min(100, (absSpd / 85) * 100) };
    if (absSpd < 1.5) return { gear: 'N', rpmPct: 12 };
    const thresholds = [0, 50, 95, 145, 195, 250, 340];
    for (let g = 1; g <= 6; g++) {
      if (absSpd <= thresholds[g]) {
        const lo = thresholds[g - 1];
        const hi = thresholds[g];
        return { gear: String(g), rpmPct: Math.min(100, Math.max(25, ((absSpd - lo) / (hi - lo)) * 100)) };
      }
    }
    return { gear: '6', rpmPct: 100 };
  }

  private emitHud(): void {
    document.body.classList.toggle('driving-active', this.mode === 'running');
    const isBoosting =
      this.mode === 'running' &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchControls.nitro) &&
      this.nitro > 4;
    const { gear, rpmPct } = this.computeGear();
    this.callbacks.onHudUpdate({
      mode: this.mode,
      fps: this.currentFps,
      speedKmh: Math.round(Math.abs(this.vForward) * 4.25),
      signedSpeedMs: this.vForward,
      gear,
      rpmPct: Math.round(rpmPct),
      distanceM: Math.round(this.totalDist),
      score: Math.round(this.score),
      bestScore: Math.round(this.bestScore),
      driftPoints: Math.round(this.driftPoints),
      isDrifting: this.isDrifting,
      isSlowMo: this.timeScale < 0.8,
      isBraking: this.isBraking,
      isReversing: this.isReversing,
      isBoosting,
      nitroPct: Math.round(this.nitro),
      shields: this.shields,
      maxShields: MAX_SHIELDS,
      combo: Math.max(1, this.combo),
      seenBillboards: Array.from(this.seenBillboards),
      activeBillboard: this.activeBillboard,
      vehicle: this.vehicleType,
      cameraPreset: this.cameraPreset,
      playerX: this.pos.x,
      playerZ: this.pos.z,
      playerYaw: this.heading,
      gyroEnabled: this.gyroEnabled,
      gyroSupported: this.gyroSupported,
      audioEnabled: this.audio.isEnabled,
      volume: this.audio.masterVolume,
      rainEnabled: this.rainEnabled,
      quality: this.quality,
      resolvedQuality: this.resolvedQuality,
      colorGrade: this.colorGrade,
    });
  }

  private triggerGameOver(): void {
    this.mode = 'gameover';
    if (this.score > this.bestScore) {
      this.bestScore = Math.round(this.score);
      localStorage.setItem('ashif_runner_best', String(this.bestScore));
    }
    this.audio.playHit();
    this.emitHud();
  }

  private stepPhysics(stepDt: number, throttle: boolean, brakeOrRev: boolean, handbrake: boolean, steerInput: number, boosting: boolean): { wantSlowMo: boolean; vF: number; vL: number; absSlip: number; nfX: number; nfZ: number; nrX: number; nrZ: number } {
    this.steerAngle = THREE.MathUtils.lerp(this.steerAngle, steerInput, Math.min(1, stepDt * 10));

    const fwdX = -Math.sin(this.heading);
    const fwdZ = -Math.cos(this.heading);
    const rightX = Math.cos(this.heading);
    const rightZ = -Math.sin(this.heading);

    let vF = this.vel.x * fwdX + this.vel.z * fwdZ;
    let vL = this.vel.x * rightX + this.vel.z * rightZ;

    this.isBraking = false;
    this.isReversing = false;

    if (throttle) vF += ENGINE_ACCEL * stepDt;
    if (boosting) {
      vF += NITRO_ACCEL * stepDt;
      this.nitro = Math.max(0, this.nitro - stepDt * 26);
    } else {
      this.nitro = Math.min(100, this.nitro + stepDt * (this.isDrifting ? 22 : 5));
    }

    if (brakeOrRev) {
      if (vF > 1.2) {
        vF = Math.max(0, vF - BRAKE_DECEL * stepDt);
        this.isBraking = true;
      } else {
        vF = Math.max(-MAX_REV_SPEED, vF - REV_ACCEL * stepDt);
        this.isReversing = true;
      }
    }

    if (handbrake) {
      this.isBraking = true;
      vF *= Math.pow(0.28, stepDt);
    }

    if (!throttle && !boosting && !brakeOrRev) {
      const rolling = Math.abs(vF) < 2.2 ? 9.5 : 5.2;
      if (Math.abs(vF) <= rolling * stepDt) vF = 0;
      else vF -= Math.sign(vF) * rolling * stepDt;
    }

    const maxCap = boosting ? NITRO_MAX_SPEED : MAX_FWD_SPEED;
    vF = THREE.MathUtils.clamp(vF, -MAX_REV_SPEED, maxCap);

    const speedFactor = THREE.MathUtils.clamp(Math.abs(vF) / 7.5, 0, 1);
    const steerDir = vF >= -0.1 ? 1 : -1;
    const yawRateMax = handbrake ? 2.85 : 2.15;
    const highSpeedDamp = 1.0 - THREE.MathUtils.clamp((Math.abs(vF) - 34) / 85, 0, 0.35);
    this.heading += -this.steerAngle * yawRateMax * highSpeedDamp * speedFactor * steerDir * stepDt;

    const absSlip = Math.abs(vL);
    const highSpeedCorner = Math.abs(vF) > 22 && Math.abs(this.steerAngle) > 0.55;
    const wetFactor = this.rainEnabled ? 0.78 : 1.0;
    const lateralGrip = (handbrake ? 1.45 : highSpeedCorner ? 2.9 : 7.8) * wetFactor;
    vL *= Math.exp(-lateralGrip * stepDt);

    this.isDrifting = absSlip > 3.2 && Math.abs(vF) > 9;
    if (this.isDrifting) {
      const gain = absSlip * stepDt * 8.5;
      this.driftPoints += gain;
      this.score += gain * 1.25;
    }

    const nearBillboard = this.activeBillboard !== null;
    const wantSlowMo = this.isDrifting && nearBillboard && Math.abs(vF) > 18;
    this.timeScale = THREE.MathUtils.lerp(this.timeScale, wantSlowMo ? 0.52 : 1.0, stepDt * 6);
    const physDt = stepDt * this.timeScale;

    const nfX = -Math.sin(this.heading);
    const nfZ = -Math.cos(this.heading);
    const nrX = Math.cos(this.heading);
    const nrZ = -Math.sin(this.heading);
    this.vel.set(nfX * vF + nrX * vL, 0, nfZ * vF + nrZ * vL);
    this.vForward = vF;

    this.pos.addScaledVector(this.vel, physDt);
    this.totalDist += Math.hypot(this.vel.x, this.vel.z) * physDt;
    if (vF > 2) this.score += vF * physDt * 0.35;

    const closest = this.findClosestTrackSample(this.pos);
    const maxLat = ROAD_HALF_W - CAR_HALF_W;
    if (Math.abs(closest.signedLat) > maxLat) {
      const sign = Math.sign(closest.signedLat);
      const pushIn = closest.signedLat - sign * maxLat;
      this.pos.x -= closest.sample.right.x * pushIn;
      this.pos.z -= closest.sample.right.z * pushIn;

      const vn = this.vel.x * closest.sample.right.x + this.vel.z * closest.sample.right.z;
      if (vn * sign > 0) {
        this.vel.x -= closest.sample.right.x * vn * 1.25;
        this.vel.z -= closest.sample.right.z * vn * 1.25;
        this.vel.multiplyScalar(0.86);
        if (Math.abs(vn) > 10) {
          this.shakeTimer = 0.24;
          this._v1.set(this.pos.x, 0.5, this.pos.z);
          this.spawnSmoke(this._v1, true);
        }
      }
    }

    return { wantSlowMo, vF, vL, absSlip, nfX, nfZ, nrX, nrZ };
  }

  private animate(): void {
    this.rafId = requestAnimationFrame(() => this.animate());
    if (this.tabHidden) return; // pause GPU work completely while tab is backgrounded!

    const rawDt = Math.min(this.clock.getDelta(), 0.05);
    this.elapsed += rawDt;

    for (const bm of this.beamMats) bm.uniforms.uTime.value = this.elapsed;
    for (const wm of this.waterMats) wm.uniforms.uTime.value = this.elapsed;
    this.colorGradePass.uniforms.uTime.value = this.elapsed;
    const blink = Math.sin(this.elapsed * 3.2) > 0.25;
    this.redBeaconMat.color.setRGB(blink ? 1.8 : 0.15, blink ? 0.12 : 0.02, blink ? 0.22 : 0.03);

    const throttle =
      this.mode === 'running' &&
      (this.keys.has('KeyW') || this.keys.has('ArrowUp') || this.touchControls.gas);
    const brakeOrRev =
      this.mode === 'running' &&
      (this.keys.has('KeyS') || this.keys.has('ArrowDown') || this.touchControls.brake);
    const handbrake =
      this.mode === 'running' && (this.keys.has('Space') || this.touchControls.drift);
    const keySteer =
      (this.keys.has('KeyD') || this.keys.has('ArrowRight') || this.touchControls.right ? 1 : 0) -
      (this.keys.has('KeyA') || this.keys.has('ArrowLeft') || this.touchControls.left ? 1 : 0);
    const steerInput =
      this.mode === 'running'
        ? keySteer !== 0
          ? keySteer
          : this.gyroEnabled
          ? this.gyroSteer
          : 0
        : 0;
    const boosting =
      this.mode === 'running' &&
      (this.keys.has('ShiftLeft') || this.keys.has('ShiftRight') || this.touchControls.nitro) &&
      this.nitro > 4;

    if (this.mode === 'running') {
      // Fixed-timestep physics accumulator (consistent drift feel across 30/60/120/144Hz!)
      this.physicsAccum = Math.min(this.physicsAccum + rawDt, this.FIXED_DT * 3);
      let state = {
        wantSlowMo: false,
        vF: this.vForward,
        vL: 0,
        absSlip: 0,
        nfX: -Math.sin(this.heading),
        nfZ: -Math.cos(this.heading),
        nrX: Math.cos(this.heading),
        nrZ: -Math.sin(this.heading),
      };
      while (this.physicsAccum >= this.FIXED_DT) {
        state = this.stepPhysics(this.FIXED_DT, throttle, brakeOrRev, handbrake, steerInput, boosting);
        this.physicsAccum -= this.FIXED_DT;
      }

      const { wantSlowMo, vF, vL, absSlip, nfX, nfZ, nrX, nrZ } = state;
      const physDt = rawDt * this.timeScale;

      // Sync 3D vehicle rig + keep tight dynamic shadow frustum centered on player!
      this.playerRoot.position.set(this.pos.x, this.jumpY, this.pos.z);
      this.playerRoot.rotation.set(0, this.heading, 0);
      this.moonLight.position.set(this.pos.x + 18, 34, this.pos.z + 16);
      this.moonLight.target.position.set(this.pos.x, 0, this.pos.z);

      const slipVisual = THREE.MathUtils.clamp(vL / 18, -0.55, 0.55);
      this.activeRig.update(this.elapsed, physDt, vF, this.steerAngle, slipVisual, boosting, this.isBraking, false);

      // Zero-allocation skid marks, tire smoke & rain roostertails!
      const fastInRain = this.rainEnabled && Math.abs(vF) > 14 && this.vehicleType === 'car';
      if ((this.isDrifting || (this.isBraking && Math.abs(vF) > 10) || fastInRain) && this.vehicleType === 'car') {
        this.skidCooldown -= rawDt;
        if (this.skidCooldown <= 0) {
          this.skidCooldown = this.isDrifting || this.isBraking ? 0.024 : 0.06;
          this._v1.copy(this.carRig.rearLeftWheel).applyMatrix4(this.playerRoot.matrixWorld);
          this._v2.copy(this.carRig.rearRightWheel).applyMatrix4(this.playerRoot.matrixWorld);
          const travelYaw = Math.atan2(-this.vel.x, -this.vel.z);
          if (this.isDrifting || (this.isBraking && Math.abs(vF) > 12)) {
            this.stampSkidMark(this._v1, travelYaw);
            this.stampSkidMark(this._v2, travelYaw);
          }
          this.spawnSmoke(this._v1, false);
          this.spawnSmoke(this._v2, false);
          if (absSlip > 6) this.spawnSmoke(Math.random() > 0.5 ? this._v1 : this._v2, true);
        }
      }

      // Proximity Billboard Detection (zero alloc)
      let foundBb: BillboardEntity | null = null;
      let bestBbDistSq = 52 * 52;
      for (const bb of this.billboards) {
        const dSq = this.pos.distanceToSquared(bb.roadPos);
        if (dSq < bestBbDistSq) {
          bestBbDistSq = dSq;
          foundBb = bb;
        }
      }
      if (foundBb) {
        if (!this.activeBillboard || this.activeBillboard.meta.id !== foundBb.meta.id) {
          this.activeBillboard = {
            meta: foundBb.meta,
            bullets: foundBb.bullets,
            accent: foundBb.meta.accent,
          };
        }
        if (!foundBb.seen) {
          foundBb.seen = true;
          this.seenBillboards.add(foundBb.meta.index);
          this.score += 300;
          this.audio.playPickup(4);
        }
      } else {
        this.activeBillboard = null;
      }

      // Orb Pickups (distanceToSquared avoids sqrt!)
      for (const orb of this.orbs) {
        if (orb.collected) continue;
        orb.mesh.rotation.y += rawDt * 2.6;
        if (this.pos.distanceToSquared(orb.pos) < 8.4) {
          orb.collected = true;
          orb.mesh.visible = false;
          this.combo++;
          this.nitro = Math.min(100, this.nitro + 22);
          const pts = 100 * Math.min(this.combo, 5);
          this.score += pts;
          this.audio.playPickup(this.combo);
          this.callbacks.onAchievement({
            title: `+${pts} // ${orb.label.toUpperCase()}`,
            subtitle: `NITRO +22% · COMBO x${Math.min(this.combo, 5)}`,
            accent: orb.accent,
          });
        }
      }

      // Laser Barrier Obstacles
      if (this.invulnTimer > 0) this.invulnTimer -= rawDt;
      for (const ob of this.obstacles) {
        if (ob.hit) continue;
        if (this.pos.distanceToSquared(ob.pos) < 4.84) {
          ob.hit = true;
          ob.mesh.visible = false;
          if (this.invulnTimer <= 0) {
            this.shields--;
            this.combo = 0;
            this.vel.multiplyScalar(0.35);
            this.invulnTimer = 1.4;
            this.shakeTimer = 0.36;
            this.audio.playHit();
            this._v1.set(this.pos.x, 0.7, this.pos.z);
            for (let k = 0; k < 8; k++) this.spawnSmoke(this._v1, true);
            this.callbacks.onAchievement({
              title: `SHIELD HIT (${this.shields}/${MAX_SHIELDS})`,
              subtitle: 'AVOID RED LASER BARRIERS',
              accent: '#ff1b4b',
            });
            if (this.shields <= 0) this.triggerGameOver();
          }
        }
      }

      // Smooth Dynamic Camera (zero allocations!)
      const targetFov = boosting ? 78 : wantSlowMo ? 58 : 65;
      if (Math.abs(this.camera.fov - targetFov) > 0.08) {
        this.camera.fov = THREE.MathUtils.lerp(this.camera.fov, targetFov, rawDt * 6);
        this.camera.updateProjectionMatrix();
      }

      let sx = 0, sy = 0;
      if (this.shakeTimer > 0) {
        this.shakeTimer -= rawDt;
        sx = (Math.random() - 0.5) * 0.32;
        sy = (Math.random() - 0.5) * 0.24;
      }

      if (this.cameraPreset === 'showroom') {
        const a = this.elapsed * 0.35;
        this.camera.position.set(this.pos.x + Math.sin(a) * 6.5, 1.9, this.pos.z + Math.cos(a) * 6.5);
        this.camera.lookAt(this.pos.x, 0.8, this.pos.z);
      } else {
        const backDist = this.cameraPreset === 'drift' ? 8.0 : 9.4;
        const height = this.cameraPreset === 'drift' ? 2.55 : 3.6;
        const sideSwing = THREE.MathUtils.clamp(-vL * 0.22, -3.4, 3.4);
        this._v3.set(
          this.pos.x - nfX * backDist + nrX * sideSwing + sx,
          height + sy,
          this.pos.z - nfZ * backDist + nrZ * sideSwing
        );
        const lookDir = this.isReversing ? -6 : 14;
        this._v4.set(this.pos.x + nfX * lookDir, 1.25, this.pos.z + nfZ * lookDir);
        this.camPos.lerp(this._v3, Math.min(1, rawDt * 9));
        this.camLook.lerp(this._v4, Math.min(1, rawDt * 11));
        this.camera.position.copy(this.camPos);
        this.camera.lookAt(this.camLook);
      }

      const { rpmPct } = this.computeGear();
      this.audio.updateVehicleAudio({
        rpmPct,
        speedRatio: THREE.MathUtils.clamp(Math.abs(vF) / NITRO_MAX_SPEED, 0, 1),
        accelerating: throttle,
        boosting,
        braking: this.isBraking,
        drifting: this.isDrifting,
        reversing: this.isReversing,
        slipIntensity: THREE.MathUtils.clamp(Math.abs(vL) / 14, 0, 1),
        rainOn: this.rainEnabled,
        isDrone: this.vehicleType === 'drone',
        inGame: true,
      });
    } else if (this.mode === 'title') {
      const ang = this.elapsed * 0.36;
      const p = this.playerRoot.position;
      this.camera.position.set(p.x + Math.sin(ang) * 6.8, 1.9 + Math.sin(this.elapsed * 0.5) * 0.25, p.z + Math.cos(ang) * 6.8);
      this.camera.lookAt(p.x, 0.72, p.z);
      this.moonLight.position.set(p.x + 18, 34, p.z + 16);
      this.moonLight.target.position.set(p.x, 0, p.z);
      this.activeRig.update(this.elapsed, rawDt, 0, Math.sin(this.elapsed * 0.8) * 0.5, 0, false, false, false);
      this.audio.updateVehicleAudio({
        rpmPct: 12,
        speedRatio: 0,
        accelerating: false,
        boosting: false,
        braking: false,
        drifting: false,
        reversing: false,
        slipIntensity: 0,
        rainOn: this.rainEnabled,
        isDrone: this.vehicleType === 'drone',
        inGame: false,
      });
    } else {
      // Full-screen modals (paused/reading/portfolio/gameover): quiet audio & skip rain loop
      this.audio.updateVehicleAudio({
        rpmPct: 10,
        speedRatio: 0,
        accelerating: false,
        boosting: false,
        braking: false,
        drifting: false,
        reversing: false,
        slipIntensity: 0,
        rainOn: this.rainEnabled,
        isDrone: this.vehicleType === 'drone',
        inGame: false,
      });
      this.hudAccum += rawDt;
      if (this.hudAccum >= 0.25) {
        this.hudAccum = 0;
        this.emitHud();
      }
      return;
    }

    // Smoke & sparks update
    for (const sp of this.smokePool) {
      if (!sp.sprite.visible) continue;
      sp.life += rawDt;
      if (sp.life >= sp.maxLife) { sp.sprite.visible = false; continue; }
      const f = sp.life / sp.maxLife;
      sp.sprite.position.addScaledVector(sp.vel, rawDt);
      if (sp.isSpark) sp.vel.y -= 14 * rawDt;
      const m = sp.sprite.material as THREE.SpriteMaterial;
      m.opacity = (1 - f) * (sp.isSpark ? 0.95 : 0.38);
      sp.sprite.scale.setScalar(sp.isSpark ? 0.35 * (1 - f * 0.6) : 0.9 + f * 2.4);
    }

    // Rain wraps around camera (only updates active drawRange count!)
    if (this.rainEnabled) {
      const posAttr = this.rainGeo.getAttribute('position') as THREE.BufferAttribute;
      const arr = posAttr.array as Float32Array;
      const cp = this.camera.position;
      const activeVerts = this.rainGeo.drawRange.count;
      const activeLines = activeVerts > 0 ? Math.min(this.rainSpeed.length, activeVerts / 2) : this.rainSpeed.length;
      for (let i = 0; i < activeLines; i++) {
        const k = i * 6;
        const dy = this.rainSpeed[i] * rawDt;
        arr[k + 1] -= dy; arr[k + 4] -= dy;
        if (arr[k + 1] < -1) {
          const rx = cp.x + (Math.random() - 0.5) * 48;
          const rz = cp.z + (Math.random() - 0.5) * 48;
          const ry = 20 + Math.random() * 6;
          arr[k] = rx; arr[k + 1] = ry; arr[k + 2] = rz;
          arr[k + 3] = rx + 0.08; arr[k + 4] = ry + 0.72; arr[k + 5] = rz + 0.14;
        }
      }
      posAttr.needsUpdate = true;
    }

    this.speedLines.position.copy(this.camera.position);
    this.speedLines.rotation.copy(this.camera.rotation);
    (this.speedLines.material as THREE.LineBasicMaterial).opacity = THREE.MathUtils.lerp(
      (this.speedLines.material as THREE.LineBasicMaterial).opacity,
      boosting ? 0.45 : 0,
      rawDt * 8
    );

    this.renderer.info.reset();
    this.composer.render();

    // Adaptive quality frame-time governor with hysteresis (AUTO mode only!)
    const frameMs = rawDt * 1000;
    this.frameTimeSum += frameMs;
    this.frameTimeCount++;
    if (this.qualityCooldown > 0) this.qualityCooldown -= rawDt;

    this.fpsFrames++;
    this.fpsAccum += rawDt;
    if (this.fpsAccum >= 0.5) {
      this.currentFps = Math.round(this.fpsFrames / this.fpsAccum);
      const avgMs = this.frameTimeCount > 0 ? this.frameTimeSum / this.frameTimeCount : frameMs;
      this.frameTimeSum = 0;
      this.frameTimeCount = 0;
      this.fpsFrames = 0;
      this.fpsAccum = 0;

      if (this.quality === 'auto' && this.qualityCooldown <= 0 && this.mode === 'running') {
        if (avgMs > 36 && this.resolvedQuality !== 'performance') {
          this.lowPerfStreak++;
          this.highPerfStreak = 0;
          if (this.lowPerfStreak >= 4) {
            this.lowPerfStreak = 0;
            this.qualityCooldown = 6.0;
            this.applyResolvedQuality(this.resolvedQuality === 'high' ? 'balanced' : 'performance');
          }
        } else if (avgMs < 18.5 && this.resolvedQuality !== 'high') {
          this.highPerfStreak++;
          this.lowPerfStreak = 0;
          if (this.highPerfStreak >= 12) {
            this.highPerfStreak = 0;
            this.qualityCooldown = 8.0;
            this.applyResolvedQuality(this.resolvedQuality === 'performance' ? 'balanced' : 'high');
          }
        } else {
          this.lowPerfStreak = 0;
          this.highPerfStreak = 0;
        }
      }

      if (this.perfMonitor.isVisible) {
        const size = this.renderer.getDrawingBufferSize(this._v1 as unknown as THREE.Vector2);
        this.perfMonitor.update({
          fps: this.currentFps,
          frameMs: avgMs,
          drawCalls: this.renderer.info.render.calls,
          triangles: this.renderer.info.render.triangles,
          profile: this.resolvedQuality,
          autoMode: this.quality === 'auto',
          resolution: `${Math.round(size.x)}×${Math.round(size.y)}`,
          gpu: '',
        });
      }
    }

    this.hudAccum += rawDt;
    if (this.hudAccum >= 0.08) {
      this.hudAccum = 0;
      this.emitHud();
    }
  }

  public dispose(): void {
    cancelAnimationFrame(this.rafId);
    document.body.classList.remove('driving-active');
    window.removeEventListener('resize', this.onResizeBound);
    window.removeEventListener('keydown', this.onKeyDownBound);
    window.removeEventListener('keyup', this.onKeyUpBound);
    window.removeEventListener('deviceorientation', this.onOrientationBound);
    document.removeEventListener('visibilitychange', this.onVisibilityBound);
    document.removeEventListener('touchmove', this.onTouchMoveBound);

    this.scene.traverse((obj) => {
      if (obj instanceof THREE.Mesh || obj instanceof THREE.LineSegments || obj instanceof THREE.Sprite) {
        obj.geometry?.dispose();
        const mats = Array.isArray(obj.material) ? obj.material : [obj.material];
        for (const m of mats) {
          if (!m) continue;
          const anyM = m as unknown as Record<string, unknown>;
          ['map', 'roughnessMap', 'normalMap', 'aoMap', 'emissiveMap'].forEach((k) => {
            const tex = anyM[k];
            if (tex && typeof (tex as THREE.Texture).dispose === 'function') {
              (tex as THREE.Texture).dispose();
            }
          });
          m.dispose();
        }
      }
    });

    this.envTex?.dispose();
    this.softTex?.dispose();
    this.composer.renderTarget1.dispose();
    this.composer.renderTarget2.dispose();
    this.audio.dispose();
    this.perfMonitor.dispose();
    this.renderer.dispose();
  }
}
