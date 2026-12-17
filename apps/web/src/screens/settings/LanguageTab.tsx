import { useLanguage } from "../../i18n/language";
import { useT } from "../../i18n/useT";
import { cx } from "../../ui/cx";
import styles from "./SettingsPanel.module.css";

const LANGS = ["en", "vi"] as const;

export function LanguageTab() {
  const t = useT();
  const lang = useLanguage((s) => s.lang);
  return (
    <div className={styles.cards}>
      {LANGS.map((l) => (
        <button
          key={l}
          type="button"
          lang={l}
          className={cx(styles.card, lang === l && styles.cardOn)}
          aria-pressed={lang === l}
          onClick={() => useLanguage.getState().setLang(l)}
          data-testid={`settings-language-${l}`}
        >
          <span className={styles.cardTitle}>{t(`common.languageName.${l}`)}</span>
        </button>
      ))}
    </div>
  );
}
