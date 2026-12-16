import type { RendererKit } from "@kc/game-renderer";
import { createContext, useContext } from "react";

/** The canvas's renderer kit; provided by GameCanvas inside the R3F tree. */
export const KitContext = createContext<RendererKit | null>(null);

export function useRendererKit(): RendererKit {
  const kit = useContext(KitContext);
  if (kit === null) throw new Error("useRendererKit must be used inside GameCanvas");
  return kit;
}
