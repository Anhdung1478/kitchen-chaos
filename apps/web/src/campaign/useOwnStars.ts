import type { BestStars } from "@kc/game-content";
import { useEffect, useState } from "react";
import { api } from "../net/api";
import { useMatchHud } from "../state/matchHud";
import { bestStarsOf } from "./progress";

/**
 * The player's own best stars, read when the screen opens and again after a match is saved.
 * Null until they are known, and when they cannot be read: the screens then leave stars out.
 */
export function useOwnStars(): BestStars | null {
  const [stars, setStars] = useState<BestStars | null>(null);
  const savedMatch = useMatchHud((s) => s.saved?.matchId ?? null);
  useEffect(() => {
    let current = true;
    api.getProfile().then(
      (r) => {
        if (current && r.ok) setStars(bestStarsOf(r.data.levelProgress));
      },
      () => undefined,
    );
    return () => {
      current = false;
    };
  }, [savedMatch]);
  return stars;
}
