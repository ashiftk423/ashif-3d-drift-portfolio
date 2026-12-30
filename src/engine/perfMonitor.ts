import type * as THREE from 'three';

export interface PerfStats {
  fps: number;
  frameMs: number;
  drawCalls: number;
  triangles: number;
  profile: string;
  autoMode: boolean;
  resolution: string;
  gpu: string;
}

/**
 * Lightweight dev-only performance monitor.
 * Enabled automatically only when `import.meta.env.DEV` or URL includes `?perf=1`.
 * Toggle visibility anytime in dev with F3. Completely invisible to normal visitors.
 */
export class DevPerfMonitor {
  private el: HTMLDivElement | null = null;
  private enabled = false;
  private visible = false;
  private gpuName = 'Unknown GPU';

  constructor(renderer: THREE.WebGLRenderer) {
    const params = typeof window !== 'undefined' ? new URLSearchParams(window.location.search) : null;
    this.enabled = Boolean(import.meta.env.DEV || params?.get('perf') === '1');
    if (!this.enabled) return;

    try {
      const gl = renderer.getContext();
      const dbg = gl.getExtension('WEBGL_debug_renderer_info');
      if (dbg) {
        this.gpuName = String(gl.getParameter(dbg.UNMASKED_RENDERER_WEBGL)).slice(0, 56);
      } else {
        this.gpuName = String(gl.getParameter(gl.RENDERER)).slice(0, 56);
      }
    } catch {
      this.gpuName = 'WebGL';
    }

    const div = document.createElement('div');
    div.id = 'dev-perf-monitor';
    div.style.cssText = [
      'position:fixed',
      'top:58px',
      'right:14px',
      'z-index:999',
      'pointer-events:none',
      'font:11px/1.45 "JetBrains Mono", monospace',
      'background:rgba(4,9,18,0.88)',
      'color:#9ef2ff',
      'border:1px solid rgba(0,240,255,0.45)',
      'padding:8px 10px',
      'white-space:pre',
      'display:none',
    ].join(';');
    document.body.appendChild(div);
    this.el = div;
  }

  public get isAvailable(): boolean {
    return this.enabled;
  }

  public get isVisible(): boolean {
    return this.visible;
  }

  public toggle(): void {
    if (!this.el) return;
    this.visible = !this.visible;
    this.el.style.display = this.visible ? 'block' : 'none';
  }

  public update(stats: PerfStats): void {
    if (!this.el || !this.visible) return;
    this.el.textContent =
      `PERF [F3] ${stats.autoMode ? 'AUTO:' : ''}${stats.profile.toUpperCase()}\n` +
      `FPS: ${stats.fps} (${stats.frameMs.toFixed(1)} ms)\n` +
      `DC:  ${stats.drawCalls}  TRI: ${(stats.triangles / 1000).toFixed(1)}k\n` +
      `RES: ${stats.resolution}\n` +
      `GPU: ${this.gpuName}`;
  }

  public dispose(): void {
    this.el?.remove();
    this.el = null;
  }
}
