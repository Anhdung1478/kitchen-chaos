import { getLevel, getRecipe, type LevelDef, type RecipeDef } from "@kc/game-content";
import { selectProfile } from "@kc/game-core";
import { stageLabel } from "../../campaign/stageLabel";
import { formatDuration } from "../../i18n/translate";
import { useT } from "../../i18n/useT";
import type { PlayerCount } from "../../net/protocol";
import { Badge, StarRating } from "../../ui";
import { ModelIcon } from "../../ui/ModelIcon";
import { dishContents } from "../hud/orderCardData";
import { cx } from "../../ui/cx";
import styles from "./DifficultyPanel.module.css";

const DISH_ICON = 32;
const INGREDIENT_ICON = 22;
const BADGE_VARIANT = { 1: "success", 2: "warning", 3: "danger" } as const;

function find<T>(read: () => T): T | null {
  try {
    return read();
  } catch {
    return null;
  }
}

/**
 * What the chosen kitchen asks of this many chefs (game-design §8): pace, order limits, star
 * targets, equipment, match length and the menu with a picture and a difficulty for each dish.
 * An unknown level shows its name only.
 */
export function DifficultyPanel({
  levelId,
  playerCount,
}: {
  levelId: string;
  playerCount: PlayerCount;
}) {
  const t = useT();
  const blurbKey = `levelBlurb.${levelId}`;
  const level: LevelDef | null = find(() => getLevel(levelId));
  const profile = level ? selectProfile(level, playerCount) : null;
  return (
    <section
      className={styles.panel}
      data-testid="lobby-difficulty"
      data-player-count={playerCount}
    >
      <div className={styles.about}>
        <h3 className={styles.levelName}>{stageLabel(t, levelId)}</h3>
        <p className={styles.blurb}>{t.has(blurbKey) ? t(blurbKey) : ""}</p>
        {level && profile ? (
          <>
            <h4 className={cx(styles.sub, styles.forPlayers)}>
              {t.plural("difficulty.forPlayers", playerCount)}
            </h4>
            <ul className={styles.facts}>
              <li>{t("difficulty.orderEvery", { s: profile.orderInterval })}</li>
              <li>{t("difficulty.maxOrders", { n: profile.maxActiveOrders })}</li>
              <li>{t("difficulty.orderTime", { x: profile.deadlineMultiplier })}</li>
              <li>{t("difficulty.duration", { time: formatDuration(level.durationSeconds) })}</li>
              <li>{t("difficulty.plates", { n: profile.plateCount })}</li>
              <li>{t("difficulty.bowls", { n: profile.bowlCount })}</li>
              {profile.extraStations.length > 0 ? (
                <li data-testid="lobby-difficulty-extras">
                  {t("difficulty.extraStations")} (+{profile.extraStations.length})
                </li>
              ) : null}
            </ul>
            <h4 className={styles.sub}>{t("difficulty.stars")}</h4>
            <ul className={styles.stars}>
              {profile.starThresholds.map((score, i) => (
                <li key={score}>
                  <StarRating stars={(i + 1) as 1 | 2 | 3} size="sm" />
                  <span>{score}</span>
                </li>
              ))}
            </ul>
          </>
        ) : null}
      </div>
      {level && profile ? (
        <div className={styles.targets}>
          <h4 className={styles.sub}>{t("difficulty.menu")}</h4>
          <ul className={styles.menu} data-testid="lobby-difficulty-menu">
            {level.menu.map((id) => {
              const recipe: RecipeDef | null = find(() => getRecipe(id));
              const key = `recipe.${id}`;
              const name = t.has(key) ? t(key) : id;
              const contents = dishContents(t, id);
              return (
                <li key={id} className={styles.dish}>
                  <ModelIcon
                    modelKey={`dish:${id}`}
                    size={DISH_ICON}
                    alt=""
                    fallback={<span className={styles.dot} aria-hidden="true" />}
                  />
                  <span className={styles.dishName}>{name}</span>
                  <span className="kc-visually-hidden">
                    {contents.map((c) => c.name).join(", ")}
                  </span>
                  <span className={styles.contents} aria-hidden="true">
                    {contents.map((c) => (
                      <span
                        key={c.key}
                        className={styles.ingredient}
                        data-ingredient
                        title={c.name}
                      >
                        <ModelIcon
                          modelKey={c.modelKey}
                          size={INGREDIENT_ICON}
                          alt=""
                          fallback={
                            <span
                              className={styles.ingredientDot}
                              style={{ background: `hsl(${c.hue} 70% 60%)` }}
                            />
                          }
                        />
                      </span>
                    ))}
                  </span>
                  {recipe ? (
                    <Badge variant={BADGE_VARIANT[recipe.difficulty]} className={styles.difficulty}>
                      {t(`difficulty.recipeDifficulty.${recipe.difficulty}`)}
                    </Badge>
                  ) : null}
                </li>
              );
            })}
          </ul>
        </div>
      ) : null}
    </section>
  );
}
