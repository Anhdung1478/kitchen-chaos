import { useEffect, useRef } from "react";
import { mountSoundBoard } from "../../audio/sound-board";
import { audioEngine } from "../../game/audioBridge";

/** Dev-only page (`/dev/sound`): the audio engine's button board. */
export function SoundBoardScreen() {
  const ref = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const root = ref.current;
    if (root === null) return undefined;
    return mountSoundBoard(root, audioEngine);
  }, []);
  return <div ref={ref} />;
}
