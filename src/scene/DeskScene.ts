import * as THREE from "three";
import type { ChromaKeyMode } from "../types/settings";

export type HitZone = "head" | "body" | "desk" | "none";

const CHROMA_COLORS: Record<Exclude<ChromaKeyMode, "none">, number> = {
  green: 0x00ff00,
  blue: 0x0000ff,
  magenta: 0xff00ff,
};

export class DeskScene {
  public readonly scene = new THREE.Scene();
  public readonly camera: THREE.PerspectiveCamera;
  public readonly renderer: THREE.WebGLRenderer;

  private readonly raycaster = new THREE.Raycaster();
  private readonly ndc = new THREE.Vector2();
  private chromaMode: ChromaKeyMode = "none";

  constructor(private readonly canvas: HTMLCanvasElement) {
    this.renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      stencil: true,
      powerPreference: "low-power",
      premultipliedAlpha: false,
    });
    this.renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));
    this.renderer.shadowMap.enabled = true;
    this.renderer.shadowMap.type = THREE.PCFSoftShadowMap;
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.toneMappingExposure = 1.28;
    this.renderer.setClearColor(0x000000, 0);

    this.camera = new THREE.PerspectiveCamera(34, 540 / 390, 0.1, 30);
    // Elevated miniature-diorama camera framing full 104-key desk + mouse + enlarged rainbow bloom halo cleanly
    this.camera.position.set(0.0, 1.66, 3.3);
    this.camera.lookAt(0.0, 0.47, 0.02);

    this.setupLights();
    this.resize();
  }

  private setupLights(): void {
    // Bright, airy sky/ground ambient bounce so plush fur & face stay luminous
    const hemi = new THREE.HemisphereLight(0xffffff, 0x9aa6c4, 1.65);
    this.scene.add(hemi);

    // Warm bright studio key light from front-left-top
    const key = new THREE.DirectionalLight(0xfff9f0, 1.75);
    key.position.set(-1.5, 3.3, 2.5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 9;
    key.shadow.camera.left = -1.7;
    key.shadow.camera.right = 1.7;
    key.shadow.camera.top = 1.7;
    key.shadow.camera.bottom = -1.2;
    key.shadow.bias = -0.0005;
    this.scene.add(key);

    // Gentle front-right fill light to lift facial & under-chin shadows cleanly
    const fill = new THREE.DirectionalLight(0xfffcf5, 0.72);
    fill.position.set(1.6, 1.8, 2.8);
    this.scene.add(fill);

    // Crisp rim light from behind-right to separate fuzzy silhouette from any wallpaper
    const rim = new THREE.DirectionalLight(0xc8dcff, 0.9);
    rim.position.set(2.0, 2.2, -1.8);
    this.scene.add(rim);
  }

  public setChromaKey(mode: ChromaKeyMode): void {
    this.chromaMode = mode;
    if (mode === "none") {
      this.renderer.setClearColor(0x000000, 0);
      this.canvas.style.opacity = "";
    } else {
      this.renderer.setClearColor(CHROMA_COLORS[mode], 1);
      this.canvas.style.opacity = "1";
    }
  }

  public setOpacity(opacity: number): void {
    if (this.chromaMode !== "none") {
      this.canvas.style.opacity = "1";
      return;
    }
    this.canvas.style.opacity = String(THREE.MathUtils.clamp(opacity, 0.2, 1.0));
  }

  public resize(): void {
    const w = Math.max(1, window.innerWidth);
    const h = Math.max(1, window.innerHeight);
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setSize(w, h, false);
  }

  /**
   * Raycast at normalized window coordinates u in [0,1] (left->right), v in [0,1] (top->bottom).
   */
  public hitTestNormalized(u: number, v: number, targets: THREE.Object3D[]): HitZone {
    if (u < 0 || u > 1 || v < 0 || v > 1) return "none";
    this.ndc.set(u * 2 - 1, -(v * 2 - 1));
    this.raycaster.setFromCamera(this.ndc, this.camera);
    const hits = this.raycaster.intersectObjects(targets, true);
    if (hits.length === 0) return "none";

    const first = hits[0];
    let cur: THREE.Object3D | null = first.object;
    while (cur) {
      const zone = cur.userData?.hitZone as HitZone | undefined;
      if (zone) {
        // For external FBX/GLB models with a single combined SkinnedMesh, distinguish head via hit Y height
        const headThreshold = cur.userData?.headThresholdY as number | undefined;
        if (zone === "body" && typeof headThreshold === "number" && first.point.y >= headThreshold) {
          return "head";
        }
        return zone;
      }
      cur = cur.parent;
    }
    return "body";
  }

  public render(): void {
    this.renderer.render(this.scene, this.camera);
  }

  public dispose(): void {
    this.renderer.dispose();
  }
}
