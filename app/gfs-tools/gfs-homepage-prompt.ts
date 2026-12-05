import { generateGuiScene } from "./gfs-ai";

declare global {
  interface Window {
    __rgmGfsGenerate?: typeof generateGuiScene;
  }
}

if (typeof window !== "undefined") {
  window.__rgmGfsGenerate = generateGuiScene;
}

export { generateGuiScene };
