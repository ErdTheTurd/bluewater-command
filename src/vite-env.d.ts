/// <reference types="vite/client" />

interface Window {
  __BWC?: BwcSpawnDebug & {
    world: () => import('./sim/types').WorldState | null;
    start: (difficulty?: import('./sim/types').DifficultyId, seed?: number, mode?: import('./sim/types').GameModeId, mapId?: string) => void;
    setQuality: (q: import('./render/quality').QualityLevel) => void;
    ready: () => boolean;
    camera: () => import('./render/camera').Camera;
    focus: (x: number, y: number, zoom?: number) => void;
    cmd?: (raw: string) => unknown;
    queue?: (cmd: import('./sim/types').WorldCmd) => { ok: boolean; message: string };
    openCmd?: () => void;
    openShop?: () => void;
    openHelp?: () => void;
    perf?: () => {
      fps: number;
      frameMs: number;
      simMs: number;
      renderMs: number;
      quality: string;
    };
  };
}

interface BwcSpawnDebug {
  openSpawn?: () => void;
  spawnOpen?: () => boolean;
}
