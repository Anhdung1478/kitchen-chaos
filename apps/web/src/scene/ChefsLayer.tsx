import { useFrame } from "@react-three/fiber";
import { useEffect, useRef } from "react";
import type { Group } from "three";
import type { MatchStartPlayer } from "../net/protocol";
import { applyChefFrames, createBlockoutChef, type ChefObject } from "./chefObject";
import { latestFrame } from "./frameBus";

const NO_CHEFS: ReadonlyMap<number, ChefObject> = new Map();

/**
 * One blockout chef per match player, created imperatively; one useFrame poses them from the frame
 * bus (a chef missing from the frame is hidden). Positions never touch React state.
 */
export function ChefsLayer({ players }: { players: readonly MatchStartPlayer[] }) {
  const ref = useRef<Group>(null);
  const chefs = useRef<ReadonlyMap<number, ChefObject>>(NO_CHEFS);
  useEffect(() => {
    const group = ref.current;
    if (group === null) return;
    const made = new Map<number, ChefObject>();
    for (const p of players) {
      const chef = createBlockoutChef(p.chefId, p.slot);
      chef.root.visible = false;
      group.add(chef.root);
      made.set(p.slot, chef);
    }
    chefs.current = made;
    return () => {
      chefs.current = NO_CHEFS;
      for (const chef of made.values()) chef.dispose();
    };
  }, [players]);
  useFrame((_, dt) => {
    applyChefFrames(chefs.current, latestFrame(), dt);
  });
  return <group ref={ref} />;
}
