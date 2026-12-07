import { FxaaPostProcess, PassPostProcess, type Camera, type Engine, type PostProcess } from "@babylonjs/core";

/**
 * The Display options (SCALABILITY.md) that act on the engine and the cameras rather than the world:
 * render resolution, frame rate limit and antialiasing.
 */

let renderScale = 1;

/**
 * Draws the world at `percent` of the screen's real pixels (devicePixelRatio counted: 100% is sharp
 * on a high-density screen). The HUD is HTML over the canvas, so it stays sharp whatever this is.
 * Kept across window resizes and moves to another screen (see main.ts).
 */
export function setRenderScale(engine: Engine, percent: number): void {
  renderScale = percent / 100;
  refreshRenderScale(engine);
}

/** Applies the render scale again, for a resize or a change of screen. */
export function refreshRenderScale(engine: Engine): void {
  const level = 1 / Math.max(0.25, window.devicePixelRatio * renderScale);
  if (engine.getHardwareScalingLevel() !== level) engine.setHardwareScalingLevel(level);
}

let frameInterval = 0;

/**
 * Caps the frame rate by skipping animation frames before the engine sees them, so a skipped frame
 * is no frame at all - every clock in the game (Babylon's delta time among them) just sees a longer
 * one. `fps` 0 is no cap: every frame the browser offers.
 */
export function setFrameLimit(engine: Engine, fps: number): void {
  frameInterval = fps > 0 ? 1000 / fps : 0;
  if (engine.customAnimationFrameRequester) return;
  let last = 0;
  engine.customAnimationFrameRequester = {
    requestAnimationFrame: (render: (time: number) => void) =>
      requestAnimationFrame(function tick(time: number): number | void {
        // A millisecond's slack, or a 60 Hz screen capped at 60 would drop every other frame on jitter.
        if (frameInterval > 0 && time - last < frameInterval - 1) return requestAnimationFrame(tick);
        last = time;
        render(time);
      }),
    cancelAnimationFrame: (id: number) => cancelAnimationFrame(id),
  } as unknown as Engine["customAnimationFrameRequester"];
}

export type AntialiasingMode = "off" | "fxaa" | "msaa";

export interface Antialiasing {
  setMode: (mode: AntialiasingMode) => void;
  /** Builds it again at the end of the cameras' post-process chains - after something else (ambient
   *  occlusion) added or took away post-processes of its own. */
  refresh: () => void;
  dispose: () => void;
}

/** MSAA samples, when it is on. */
const MSAA_SAMPLES = 4;

/**
 * Antialiasing for the given cameras. The canvas itself is made without any (core/engine.ts): with
 * post-processes in the chain - ambient occlusion's - the scene is drawn into a texture, not the
 * canvas, and the canvas's own multisampling did nothing. So:
 * - FXAA: a post-process at the end of each camera's chain.
 * - MSAA: the first post-process's texture multisampled (the one the scene is drawn into) - with
 *   none, a plain copy is added to have one.
 */
export function createAntialiasing(cameras: Camera[]): Antialiasing {
  let mode: AntialiasingMode = "off";
  let own: PostProcess[] = [];
  let sampled: PostProcess[] = [];

  function clear(): void {
    // Only those still in a chain: ambient occlusion going off has disposed its own already.
    for (const pp of sampled) if (cameras.some((camera) => camera._postProcesses.includes(pp))) pp.samples = 1;
    sampled = [];
    for (const pp of own) pp.dispose();
    own = [];
  }

  function build(): void {
    clear();
    for (const camera of cameras) {
      if (mode === "fxaa") own.push(new FxaaPostProcess("fxaa", 1, camera));
      else if (mode === "msaa") {
        const first = camera._postProcesses.find((pp): pp is PostProcess => !!pp);
        if (first) {
          first.samples = MSAA_SAMPLES;
          sampled.push(first);
        } else {
          const pass = new PassPostProcess("msaa", 1, camera);
          pass.samples = MSAA_SAMPLES;
          own.push(pass);
        }
      }
    }
  }

  return {
    setMode(next) {
      mode = next;
      build();
    },
    refresh: build,
    dispose: clear,
  };
}
