// The staff and QR language pickers use this list. Register each dictionary in context.tsx.
export const LOCALES = ["en", "es", "fr", "it", "pt", "uz"] as const;
export type Locale = (typeof LOCALES)[number];

// Desktop Chrome and many Android browsers ship no Uzbek date/number data and
// print "M12 2, Wed". Where that is missing, Uzbek screens format dates and
// numbers the Russian way, which every Uzbek staff member reads.
function uzbekFormatTag(): string {
  try {
    // supportedLocalesOf() is not enough: Chrome claims "uz-UZ" but has only stub
    // data. Real Uzbek data names December "dekabr".
    const month = new Intl.DateTimeFormat("uz-UZ", { month: "long" }).format(new Date(2026, 11, 2));
    return month.toLowerCase().startsWith("dekabr") ? "uz-UZ" : "ru-RU";
  } catch {
    return "ru-RU";
  }
}

/** BCP 47 tags for Intl date/number formatting (see uzbekFormatTag). */
export const LOCALE_TAGS: Record<Locale, string> = {
  en: "en-GB",
  es: "es-ES",
  fr: "fr-FR",
  it: "it-IT",
  pt: "pt-BR",
  uz: uzbekFormatTag(),
};

/** The page language (html lang), independent of formatting fallbacks. */
export function htmlLang(locale: Locale): string {
  return locale === "uz" ? "uz" : LOCALE_TAGS[locale];
}

export const LOCALE_LABELS: Record<Locale, string> = {
  en: "English",
  es: "Español",
  fr: "Français",
  it: "Italiano",
  pt: "Português (Brasil)",
  uz: "Oʻzbekcha",
};

export const DEFAULT_LOCALE: Locale = "en";

export function isLocale(value: string | null | undefined): value is Locale {
  return !!value && (LOCALES as readonly string[]).includes(value);
}
