import { Earth } from "@carbon/icons-react";
import { useEffect, useRef, useState } from "react";
import { type Locale, type MessageKey } from "../../i18n/core";
import { useI18n } from "../../i18n/context";

type LocaleMenuProps = {
  className?: string;
  locale: Locale;
  onLocaleChange: (locale: Locale) => void;
};

type LanguageOption =
  | { kind: "available"; labelKey: MessageKey; locale: Locale; badgeKey?: MessageKey }
  | { kind: "planned"; labelKey: MessageKey; badgeKey: MessageKey };

const currentLanguageKeyByLocale: Record<Locale, MessageKey> = {
  "de-DE": "locale.region.deDE",
  "en-US": "locale.region.enUS",
  "es-ES": "locale.region.esES",
  "fr-FR": "locale.region.frFR",
  "ja-JP": "locale.region.jaJP",
  "zh-CN": "locale.region.zhCN",
  "zh-HK": "locale.region.zhHK"
};

const languageOptions: LanguageOption[] = [
  { kind: "available", labelKey: "locale.region.zhCN", locale: "zh-CN" },
  { kind: "available", labelKey: "locale.region.zhHK", locale: "zh-HK" },
  { kind: "planned", labelKey: "locale.region.idID", badgeKey: "locale.support.planned" },
  { kind: "planned", labelKey: "locale.region.mxES", badgeKey: "locale.support.planned" },
  { kind: "planned", labelKey: "locale.region.brPT", badgeKey: "locale.support.planned" },
  { kind: "available", labelKey: "locale.region.deDE", locale: "de-DE", badgeKey: "locale.support.beta" },
  { kind: "planned", labelKey: "locale.region.itIT", badgeKey: "locale.support.planned" },
  { kind: "available", labelKey: "locale.region.jaJP", locale: "ja-JP" },
  { kind: "available", labelKey: "locale.region.frFR", locale: "fr-FR", badgeKey: "locale.support.beta" },
  { kind: "available", labelKey: "locale.region.enUS", locale: "en-US" },
  { kind: "available", labelKey: "locale.region.esES", locale: "es-ES" },
  { kind: "planned", labelKey: "locale.region.koKR", badgeKey: "locale.support.planned" }
];

export function LocaleMenu({ className, locale, onLocaleChange }: LocaleMenuProps) {
  const i18n = useI18n();
  const [open, setOpen] = useState(false);
  const menuRef = useRef<HTMLDivElement | null>(null);
  const rootClassName = ["locale-menu", className].filter(Boolean).join(" ");

  useEffect(() => {
    if (!open) return;

    function handlePointerDown(event: PointerEvent) {
      if (!menuRef.current?.contains(event.target as Node)) setOpen(false);
    }

    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") setOpen(false);
    }

    window.addEventListener("pointerdown", handlePointerDown);
    window.addEventListener("keydown", handleKeyDown);
    return () => {
      window.removeEventListener("pointerdown", handlePointerDown);
      window.removeEventListener("keydown", handleKeyDown);
    };
  }, [open]);

  function handleLocaleChange(nextLocale: Locale) {
    onLocaleChange(nextLocale);
    setOpen(false);
  }

  return (
    <div className={rootClassName} ref={menuRef}>
      <button
        aria-expanded={open}
        aria-haspopup="menu"
        aria-label={i18n.t("common.language")}
        className="locale-menu__button"
        title={i18n.t("common.language")}
        type="button"
        onClick={() => setOpen((current) => !current)}
      >
        <Earth className="locale-menu__icon" size={20} aria-hidden="true" />
      </button>
      {open ? (
        <div className="locale-menu__popover" role="menu" aria-label={i18n.t("common.language")}>
          <div className="locale-menu__current">
            <span>{i18n.t("locale.currentRegion")}</span>
            <strong>{i18n.t(currentLanguageKeyByLocale[locale])}</strong>
          </div>
          <div className="locale-menu__section-label">{i18n.t("locale.selectRegion")}</div>
          {languageOptions.map((option) => {
            const available = option.kind === "available";
            const active = available && option.locale === locale;
            return (
              <button
                aria-current={active ? "true" : undefined}
                aria-disabled={available ? undefined : "true"}
                className={[
                  "locale-menu__option",
                  active ? "is-active" : "",
                  available ? "" : "is-disabled"
                ].filter(Boolean).join(" ")}
                disabled={!available}
                key={option.labelKey}
                role="menuitem"
                type="button"
                onClick={available ? () => handleLocaleChange(option.locale) : undefined}
              >
                <span>{i18n.t(option.labelKey)}</span>
                {option.badgeKey ? <small>{i18n.t(option.badgeKey)}</small> : null}
              </button>
            );
          })}
        </div>
      ) : null}
    </div>
  );
}
