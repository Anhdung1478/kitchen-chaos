import { useLanguage } from "../i18n/language";
import { useT } from "../i18n/useT";
import type { Lang } from "../i18n/types";
import { uiClick } from "./uiSound";
import styles from "./LanguageSwitch.module.css";

const OPTIONS: readonly { lang: Lang; label: string }[] = [
  { lang: "en", label: "EN" },
  { lang: "vi", label: "VI" },
];

/** EN | VI, in the look of the tabs. */
export function LanguageSwitch() {
  const t = useT();
  const lang = useLanguage((s) => s.lang);
  const setLang = useLanguage((s) => s.setLang);
  return (
    <div className={styles.switch} role="group" aria-label={t("settings.language")}>
      {OPTIONS.map((o) => (
        <button
          key={o.lang}
          type="button"
          className={styles.option}
          aria-pressed={lang === o.lang}
          aria-label={t(`common.languageName.${o.lang}`)}
          data-testid={`language-switch-${o.lang}`}
          lang={o.lang}
          onClick={() => {
            if (lang === o.lang) return;
            uiClick();
            setLang(o.lang);
          }}
        >
          {o.label}
        </button>
      ))}
    </div>
  );
}
