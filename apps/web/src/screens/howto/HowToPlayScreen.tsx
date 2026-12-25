import { useRef, useState, type UIEvent } from "react";
import { useNavigate } from "react-router";
import { PATHS } from "../../app/paths";
import { BINDING_ACTIONS, resolveBindings, type BindingAction } from "../../game/bindings";
import { keyLabel } from "../../game/keyLabels";
import type { MessageKey } from "../../i18n/types";
import { useT } from "../../i18n/useT";
import { useSettings } from "../../state/settings";
import { ComponentCells } from "../../ui/ComponentCells";
import { Heading, Icon, KeyCap, Panel, ScreenFrame, uiClick, type IconName } from "../../ui";
import { StepIcon, type Step } from "../../ui/stepIcons";
import { buildOrderCardData } from "../hud/orderCardData";
import { LoopPictures } from "./LoopPictures";
import { recipeFamilies, type RecipeCardInfo } from "./recipeCards";
import styles from "./HowToPlayScreen.module.css";

/** The round of a dish; what is done to an ingredient has the glyph of the legend. */
const LOOP_STEPS: readonly (
  { id: "prep" | "cook"; step: Step } | { id: "plate" | "serve" | "wash"; icon: IconName }
)[] = [
  { id: "prep", step: "chop" },
  { id: "cook", step: "boil" },
  { id: "plate", icon: "plate" },
  { id: "serve", icon: "check" },
  { id: "wash", icon: "bowl" },
];

/** The five glyphs of an order card, and the tool each is done with. */
const GLYPHS: readonly { step: Step; tool: MessageKey }[] = [
  { step: "chop", tool: "station.board" },
  { step: "boil", tool: "equipment.pot" },
  { step: "fry", tool: "equipment.pan" },
  { step: "grill", tool: "station.grill" },
  { step: "steam", tool: "equipment.steamer" },
];

/** What each glyph means, in the words an ingredient's name uses on the cards. */
function Legend() {
  const t = useT();
  return (
    <ul className={styles.legend}>
      {GLYPHS.map(({ step, tool }) => (
        <li key={step}>
          <StepIcon step={step} />
          {step === "chop"
            ? t("recipeStep.chop", { board: t(tool) })
            : // A grate is called what is done on it.
              t(`method.${step}`) === t(tool)
              ? t(tool)
              : `${t(`method.${step}`)} (${t(tool)})`}
        </li>
      ))}
    </ul>
  );
}

const TIPS = [
  "burn",
  "fire",
  "combo",
  "bread",
  "lastDish",
  "throw",
  "dash",
  "plank",
  "walkers",
  "cars",
  "turningPlank",
  "eruption",
  "stars",
] as const;

function RecipeCard({ card }: { card: RecipeCardInfo }) {
  const t = useT();
  const data = buildOrderCardData(t, {
    id: 0,
    recipeId: card.recipeId,
    duration: 0,
    expiresAtTick: 0,
  });
  const levels = card.levels
    .map((id) => {
      const key = `level.${id}`;
      return t.has(key) ? t(key) : id;
    })
    .join(", ");
  return (
    <li className={styles.recipe} data-testid={`howto-recipe-${card.recipeId}`}>
      <span className={styles.dish} aria-hidden="true">
        {data.icon}
      </span>
      <h4 className={styles.recipeName}>{data.title}</h4>
      {/* A picture's name says the steps already. */}
      <ComponentCells components={data.components} stepsHidden className={styles.cells} />
      {levels ? <p className={styles.levels}>{t("howto.recipes.levels", { levels })}</p> : null}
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
  /** The keys of an action as printed: the left and the right Shift are one word. */
  const keyLabels = (action: BindingAction) => [
    ...new Set(bindings[action].flatMap((code) => (code === null ? [] : [keyLabel(code, space)]))),
  ];
  const params = { prepare: key("prepare"), throw: key("throw"), dash: key("dash") };

  const families = recipeFamilies();
  const headings = useRef(new Map<string, HTMLHeadingElement>());
  /** The family the strip marks: the one jumped to, or the one being read. */
  const [current, setCurrent] = useState(families[0]?.family);
  const strip = useRef<HTMLElement>(null);
  /** Set by a jump, whose family may be too low to reach the top: the player's own scrolling ends it. */
  const jumped = useRef(false);
  const released = () => {
    jumped.current = false;
  };
  const follow = (e: UIEvent<HTMLDivElement>) => {
    if (jumped.current || !strip.current) return;
    const region = e.currentTarget;
    const line = strip.current.getBoundingClientRect().bottom + 24;
    const read = families.filter(
      ({ family }) => (headings.current.get(family)?.getBoundingClientRect().top ?? line) < line,
    );
    const atEnd = region.scrollTop + region.clientHeight >= region.scrollHeight - 2;
    setCurrent((atEnd ? families.at(-1) : (read.at(-1) ?? families[0]))?.family);
  };
  const jumpTo = (family: (typeof families)[number]["family"]) => {
    uiClick();
    jumped.current = true;
    setCurrent(family);
    const heading = headings.current.get(family);
    heading?.scrollIntoView?.({ block: "start" });
    heading?.focus({ preventScroll: true });
  };

  return (
    <ScreenFrame
      title={t("howto.title")}
      onBack={() => navigate(PATHS.menu)}
      width="wide"
      fill
      className={styles.page}
    >
      <Panel padding="sm" className={styles.panel}>
        <Legend />
        <div
          onScroll={follow}
          onWheel={released}
          onPointerDown={released}
          onKeyDown={(e) => {
            // Keys that press a button of the strip are no scrolling.
            if (!(e.target instanceof HTMLButtonElement)) released();
          }}
          className={styles.scroll}
          tabIndex={0}
          role="region"
          aria-label={t("howto.title")}
          data-testid="howto-scroll"
        >
          <section className={styles.section} data-testid="howto-section-goal">
            <Heading>{t("howto.goal.title")}</Heading>
            <p>{t("howto.goal.body")}</p>
          </section>

          <section className={styles.section} data-testid="howto-section-controls">
            <Heading>{t("howto.controls.title")}</Heading>
            <ul className={styles.controls}>
              {BINDING_ACTIONS.map((action) => (
                <li key={action} className={styles.control} data-action={action}>
                  <span>{t(`bindings.${action}`)}</span>
                  <span className={styles.keys}>
                    {keyLabels(action).map((label) => (
                      <KeyCap key={label} label={label} />
                    ))}
                  </span>
                </li>
              ))}
            </ul>
            <p className={styles.note}>{t("howto.controls.note")}</p>
          </section>

          <section className={styles.section} data-testid="howto-section-loop">
            <Heading>{t("howto.loop.title")}</Heading>
            <ol className={styles.steps}>
              {LOOP_STEPS.map((step, i) => (
                <li key={step.id} className={styles.step}>
                  <LoopPictures step={step.id} />
                  <span className={styles.stepHead}>
                    <span className={styles.number}>{i + 1}</span>
                    {"step" in step ? (
                      <StepIcon step={step.step} />
                    ) : (
                      <Icon name={step.icon} size={20} />
                    )}
                    <h3 className={styles.stepTitle}>{t(`howto.loop.${step.id}.title`)}</h3>
                  </span>
                  <p>{t(`howto.loop.${step.id}.body`, params)}</p>
                </li>
              ))}
            </ol>
          </section>

          <section className={styles.section} data-testid="howto-section-tips">
            <Heading>{t("howto.tips.title")}</Heading>
            <ul className={styles.tips}>
              {TIPS.map((tip) => (
                <li key={tip}>{t(`howto.tips.${tip}`, params)}</li>
              ))}
            </ul>
          </section>

          <section className={styles.section} data-testid="howto-section-recipes">
            <Heading>{t("howto.recipes.title")}</Heading>
            <nav ref={strip} className={styles.jump} aria-label={t("howto.recipes.jump")}>
              {families.map(({ family }) => (
                <button
                  key={family}
                  type="button"
                  className={styles.jumpTab}
                  aria-current={family === current ? "true" : undefined}
                  onClick={() => jumpTo(family)}
                >
                  {t(`family.${family}`)}
                </button>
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
                  <p className={styles.served}>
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
