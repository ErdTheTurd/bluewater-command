/// <reference types="vite/client" />

interface Window {
  __BWC?: {
    world: () => import('./sim/types').WorldState | null;
    start: (difficulty?: import('./sim/types').DifficultyId) => void;
    setQuality: (q: import('./render/quality').QualityLevel) => void;
  };
}
