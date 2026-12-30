import * as THREE from 'three';

export type ColorGradePreset = 'neo-noir' | 'blade-runner' | 'matrix' | 'clean';

/**
 * Custom GLSL Volumetric Light Shaft Material:
 * - Soft vertical attenuation (bright at lamp emitter, dissipates before ground)
 * - Fresnel edge feathering so cone edges NEVER look sharp/polygonal
 * - Scrolling misty rain noise drifting through the light cone
 */
export function createVolumetricBeamMaterial(
  colorHex: string,
  opacity = 0.16,
  noiseSpeed = 0.35
): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uColor: { value: new THREE.Color(colorHex) },
      uTime: { value: 0 },
      uOpacity: { value: opacity },
      uNoiseSpeed: { value: noiseSpeed },
    },
    vertexShader: /* glsl */ `
      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      void main() {
        vUv = uv;
        vec4 mvPos = modelViewMatrix * vec4(position, 1.0);
        vViewPos = -mvPos.xyz;
        vNormalView = normalize(normalMatrix * normal);
        gl_Position = projectionMatrix * mvPos;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform vec3 uColor;
      uniform float uTime;
      uniform float uOpacity;
      uniform float uNoiseSpeed;

      varying vec2 vUv;
      varying vec3 vNormalView;
      varying vec3 vViewPos;

      float hash(vec2 p) {
        return fract(sin(dot(p, vec2(127.1, 311.7))) * 43758.5453123);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        float a = hash(i);
        float b = hash(i + vec2(1.0, 0.0));
        float c = hash(i + vec2(0.0, 1.0));
        float d = hash(i + vec2(1.0, 1.0));
        return mix(mix(a, b, f.x), mix(c, d, f.x), f.y);
      }

      void main() {
        // Soft edge fade based on angle between view vector and cone normal
        vec3 viewDir = normalize(vViewPos);
        float facing = abs(dot(normalize(vNormalView), viewDir));
        float edgeFade = pow(facing, 1.75);

        // Smooth vertical fade: bright near emitter (top, uv.y=1), soft decay downward
        float vertFade = smoothstep(0.0, 0.55, vUv.y) * smoothstep(1.0, 0.84, vUv.y);

        // Subtle scrolling atmospheric rain-mist bands inside the shaft
        float n1 = noise(vec2(vUv.x * 6.0, vUv.y * 4.5 + uTime * uNoiseSpeed));
        float n2 = noise(vec2(vUv.x * 13.0 - uTime * 0.1, vUv.y * 8.0 + uTime * (uNoiseSpeed * 1.45)));
        float mist = 0.65 + 0.35 * (n1 * 0.65 + n2 * 0.35);

        float alpha = edgeFade * vertFade * mist * uOpacity;
        gl_FragColor = vec4(uColor * (1.2 + 0.5 * vUv.y), alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    blending: THREE.AdditiveBlending,
    side: THREE.DoubleSide,
  });
}

/**
 * Custom GLSL Planar Wet-Puddle Reflector Shader (plugged into Three.js `Reflector`).
 * Combines:
 * - Real-time mirror reflection of kiosks, core hologram rings, billboards & skyline
 * - Puddle mask so reflections concentrate naturally in standing rainwater puddles
 * - Multi-octave animated rain ripple distortion across the puddle surface
 * - Physically-inspired grazing-angle Fresnel boost
 */
export const WetPuddleReflectorShader = {
  name: 'WetPuddleReflectorShader',
  uniforms: {
    color: { value: null as THREE.Color | null },
    tDiffuse: { value: null as THREE.Texture | null },
    textureMatrix: { value: null as THREE.Matrix4 | null },
    uPuddleMask: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uRepeat: { value: 6.0 },
    uReflectStrength: { value: 0.72 },
  },
  vertexShader: /* glsl */ `
    uniform mat4 textureMatrix;
    varying vec4 vReflUv;
    varying vec2 vWorldUv;
    varying vec3 vWorldPos;

    void main() {
      vReflUv = textureMatrix * vec4(position, 1.0);
      vWorldUv = uv;
      vec4 wp = modelMatrix * vec4(position, 1.0);
      vWorldPos = wp.xyz;
      gl_Position = projectionMatrix * viewMatrix * wp;
    }
  `,
  fragmentShader: /* glsl */ `
    uniform vec3 color;
    uniform sampler2D tDiffuse;
    uniform sampler2D uPuddleMask;
    uniform float uTime;
    uniform float uRepeat;
    uniform float uReflectStrength;

    varying vec4 vReflUv;
    varying vec2 vWorldUv;
    varying vec3 vWorldPos;

    void main() {
      vec2 maskUv = vWorldUv * uRepeat;
      float puddle = texture2D(uPuddleMask, maskUv).r;

      // Subtle animated rain ripple distortion
      float rx = sin(vWorldPos.x * 5.2 + uTime * 3.1) * cos(vWorldPos.z * 4.7 - uTime * 2.4);
      float rz = cos(vWorldPos.x * 6.4 - uTime * 2.7) * sin(vWorldPos.z * 5.9 + uTime * 3.5);
      float rippleAmp = 0.0045 * (0.35 + 0.65 * puddle);

      vec4 projUv = vReflUv;
      projUv.x += rx * rippleAmp * projUv.w;
      projUv.y += rz * rippleAmp * projUv.w;

      vec3 refl = texture2DProj(tDiffuse, projUv).rgb;

      // Fresnel curve — glancing angles look dramatically wetter/more mirror-like
      vec3 viewDir = normalize(cameraPosition - vWorldPos);
      float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 2.8);

      // Combine puddle pool + thin damp asphalt sheen everywhere else
      float alpha = clamp((puddle * 0.85 + 0.14) * (0.38 + 0.62 * fresnel) * uReflectStrength, 0.0, 0.78);

      // Slightly tint & deepen reflected light like dark oil-wet concrete
      vec3 finalCol = refl * color;
      gl_FragColor = vec4(finalCol, alpha);
    }
  `,
};

/**
 * Post-Processing Cinematic Colour Grading ShaderPass:
 * - Split toning (shadows vs highlights)
 * - Filmic S-curve contrast & saturation lift
 * - Restrained radial chromatic aberration at viewport edges
 * - Subtle animated film grain + anamorphic vignette
 */
export const ColorGradeShader = {
  name: 'ColorGradeShader',
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uTime: { value: 0 },
    uShadowTint: { value: new THREE.Vector3(0.88, 0.96, 1.12) },
    uHighlightTint: { value: new THREE.Vector3(1.10, 0.97, 1.02) },
    uContrast: { value: 1.14 },
    uSaturation: { value: 1.18 },
    uAberration: { value: 0.0014 },
    uGrain: { value: 0.022 },
    uVignette: { value: 0.34 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main() {
      vUv = uv;
      gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
    }
  `,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uTime;
    uniform vec3 uShadowTint;
    uniform vec3 uHighlightTint;
    uniform float uContrast;
    uniform float uSaturation;
    uniform float uAberration;
    uniform float uGrain;
    uniform float uVignette;

    varying vec2 vUv;

    float rand(vec2 co) {
      return fract(sin(dot(co.xy, vec2(12.9898, 78.233))) * 43758.5453);
    }

    void main() {
      vec2 center = vUv - 0.5;
      float dist = length(center);

      // Micro radial chromatic aberration (strongest only near screen edges)
      vec2 offset = center * (uAberration * dist * 2.2);
      float r = texture2D(tDiffuse, vUv + offset).r;
      float g = texture2D(tDiffuse, vUv).g;
      float b = texture2D(tDiffuse, vUv - offset).b;
      vec3 col = vec3(r, g, b);

      // Filmic S-curve contrast around mid-gray
      col = (col - 0.5) * uContrast + 0.5;
      col = clamp(col, 0.0, 1.0);

      // Luma-weighted split toning (cool shadows, warm/magenta neon highlights)
      float luma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      vec3 tint = mix(uShadowTint, uHighlightTint, smoothstep(0.18, 0.78, luma));
      col *= tint;

      // Vibrance / Saturation control
      float finalLuma = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(finalLuma), col, uSaturation);

      // Soft cinematic lens vignette
      float vig = 1.0 - smoothstep(0.38, 0.92, dist) * uVignette;
      col *= vig;

      // Ultra-fine animated film grain
      float grain = (rand(vUv + fract(uTime * 0.37)) - 0.5) * uGrain;
      col += grain;

      gl_FragColor = vec4(clamp(col, 0.0, 1.0), 1.0);
    }
  `,
};

export interface GradeParams {
  shadowTint: [number, number, number];
  highlightTint: [number, number, number];
  contrast: number;
  saturation: number;
  aberration: number;
  grain: number;
  vignette: number;
}

export const COLOR_GRADE_PRESETS: Record<ColorGradePreset, GradeParams> = {
  'neo-noir': {
    shadowTint: [0.85, 0.96, 1.15],
    highlightTint: [1.12, 0.96, 1.05],
    contrast: 1.14,
    saturation: 1.2,
    aberration: 0.0014,
    grain: 0.022,
    vignette: 0.36,
  },
  'blade-runner': {
    shadowTint: [0.80, 1.02, 1.10],
    highlightTint: [1.22, 0.99, 0.84],
    contrast: 1.18,
    saturation: 1.24,
    aberration: 0.0018,
    grain: 0.028,
    vignette: 0.40,
  },
  matrix: {
    shadowTint: [0.82, 1.08, 0.94],
    highlightTint: [0.95, 1.16, 0.98],
    contrast: 1.20,
    saturation: 1.14,
    aberration: 0.0016,
    grain: 0.025,
    vignette: 0.38,
  },
  clean: {
    shadowTint: [1.0, 1.0, 1.0],
    highlightTint: [1.0, 1.0, 1.0],
    contrast: 1.04,
    saturation: 1.04,
    aberration: 0.0,
    grain: 0.0,
    vignette: 0.16,
  },
};

/**
 * Animated Wet-Water & Concentric Raindrop Ripple Overlay Shader for curved roads & city floor:
 * - Procedural standing rain puddles that catch cyan/magenta/amber grazing Fresnel reflections
 * - Live expanding concentric raindrop ripples across the wet surface!
 * - Zero UV seams, runs in 1 single draw call along the entire curved highway!
 */
export function createRainWaterOverlayMaterial(strength = 0.55, detail = 1.0): THREE.ShaderMaterial {
  return new THREE.ShaderMaterial({
    uniforms: {
      uTime: { value: 0 },
      uStrength: { value: strength },
      uDetail: { value: detail }, // 1.0 = full dual-octave ripples, 0.0 = lightweight mobile mode
    },
    vertexShader: /* glsl */ `
      varying vec3 vWorldPos;
      void main() {
        vec4 wp = modelMatrix * vec4(position, 1.0);
        vWorldPos = wp.xyz;
        gl_Position = projectionMatrix * viewMatrix * wp;
      }
    `,
    fragmentShader: /* glsl */ `
      uniform float uTime;
      uniform float uStrength;
      uniform float uDetail;
      varying vec3 vWorldPos;

      float hash21(vec2 p) {
        p = fract(p * vec2(123.34, 456.21));
        p += dot(p, p + 45.32);
        return fract(p.x * p.y);
      }

      float noise(vec2 p) {
        vec2 i = floor(p);
        vec2 f = fract(p);
        f = f * f * (3.0 - 2.0 * f);
        return mix(
          mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x),
          mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0, 1.0)), f.x),
          f.y
        );
      }

      float rippleCell(vec2 p, float t) {
        vec2 id = floor(p);
        vec2 gv = fract(p) - 0.5;
        float rnd = hash21(id);
        float phase = fract(t * 0.95 + rnd * 6.2831);
        float dist = length(gv);
        return smoothstep(0.03, 0.0, abs(dist - phase * 0.42)) * (1.0 - phase);
      }

      void main() {
        vec2 wp = vWorldPos.xz;
        float n = noise(wp * 0.085);
        if (uDetail > 0.5) {
          n = n * 0.65 + noise(wp * 0.22 + 4.2) * 0.35;
        }
        float puddle = smoothstep(0.45, 0.72, n);

        float ripples = 0.0;
        if (uDetail > 0.2) {
          ripples = rippleCell(wp * 0.78, uTime);
          if (uDetail > 0.65) {
            ripples += rippleCell(wp * 1.18 + vec2(17.3, 9.1), uTime * 1.18) * 0.8;
          }
          ripples *= (0.28 + 0.72 * puddle);
        }

        // Grazing-angle Fresnel neon glint on standing puddles
        vec3 viewDir = normalize(cameraPosition - vWorldPos);
        float fresnel = pow(1.0 - max(dot(viewDir, vec3(0.0, 1.0, 0.0)), 0.0), 3.4);

        // Realistic cyan/magenta/indigo wet city reflection tint
        float neonMix = 0.5 + 0.5 * sin(wp.x * 0.028 + wp.y * 0.022);
        vec3 reflTint = mix(vec3(0.06, 0.46, 0.76), vec3(0.72, 0.14, 0.46), neonMix);
        vec3 waterCol = reflTint * (0.20 + 0.76 * fresnel) + vec3(0.74, 0.9, 1.0) * ripples * 0.54;

        float alpha = clamp((puddle * (0.13 + 0.34 * fresnel) + ripples * 0.16) * uStrength, 0.0, 0.5);
        gl_FragColor = vec4(waterCol, alpha);
      }
    `,
    transparent: true,
    depthWrite: false,
    side: THREE.FrontSide,
  });
}
