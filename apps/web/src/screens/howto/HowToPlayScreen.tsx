import { useRef, type CSSProperties } from "react";
import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { BINDING_ACTIONS, resolveBindings } from "../../game/bindings";
import { keyLabel } from "../../game/keyLabels";
import { useT } from "../../i18n/useT";
import { useSettings } from "../../state/settings";
import { componentRow } from "../../ui/hudLayout";
import { METHOD_ICON } from "../../ui/OrderCard";
import { Button, Icon, KeyCap, Panel, ScreenFrame, type IconName } from "../../ui";
import { buildOrderCardData } from "../hud/orderCardData";
import { recipeFamilies, type RecipeCardInfo } from "./recipeCards";
import styles from "./HowToPlayScreen.module.css";

const LOOP_STEPS: readonly { id: "prep" | "cook" | "plate" | "serve" | "wash"; icon: IconName }[] =
  [
    { id: "prep", icon: "knife" },
    { id: "cook", icon: "pot" },
    { id: "plate", icon: "plate" },
    { id: "serve", icon: "check" },
    { id: "wash", icon: "bowl" },
  ];

const TIPS = ["burn", "fire", "combo", "bread", "throw", "dash", "plank", "stars"] as const;

function RecipeCard({ card }: { card: RecipeCardInfo }) {
  const t = useT();
  const data = buildOrderCardData(t, {
    id: 0,
    recipeId: card.recipeId,
    duration: 0,
    expiresAtTick: 0,
  });
  const row = componentRow(card.components.length);
  const levels = card.levels
    .map((id) => {
      const key = `level.${id}`;
      return t.has(key) ? t(key) : id;
    })
    .join(", ");
  return (
    <li className={styles.recipe} data-testid={`howto-recipe-${card.recipeId}`}>
      <div className={styles.recipeHead}>
        <span className={styles.dish} aria-hidden="true">
          {data.icon}
        </span>
        <h4 className={styles.recipeName}>{data.title}</h4>
      </div>
      <ul
        className={styles.components}
        style={{ "--cell": `${row.cell}px`, "--cell-gap": `${row.gap}px` } as CSSProperties}
      >
        {data.components.map((c) => (
          <li key={c.key} className={styles.component} data-state={c.state}>
            {c.icon}
            {/* The picture's name says the method already. */}
            <span className={styles.badges} aria-hidden="true">
              {c.state !== "raw" ? (
                <span className={styles.state}>
                  <Icon
                    name={c.state === "chopped" ? "knife" : "flame"}
                    size={11}
                    title={t(`stateAdj.${c.state}`)}
                  />
                </span>
              ) : null}
              {c.method ? (
                <span className={styles.method}>
                  <Icon name={METHOD_ICON[c.method]} size={11} title={t(`method.${c.method}`)} />
                </span>
              ) : null}
            </span>
          </li>
        ))}
      </ul>
      {levels ? <p className={styles.meta}>{t("howto.recipes.levels", { levels })}</p> : null}
    </li>
  );
}

/** The How to play screen: goal, the player's own controls, the cooking loop, tips and the recipes. */
export function HowToPlayScreen() {
  const t = useT();
  const navigate = useNavigate();
  const stored = useSettings((s) => s.value.keyBindings);
  const bindings = resolveBindings(stored);
  const space = t("keys.space");
  const key = (action: "prepare" | "throw" | "dash") => keyLabel(bindings[action][0], space);
  const params = { prepare: key("prepare"), throw: key("throw"), dash: key("dash") };

  const families = recipeFamilies();
  const headings = useRef(new Map<string, HTMLHeadingElement>());
  const jumpTo = (family: string) => {
    const heading = headings.current.get(family);
    heading?.scrollIntoView?.({ block: "start" });
    heading?.focus({ preventScroll: true });
  };

  return (
    <ScreenFrame title={t("howto.title")} onBack={() => navigate(PATHS.menu)} fill>
      <Panel padding="sm" className={styles.panel}>
        <div
          className={styles.scroll}
          tabIndex={0}
          role="region"
          aria-label={t("howto.title")}
          data-testid="howto-scroll"
        >
          <section className={styles.section} data-testid="howto-section-goal">
            <h2 className={styles.heading}>{t("howto.goal.title")}</h2>
            <p>{t("howto.goal.body")}</p>
          </section>

          <section className={styles.section} data-testid="howto-section-controls">
            <h2 className={styles.heading}>{t("howto.controls.title")}</h2>
            <ul className={styles.controls}>
              {BINDING_ACTIONS.map((action) => (
                <li key={action} className={styles.control} data-action={action}>
                  <span>{t(`bindings.${action}`)}</span>
                  <span className={styles.keys}>
                    {bindings[action].flatMap((code) =>
                      code === null ? [] : [<KeyCap key={code} label={keyLabel(code, space)} />],
                    )}
                  </span>
                </li>
              ))}
            </ul>
            <p className={styles.note}>{t("howto.controls.note")}</p>
          </section>

          <section className={styles.section} data-testid="howto-section-loop">
            <h2 className={styles.heading}>{t("howto.loop.title")}</h2>
            <ol className={styles.steps}>
              {LOOP_STEPS.map((step, i) => (
                <li key={step.id} className={styles.step}>
                  <span className={styles.stepHead}>
                    <span className={styles.number}>{i + 1}</span>
                    <Icon name={step.icon} size={20} />
                    <h3 className={styles.stepTitle}>{t(`howto.loop.${step.id}.title`)}</h3>
                  </span>
                  <p>{t(`howto.loop.${step.id}.body`, params)}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className={styles.section} data-testid="howto-section-tips">
            <h2 className={styles.heading}>{t("howto.tips.title")}</h2>
            <ul className={styles.tips}>
              {TIPS.map((tip) => (
                <li key={tip}>{t(`howto.tips.${tip}`, params)}</li>
              ))}
            </ul>
          </section>

          <section className={styles.section} data-testid="howto-section-recipes">
            <h2 className={styles.heading}>{t("howto.recipes.title")}</h2>
            <nav className={styles.jump} aria-label={t("howto.recipes.jump")}>
              {families.map(({ family }) => (
                <Button key={family} size="sm" variant="secondary" onClick={() => jumpTo(family)}>
                  {t(`family.${family}`)}
                </Button>
              ))}
            </nav>
            {families.map(({ family, container, cards }) => (
              <div key={family} className={styles.family} data-testid={`howto-family-${family}`}>
                <div className={styles.familyHead}>
                  <h3
                    className={styles.familyName}
                    tabIndex={-1}
                    ref={(el) => {
                      if (el) headings.current.set(family, el);
                      else headings.current.delete(family);
                    }}
                  >
                    {t(`family.${family}`)}
                  </h3>
                  <p className={styles.meta}>
                    <Icon name={container} size={16} />
                    {t(`howto.recipes.${container}`)}
                  </p>
                </div>
                <ul className={styles.recipes}>
                  {cards.map((card) => (
                    <RecipeCard key={card.recipeId} card={card} />
                  ))}
                </ul>
              </div>
            ))}
          </section>
        </div>
      </Panel>
    </ScreenFrame>
  );
}
