import {
  getLevel,
  getRecipe,
  stageNumber,
  type DifficultyProfile,
  type LevelDef,
  type RecipeDef,
} from "@kc/game-content";
import { selectProfile } from "@kc/game-core";
import { stageName } from "../../campaign/stageLabel";
import { formatDuration, formatNumber } from "../../i18n/translate";
import { useT } from "../../i18n/useT";
import type { PlayerCount } from "../../net/protocol";
import { Heading, Icon, StarRating } from "../../ui";
import { ModelIcon } from "../../ui/ModelIcon";
import { dishContents } from "../hud/orderCardData";
import { KitchenPreview } from "./KitchenPreview";
import { previewOf, type StagePreview } from "./stagePreview";
import styles from "./DifficultyPanel.module.css";

function find<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/** How long the orders of a kitchen wait, in whole seconds: the shortest and the longest of its menu. */
function orderWait(
  level: LevelDef,
  profile: Pick<DifficultyProfile, "deadlineMultiplier">,
): string {
  const waits = level.menu.map((id) =>
    Math.round(getRecipe(id).deadlineSeconds * profile.deadlineMultiplier),
  );
  const [least, most] = [Math.min(...waits), Math.max(...waits)];
  return least === most ? `${least}` : `${least}–${most}`;
}

/** How hard a dish is: one, two or three lit chilies, with the word for a screen reader. */
function Heat({ difficulty }: { difficulty: RecipeDef["difficulty"] }) {
  const t = useT();
  const word = t(`difficulty.recipeDifficulty.${difficulty}`);
  return (
    <span className={styles.heat} title={word}>
      <span className="kc-visually-hidden">{word}</span>
      {([1, 2, 3] as const).map((n) => (
        <svg key={n} viewBox="0 0 20 20" aria-hidden="true" data-lit={n <= difficulty}>
          <path d="M13.5 2.5c.5 1.3.2 2.3-.7 3 3.2 1.8 3.7 6.2.6 9.5-2.6 2.8-6.6 3.5-10.4 2 4.2-.5 6.5-3 7-7.5.2-1.8.8-3.2 1.9-4 .5-.9.7-1.8.4-2.7z" />
        </svg>
      ))}
    </span>
  );
}

/**
 * What the chosen kitchen asks of this many chefs (game-design §8): its picture and map, pace, order
 * limits, star targets, equipment, match length and the menu with a picture, the ingredients as they
 * lie in their crates and a difficulty for each dish.
 * An unknown level shows its name only.
 */
export function DifficultyPanel({
  levelId,
  playerCount,
  preview = previewOf(levelId, null, [], []),
}: {
  levelId: string;
  playerCount: PlayerCount;
  /** What the picture shows while the player looks through another chapter. */
  preview?: StagePreview;
}) {
  const t = useT();
  const blurbKey = `levelBlurb.${levelId}`;
  const level: LevelDef | null = find(() => getLevel(levelId));
  const number = stageNumber(levelId);
  const looking = preview.levelId !== levelId;
  const profile = level ? selectProfile(level, playerCount) : null;
  return (
    <section
      className={styles.panel}
      data-testid="lobby-difficulty"
      data-player-count={playerCount}
    >
      <div className={styles.about}>
        <div className={styles.title}>
          <h3 className={styles.levelName}>
            {number === null ? null : (
              <>
                <span className={styles.number}>{number}</span>{" "}
              </>
            )}
            {stageName(t, levelId)}
          </h3>
          {looking ? (
            <p className={styles.chosen}>
              <Icon name="check" size={14} />
              {t("lobby.chosenStage")}
            </p>
          ) : null}
        </div>
        {t.has(blurbKey) ? <p className={styles.blurb}>{t(blurbKey)}</p> : null}
        {level && profile ? (
          <>
            <KitchenPreview preview={preview} playerCount={playerCount} looking={looking} />
            <ul className={styles.facts}>
              <li>{t("difficulty.orderEvery", { s: profile.orderInterval })}</li>
              <li>{t("difficulty.maxOrders", { n: profile.maxActiveOrders })}</li>
              <li>{t("difficulty.orderTime", { s: orderWait(level, profile) })}</li>
              <li>{t("difficulty.duration", { time: formatDuration(level.durationSeconds) })}</li>
              <li>
                {t("difficulty.plates", { n: profile.plateCount })} ·{" "}
                {t("difficulty.bowls", { n: profile.bowlCount })}
              </li>
              {profile.extraStations.length > 0 ? (
                <li data-testid="lobby-difficulty-extras">
                  {t("difficulty.extraStations")} (+{profile.extraStations.length})
                </li>
              ) : null}
            </ul>
            <div className={styles.targets}>
              <h4 className="kc-label">{t("difficulty.stars")}</h4>
              <ul>
                {profile.starThresholds.map((score, i) => (
                  <li key={score}>
                    <StarRating stars={(i + 1) as 1 | 2 | 3} size="sm" />
                    <span className="kc-num">{formatNumber(score, t.lang)}</span>
                  </li>
                ))}
              </ul>
            </div>
          </>
        ) : null}
      </div>
      {level ? (
        <div className={styles.offer}>
          <Heading level={4}>{t("difficulty.menu")}</Heading>
          <ul className={styles.menu} data-testid="lobby-difficulty-menu">
            {level.menu.map((id) => {
              const recipe: RecipeDef | null = find(() => getRecipe(id));
              const key = `recipe.${id}`;
              const contents = dishContents(t, id);
              return (
                <li key={id} className={styles.dish}>
                  <span className={styles.dishPicture}>
                    <ModelIcon
                      modelKey={`dish:${id}`}
                      alt=""
                      fallback={<span className={styles.dot} aria-hidden="true" />}
                    />
                  </span>
                  <div>
                    <span className={styles.dishName}>{t.has(key) ? t(key) : id}</span>
                    <span className="kc-visually-hidden">
                      {contents.map((c) => c.name).join(", ")}
                    </span>
                    <span className={styles.contents} aria-hidden="true">
                      {recipe?.components.map((c, i) => (
                        <span
                          key={`${i}-${c.ingredient}`}
                          className={styles.ingredient}
                          data-ingredient
                          title={contents[i]?.name}
                        >
                          <ModelIcon
                            modelKey={`ingredient:${c.ingredient}:raw`}
                            alt=""
                            fallback={<span className={styles.dot} />}
                          />
                        </span>
                      ))}
                    </span>
                  </div>
                  {recipe ? <Heat difficulty={recipe.difficulty} /> : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
