// The stages of the campaign in two groups, by chapter id: the chapters that came before the new
// mechanics, and those with walkers and cars, turning planks or eruptions (milestone-12.md). A chapter
// that is in neither list makes every test that uses a group fail, so that it is put into one on purpose.
// The test passes the content in: only content/index.ts may load it (purity.test.ts).
import type { ChapterDef, LevelDef } from "@kc/game-content";

const EARLIER = ["starter-kitchen", "night-market", "floating-restaurant"];
const WITH_NEW_MECHANICS = ["busy-street", "sky-balloons", "volcano-rim"];

export interface ChapterGroups {
  earlier: readonly LevelDef[];
  withNewMechanics: readonly LevelDef[];
}

export function chapterGroups(
  chapters: readonly ChapterDef[],
  getLevel: (id: string) => LevelDef,
): ChapterGroups {
  for (const { id } of chapters) {
    if (!EARLIER.includes(id) && !WITH_NEW_MECHANICS.includes(id)) {
      throw new Error(`chapter ${id} is in no group of testing/chapterGroups.ts`);
    }
  }
  const stagesOf = (ids: readonly string[]): LevelDef[] =>
    ids.flatMap((id) => {
      const chapter = chapters.find((c) => c.id === id);
      if (chapter === undefined) throw new Error(`no chapter ${id}`);
      return chapter.stages.map((stage) => getLevel(stage));
    });
  return { earlier: stagesOf(EARLIER), withNewMechanics: stagesOf(WITH_NEW_MECHANICS) };
}
