// The stages of the campaign in two groups, by chapter id: the chapters that came before the new
// mechanics, and those with walkers and cars, turning planks or eruptions (milestone-12.md). A chapter
// that is in neither list makes every test that uses a group fail, so that it is put into one on purpose.
import { CHAPTERS, getLevel, type LevelDef } from "@kc/game-content";

const EARLIER = ["starter-kitchen", "night-market", "floating-restaurant"];
const WITH_NEW_MECHANICS = ["busy-street", "sky-balloons", "volcano-rim"];

for (const { id } of CHAPTERS) {
  if (!EARLIER.includes(id) && !WITH_NEW_MECHANICS.includes(id)) {
    throw new Error(`chapter ${id} is in no group of testing/chapterGroups.ts`);
  }
}

function stagesOf(chapterIds: readonly string[]): LevelDef[] {
  return chapterIds.flatMap((id) => {
    const chapter = CHAPTERS.find((c) => c.id === id);
    if (chapter === undefined) throw new Error(`no chapter ${id}`);
    return chapter.stages.map((stage) => getLevel(stage));
  });
}

export const EARLIER_STAGES: readonly LevelDef[] = stagesOf(EARLIER);
export const NEW_MECHANIC_STAGES: readonly LevelDef[] = stagesOf(WITH_NEW_MECHANICS);
