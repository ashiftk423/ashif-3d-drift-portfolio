import * as THREE from 'three';
import { createVolumetricBeamMaterial } from './shaders';

export interface VehicleRig {
  root: THREE.Group;
  rearLeftWheel: THREE.Vector3;
  rearRightWheel: THREE.Vector3;
  update: (
    time: number,
    dt: number,
    speed: number,
    steer: number,
    driftAngle: number,
    boosting: boolean,
    braking: boolean,
    sliding: boolean
  ) => void;
}

const hdrBasic = (hex: string, intensity = 1): THREE.MeshBasicMaterial =>
  new THREE.MeshBasicMaterial({
    color: new THREE.Color(hex).multiplyScalar(intensity),
    toneMapped: false,
  });

/**
 * Builds a single high-detail automotive alloy wheel assembly:
 * - Wide low-profile rubber tire
 * - Deep-dish machined metallic barrel
 * - 5 twin-spoke alloy star pattern + center lock lug nut
 * - Slotted steel brake rotor + fixed glowing Brembo-style caliper
 */
interface SharedWheelGeos {
  tire: THREE.CylinderGeometry;
  lip: THREE.TorusGeometry;
  barrel: THREE.CylinderGeometry;
  rotor: THREE.CylinderGeometry;
  spoke: THREE.BoxGeometry;
  hub: THREE.CylinderGeometry;
  caliper: THREE.BoxGeometry;
  rotorMat: THREE.MeshStandardMaterial;
}

function buildAlloyWheel(
  isLeft: boolean,
  geos: SharedWheelGeos,
  tireMat: THREE.Material,
  alloyMat: THREE.Material,
  darkRimMat: THREE.Material,
  caliperMat: THREE.Material,
  accentMat: THREE.Material
): { pivot: THREE.Group; spin: THREE.Group } {
  const pivot = new THREE.Group();
  const spin = new THREE.Group();
  pivot.add(spin);
  const sideSign = isLeft ? -1 : 1;

  const tire = new THREE.Mesh(geos.tire, tireMat);
  tire.castShadow = true;
  tire.receiveShadow = true;
  spin.add(tire);

  const lip = new THREE.Mesh(geos.lip, alloyMat);
  lip.position.x = sideSign * 0.145;
  spin.add(lip);

  spin.add(new THREE.Mesh(geos.barrel, darkRimMat));

  const rotor = new THREE.Mesh(geos.rotor, geos.rotorMat);
  rotor.position.x = sideSign * 0.04;
  spin.add(rotor);

  // Batch all 10 spokes into 1 single InstancedMesh draw call per wheel (cuts 36 draw calls!)
  const spokeInst = new THREE.InstancedMesh(geos.spoke, alloyMat, 10);
  const d = new THREE.Object3D();
  let sIdx = 0;
  for (let i = 0; i < 5; i++) {
    const baseAngle = (i / 5) * Math.PI * 2;
    for (const spread of [-0.14, 0.14]) {
      const a = baseAngle + spread;
      d.position.set(sideSign * 0.135, Math.cos(a) * 0.14, Math.sin(a) * 0.14);
      d.rotation.set(-a, 0, 0);
      d.updateMatrix();
      spokeInst.setMatrixAt(sIdx++, d.matrix);
    }
  }
  spin.add(spokeInst);

  const hub = new THREE.Mesh(geos.hub, accentMat);
  hub.position.x = sideSign * 0.13;
  spin.add(hub);

  const caliper = new THREE.Mesh(geos.caliper, caliperMat);
  caliper.position.set(sideSign * 0.065, 0.09, -0.15);
  pivot.add(caliper);

  return { pivot, spin };
}

/**
 * Showroom-Detail Cyberpunk Sports Coupe ("INTERCEPTOR-X")
 * - Deep metallic midnight-slate clearcoat paint (balanced reflections, never chrome washout)
 * - Carbon front splitter, flared fenders, sculpted hood vent, mirrors, rear diffuser & GT wing
 * - 4 detailed 5-twin-spoke alloy wheels + brake rotors + calipers + steerable front axle
 * - Real ground contact shadow decal + crisp headlights + reactive HDR brake light flare
 */
export function buildCyberCar(
  metalMat: THREE.Material,
  contactShadowTex: THREE.CanvasTexture
): VehicleRig {
  const root = new THREE.Group();
  const bodyTilt = new THREE.Group();
  root.add(bodyTilt);

  // Deep glossy automotive clearcoat paint (balanced reflections!)
  const paintMat = new THREE.MeshPhysicalMaterial({
    color: '#111b2d',
    roughness: 0.24,
    metalness: 0.78,
    clearcoat: 1.0,
    clearcoatRoughness: 0.14,
    envMapIntensity: 1.25,
  });

  const carbonMat = new THREE.MeshStandardMaterial({
    color: '#0e1218',
    roughness: 0.42,
    metalness: 0.45,
    envMapIntensity: 0.9,
  });

  const glassMat = new THREE.MeshPhysicalMaterial({
    color: '#071422',
    roughness: 0.05,
    metalness: 0.65,
    clearcoat: 1.0,
    envMapIntensity: 1.6,
  });

  const tireMat = new THREE.MeshStandardMaterial({ color: '#0d1015', roughness: 0.78, metalness: 0.1 });
  const alloyMat = new THREE.MeshStandardMaterial({ color: '#c8d4e3', roughness: 0.18, metalness: 0.95, envMapIntensity: 1.5 });
  const darkRimMat = new THREE.MeshStandardMaterial({ color: '#1a202c', roughness: 0.35, metalness: 0.8 });
  const caliperMat = new THREE.MeshStandardMaterial({
    color: '#ff2255',
    emissive: '#ff1144',
    emissiveIntensity: 0.45,
    roughness: 0.25,
    metalness: 0.5,
  });
  const cyanMat = hdrBasic('#00f0ff', 2.0);
  const headlightMat = hdrBasic('#eef9ff', 2.5);
  const brakeMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#ff1b4b').multiplyScalar(1.8),
    toneMapped: false,
  });
  const amberMat = hdrBasic('#ffaa00', 2.0);

  // Soft baked contact shadow under chassis so car feels heavy & physically planted
  const shadowDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(3.1, 5.4),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.82,
      depthWrite: false,
    })
  );
  shadowDecal.rotation.x = -Math.PI / 2;
  shadowDecal.position.y = 0.03;
  root.add(shadowDecal);

  // Carbon aerodynamic under-tray & wide front splitter
  const tray = new THREE.Mesh(new THREE.BoxGeometry(2.04, 0.12, 4.45), carbonMat);
  tray.position.set(0, 0.19, -0.02);
  tray.castShadow = true;
  bodyTilt.add(tray);

  const splitter = new THREE.Mesh(new THREE.BoxGeometry(2.14, 0.06, 0.55), carbonMat);
  splitter.position.set(0, 0.16, -2.22);
  bodyTilt.add(splitter);

  // Main low wedge body tub
  const tub = new THREE.Mesh(new THREE.BoxGeometry(1.94, 0.44, 4.18), paintMat);
  tub.position.set(0, 0.44, 0);
  tub.castShadow = true;
  tub.receiveShadow = true;
  bodyTilt.add(tub);

  // Flared front & rear wide-body fenders wrapping wheel arches
  for (const sx of [-1.02, 1.02]) {
    const fFront = new THREE.Mesh(new THREE.BoxGeometry(0.18, 0.36, 1.2), paintMat);
    fFront.position.set(sx, 0.46, -1.32);
    fFront.castShadow = true;
    bodyTilt.add(fFront);

    const fRear = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.42, 1.38), paintMat);
    fRear.position.set(sx, 0.52, 1.28);
    fRear.castShadow = true;
    bodyTilt.add(fRear);

    // Sculpted side intake trim & aero mirror
    const intake = new THREE.Mesh(new THREE.BoxGeometry(0.08, 0.24, 0.65), carbonMat);
    intake.position.set(sx * 0.96, 0.48, 0.42);
    bodyTilt.add(intake);

    const mirror = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.08, 0.16), paintMat);
    mirror.position.set(sx * 0.98, 0.82, -0.62);
    bodyTilt.add(mirror);

    // Subtle glowing cyan side-skirt LED rail
    const skirtLed = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.045, 2.2), cyanMat);
    skirtLed.position.set(sx * 1.01, 0.18, -0.02);
    bodyTilt.add(skirtLed);
  }

  // Sculpted hood + recessed carbon extractor vent
  const hood = new THREE.Mesh(new THREE.BoxGeometry(1.72, 0.18, 1.55), paintMat);
  hood.position.set(0, 0.67, -1.25);
  hood.rotation.x = 0.09;
  hood.castShadow = true;
  bodyTilt.add(hood);

  const hoodVent = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.06, 0.55), carbonMat);
  hoodVent.position.set(0, 0.74, -1.36);
  hoodVent.rotation.x = 0.09;
  bodyTilt.add(hoodVent);

  // Tinted sleek cockpit greenhouse + roof scoop
  const cabin = new THREE.Mesh(new THREE.BoxGeometry(1.48, 0.42, 1.88), glassMat);
  cabin.position.set(0, 0.88, 0.14);
  cabin.castShadow = true;
  bodyTilt.add(cabin);

  const roof = new THREE.Mesh(new THREE.BoxGeometry(1.36, 0.08, 1.15), paintMat);
  roof.position.set(0, 1.1, 0.16);
  roof.castShadow = true;
  bodyTilt.add(roof);

  // Rear fastback louvers
  const fastback = new THREE.Mesh(new THREE.BoxGeometry(1.46, 0.16, 1.12), carbonMat);
  fastback.position.set(0, 0.82, 1.28);
  fastback.rotation.x = -0.22;
  bodyTilt.add(fastback);

  // Aggressive carbon GT wing with dual CNC endplates
  const wing = new THREE.Mesh(new THREE.BoxGeometry(2.22, 0.06, 0.46), carbonMat);
  wing.position.set(0, 1.14, 1.94);
  wing.castShadow = true;
  bodyTilt.add(wing);
  for (const sx of [-1.12, 1.12]) {
    const endplate = new THREE.Mesh(new THREE.BoxGeometry(0.05, 0.24, 0.54), paintMat);
    endplate.position.set(sx, 1.14, 1.94);
    bodyTilt.add(endplate);
  }
  for (const sx of [-0.62, 0.62]) {
    const strut = new THREE.Mesh(new THREE.BoxGeometry(0.07, 0.46, 0.22), metalMat);
    strut.position.set(sx, 0.9, 1.86);
    bodyTilt.add(strut);
  }

  // Rear diffuser fins + quad titanium exhaust tips
  for (let i = -2; i <= 2; i++) {
    const fin = new THREE.Mesh(new THREE.BoxGeometry(0.04, 0.18, 0.28), carbonMat);
    fin.position.set(i * 0.26, 0.22, 2.08);
    bodyTilt.add(fin);
  }
  const exhaustFlames: THREE.Mesh[] = [];
  const flameMat = new THREE.MeshBasicMaterial({
    color: new THREE.Color('#00f0ff').multiplyScalar(2.4),
    transparent: true,
    opacity: 0.78,
    blending: THREE.AdditiveBlending,
    depthWrite: false,
    toneMapped: false,
  });
  const flameGeo = new THREE.ConeGeometry(0.11, 0.85, 8);
  flameGeo.rotateX(Math.PI / 2);
  flameGeo.translate(0, 0, 0.42);
  for (const ex of [-0.66, -0.42, 0.42, 0.66]) {
    const pipeGeo = new THREE.CylinderGeometry(0.075, 0.085, 0.22, 12);
    pipeGeo.rotateX(Math.PI / 2);
    const pipe = new THREE.Mesh(pipeGeo, alloyMat);
    pipe.position.set(ex, 0.26, 2.12);
    bodyTilt.add(pipe);

    if (Math.abs(ex) > 0.5) {
      const f = new THREE.Mesh(flameGeo, flameMat);
      f.position.set(ex, 0.26, 2.2);
      bodyTilt.add(f);
      exhaustFlames.push(f);
    }
  }

  // Full-width HDR taillight signature + rear center brake bar + corner amber drift indicators
  const tailBar = new THREE.Mesh(new THREE.BoxGeometry(1.92, 0.095, 0.08), brakeMat);
  tailBar.position.set(0, 0.56, 2.12);
  bodyTilt.add(tailBar);

  const driftLeds: THREE.Mesh[] = [];
  for (const sx of [-0.88, 0.88]) {
    const ind = new THREE.Mesh(new THREE.BoxGeometry(0.24, 0.055, 0.085), amberMat);
    ind.position.set(sx, 0.46, 2.12);
    bodyTilt.add(ind);
    driftLeds.push(ind);
  }

  // Twin aggressive LED headlights + subtle forward volumetric beams
  for (const sx of [-0.68, 0.68]) {
    const hl = new THREE.Mesh(new THREE.BoxGeometry(0.42, 0.065, 0.08), headlightMat);
    hl.position.set(sx, 0.48, -2.1);
    bodyTilt.add(hl);
  }

  const headSpot = new THREE.SpotLight('#c8ecff', 18, 58, Math.PI * 0.26, 0.55, 1.25);
  headSpot.position.set(0, 0.65, -2.0);
  headSpot.target.position.set(0, 0, -28);
  bodyTilt.add(headSpot, headSpot.target);

  // Dynamic rear crimson brake glow reflected onto the wet asphalt
  const brakeLight = new THREE.PointLight('#ff1b4b', 7, 13, 1.5);
  brakeLight.position.set(0, 0.6, 2.85);
  bodyTilt.add(brakeLight);

  // Subtle cyan underglow pool (balanced — never washes out asphalt texture)
  const underGlow = new THREE.Mesh(
    new THREE.PlaneGeometry(1.9, 3.8),
    new THREE.MeshBasicMaterial({
      color: '#00f0ff',
      transparent: true,
      opacity: 0.16,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
    })
  );
  underGlow.rotation.x = -Math.PI / 2;
  underGlow.position.y = 0.045;
  root.add(underGlow);

  // Shared wheel geometries & rotor material (1 allocation for all 4 wheels!)
  const wheelGeos: SharedWheelGeos = {
    tire: new THREE.CylinderGeometry(0.39, 0.39, 0.32, 24).rotateZ(Math.PI / 2) as THREE.CylinderGeometry,
    lip: new THREE.TorusGeometry(0.28, 0.025, 8, 24).rotateY(Math.PI / 2) as THREE.TorusGeometry,
    barrel: new THREE.CylinderGeometry(0.275, 0.275, 0.27, 20).rotateZ(Math.PI / 2) as THREE.CylinderGeometry,
    rotor: new THREE.CylinderGeometry(0.2, 0.2, 0.05, 18).rotateZ(Math.PI / 2) as THREE.CylinderGeometry,
    spoke: new THREE.BoxGeometry(0.032, 0.24, 0.028),
    hub: new THREE.CylinderGeometry(0.068, 0.075, 0.06, 12).rotateZ(Math.PI / 2) as THREE.CylinderGeometry,
    caliper: new THREE.BoxGeometry(0.11, 0.18, 0.11),
    rotorMat: new THREE.MeshStandardMaterial({ color: '#8896a8', roughness: 0.35, metalness: 0.9 }),
  };

  // Dual soft Fresnel-feathered volumetric headlight cones projecting forward along -Z!
  const beamConeGeo = new THREE.ConeGeometry(1.45, 9.5, 16, 1, true);
  // Tip at headlight (z = 0), wide end projecting forward (-Z) & slightly downward
  beamConeGeo.rotateX(Math.PI / 2);
  beamConeGeo.translate(0, 0, -4.75);
  const beamConeMat = createVolumetricBeamMaterial('#c8ecff', 0.14, 0.22);
  for (const sx of [-0.68, 0.68]) {
    const bc = new THREE.Mesh(beamConeGeo, beamConeMat);
    bc.position.set(sx, 0.44, -2.1);
    bc.rotation.x = -0.05;
    bodyTilt.add(bc);
  }

  // 4 Detailed 5-Twin-Spoke Alloy Wheels (shared geometries + instanced spokes!)
  const fl = buildAlloyWheel(true, wheelGeos, tireMat, alloyMat, darkRimMat, caliperMat, cyanMat);
  const fr = buildAlloyWheel(false, wheelGeos, tireMat, alloyMat, darkRimMat, caliperMat, cyanMat);
  const rl = buildAlloyWheel(true, wheelGeos, tireMat, alloyMat, darkRimMat, caliperMat, cyanMat);
  const rr = buildAlloyWheel(false, wheelGeos, tireMat, alloyMat, darkRimMat, caliperMat, cyanMat);

  fl.pivot.position.set(-1.04, 0.39, -1.34);
  fr.pivot.position.set(1.04, 0.39, -1.34);
  rl.pivot.position.set(-1.06, 0.39, 1.28);
  rr.pivot.position.set(1.06, 0.39, 1.28);
  root.add(fl.pivot, fr.pivot, rl.pivot, rr.pivot);

  const update = (
    time: number,
    dt: number,
    speed: number,
    steer: number,
    driftAngle: number,
    boosting: boolean,
    braking: boolean,
    sliding: boolean
  ) => {
    // Spin all 4 wheels proportional to road speed
    const wheelDelta = (speed * dt) / 0.39;
    fl.spin.rotation.x -= wheelDelta;
    fr.spin.rotation.x -= wheelDelta;
    rl.spin.rotation.x -= wheelDelta;
    rr.spin.rotation.x -= wheelDelta;

    // Front wheels steer & counter-steer visibly during high-speed drifts!
    const steerAngle = THREE.MathUtils.clamp(-steer * 0.42 + driftAngle * 0.55, -0.52, 0.52);
    fl.pivot.rotation.y = steerAngle;
    fr.pivot.rotation.y = steerAngle;

    // Realistic suspension body roll & squat/dive
    const targetRoll = THREE.MathUtils.clamp(-steer * 0.095 - driftAngle * 0.11, -0.15, 0.15);
    const targetPitch = boosting ? 0.032 : braking ? -0.045 : 0;
    bodyTilt.rotation.z = THREE.MathUtils.lerp(bodyTilt.rotation.z, targetRoll, Math.min(1, dt * 10));
    bodyTilt.rotation.x = THREE.MathUtils.lerp(bodyTilt.rotation.x, targetPitch, Math.min(1, dt * 10));

    // Brake light flare (bright crimson overdrive when braking or drifting!)
    const hotBrake = braking || Math.abs(driftAngle) > 0.12;
    brakeMat.color.set('#ff1b4b').multiplyScalar(hotBrake ? 4.2 : 1.75);
    brakeLight.intensity = hotBrake ? 16 : 6.5;

    // Drift corner amber hazard pulse
    const pulse = Math.abs(driftAngle) > 0.12 && Math.sin(time * 24) > 0;
    driftLeds.forEach((m) => (m.visible = pulse || braking));

    // Exhaust flames
    const flicker = 0.85 + Math.sin(time * 52) * 0.18;
    const fLen = (boosting ? 2.4 : hotBrake ? 0.4 : 0.72) * flicker;
    exhaustFlames.forEach((f) => f.scale.set(boosting ? 1.4 : 0.9, boosting ? 1.4 : 0.9, fLen));
    flameMat.color.set(boosting ? '#ffaa00' : '#00f0ff').multiplyScalar(boosting ? 3.2 : 2.1);

    // Optional squat when ducking
    const ty = sliding ? 0.72 : 1.0;
    root.scale.y = THREE.MathUtils.lerp(root.scale.y, ty, Math.min(1, dt * 14));
  };

  return {
    root,
    rearLeftWheel: new THREE.Vector3(-1.06, 0.04, 1.28),
    rearRightWheel: new THREE.Vector3(1.06, 0.04, 1.28),
    update,
  };
}

/**
 * Quad-Rotor Recon Drone ("AMY-DRONE") — Project Amy tribute!
 */
export function buildReconDrone(
  metalMat: THREE.Material,
  contactShadowTex: THREE.CanvasTexture
): VehicleRig {
  const root = new THREE.Group();
  const hoverPivot = new THREE.Group();
  hoverPivot.position.y = 1.1;
  root.add(hoverPivot);

  const shadowDecal = new THREE.Mesh(
    new THREE.PlaneGeometry(2.8, 2.8),
    new THREE.MeshBasicMaterial({
      map: contactShadowTex,
      transparent: true,
      opacity: 0.52,
      depthWrite: false,
    })
  );
  shadowDecal.rotation.x = -Math.PI / 2;
  shadowDecal.position.y = 0.03;
  root.add(shadowDecal);

  const shellMat = new THREE.MeshStandardMaterial({
    color: '#182436',
    roughness: 0.22,
    metalness: 0.88,
    envMapIntensity: 1.4,
  });

  const core = new THREE.Mesh(new THREE.OctahedronGeometry(0.68, 1), shellMat);
  core.scale.set(1.25, 0.48, 1.5);
  core.castShadow = true;
  hoverPivot.add(core);

  const eyeRing = new THREE.Mesh(new THREE.TorusGeometry(0.24, 0.04, 10, 20), hdrBasic('#ff2e93', 2.8));
  eyeRing.position.set(0, 0.06, 0.92);
  hoverPivot.add(eyeRing);

  const coreEye = new THREE.Mesh(new THREE.SphereGeometry(0.14, 14, 14), hdrBasic('#00f0ff', 3.0));
  coreEye.position.set(0, 0.06, 0.9);
  hoverPivot.add(coreEye);

  const rotors: THREE.Object3D[] = [];
  const cyanNeon = hdrBasic('#00f0ff', 2.2);
  for (const [ax, az] of [[-1.12, -0.82], [1.12, -0.82], [-1.12, 0.82], [1.12, 0.82]]) {
    const arm = new THREE.Mesh(new THREE.BoxGeometry(Math.abs(ax) * 1.15, 0.1, 0.16), metalMat);
    arm.position.set(ax * 0.48, 0.04, az * 0.48);
    arm.rotation.y = Math.atan2(ax, az);
    hoverPivot.add(arm);

    const shroud = new THREE.Mesh(new THREE.TorusGeometry(0.46, 0.045, 8, 22), cyanNeon);
    shroud.rotation.x = Math.PI / 2;
    shroud.position.set(ax, 0.1, az);
    hoverPivot.add(shroud);

    const bg = new THREE.Group();
    bg.position.set(ax, 0.12, az);
    const b1 = new THREE.Mesh(new THREE.BoxGeometry(0.84, 0.02, 0.1), metalMat);
    const b2 = b1.clone();
    b2.rotation.y = Math.PI / 2;
    bg.add(b1, b2);
    hoverPivot.add(bg);
    rotors.push(bg);
  }

  const headSpot = new THREE.SpotLight('#8ee8ff', 14, 52, Math.PI * 0.28, 0.55, 1.3);
  headSpot.position.set(0, 0.1, -0.9);
  headSpot.target.position.set(0, -1.2, -26);
  hoverPivot.add(headSpot, headSpot.target);

  const update = (
    time: number,
    dt: number,
    _speed: number,
    steer: number,
    driftAngle: number,
    boosting: boolean,
    _braking: boolean,
    sliding: boolean
  ) => {
    for (let i = 0; i < rotors.length; i++) {
      rotors[i].rotation.y += (i % 2 === 0 ? 1 : -1) * dt * (boosting ? 48 : 30);
    }
    const targetY = sliding ? 0.58 : 1.12 + Math.sin(time * 4.5) * 0.1;
    hoverPivot.position.y = THREE.MathUtils.lerp(hoverPivot.position.y, targetY, Math.min(1, dt * 12));
    hoverPivot.rotation.z = THREE.MathUtils.lerp(hoverPivot.rotation.z, -steer * 0.28 - driftAngle * 0.2, Math.min(1, dt * 10));
  };

  return {
    root,
    rearLeftWheel: new THREE.Vector3(-0.8, 0.05, 0.8),
    rearRightWheel: new THREE.Vector3(0.8, 0.05, 0.8),
    update,
  };
}
