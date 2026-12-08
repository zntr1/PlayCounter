import { appLocale, getT } from "./i18n";
import igdb from "./locales/en/igdb.json";
import { formatSearchPlatforms } from "./searchPlatforms";

const t = getT("igdb");

type IgdbKey = keyof typeof igdb;

const known = new Set<string>(Object.keys(igdb));

/** An IGDB genre, game mode, or non-brand platform term in the app's language.
 *  IGDB sends English names; ones igdb.json doesn't list stay as IGDB sends them. */
export function igdbTerm(name: string): string {
  return known.has(name) ? t(name as IgdbKey) : name;
}

/** Formats search-result platforms in the active app language and locale. */
export function formatLocalizedSearchPlatforms(
  platforms: readonly string[] | undefined,
  maxVisible = 2,
) {
  return formatSearchPlatforms(platforms, maxVisible, {
    locale: appLocale(),
    translateTerm: igdbTerm,
  });
}
