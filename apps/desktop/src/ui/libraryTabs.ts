import type { LibraryProviderId } from "@playcounter/shared";
import {
  hasProviderImport,
  PLAYCOUNTER_MOBILE,
  type ProviderLibraryGame,
} from "./providerLibrary";
import { getT } from "../i18n";

const t = getT("myGames");

export type LibraryTabId = "all" | LibraryProviderId | "unimported" | "mobile";
export type LibraryTabKind = "all" | "provider" | "unimported" | "mobile";

export type LibraryTabDescriptor = {
  id: LibraryTabId;
  kind: LibraryTabKind;
  label: string;
  count: number;
};

export type ProviderTabInput = {
  provider: LibraryProviderId;
  label: string;
  importSupported: boolean;
  gameCount: number;
};

export function isUnimportedGame(game: ProviderLibraryGame) {
  return game.libraryImports.length === 0;
}

export function filterByLibraryTab<T extends ProviderLibraryGame>(
  games: readonly T[],
  tab: LibraryTabId,
): T[] {
  if (tab === "all") return [...games];
  if (tab === "mobile") return games.filter((game) => game.mobile);
  if (tab === "unimported") return games.filter(isUnimportedGame);
  return games.filter((game) => hasProviderImport(game, tab));
}

export function providerTabVisible(input: ProviderTabInput) {
  return input.importSupported || input.gameCount > 0;
}

/** True while a provider tab is on screen with nothing imported into it, so
 *  there is something for the hide toggle to act on. */
export function hasEmptyProviderTabs(
  providers: readonly ProviderTabInput[],
): boolean {
  return providers.some(
    (provider) => providerTabVisible(provider) && provider.gameCount === 0,
  );
}

export function visibleLibraryTabs(input: {
  allTabCount: number;
  unimportedGameCount: number;
  mobileGameCount?: number;
  providers: readonly ProviderTabInput[];
  showProviders?: boolean;
  hideEmptyProviders?: boolean;
}): LibraryTabDescriptor[] {
  // An empty library shows its own import buttons, so it stays flat. Once a
  // game is tracked, the empty launcher tabs are the only way to import.
  if (input.showProviders === false || input.allTabCount === 0) {
    return [];
  }
  // Before the first import, hiding empty sources would hide every launcher
  // and with it every way to import, so the setting only applies afterwards.
  const hideEmpty =
    input.hideEmptyProviders === true &&
    input.providers.some((provider) => provider.gameCount > 0);
  const providers = input.providers.filter(
    (provider) =>
      providerTabVisible(provider) && (!hideEmpty || provider.gameCount > 0),
  );
  // Without another filter, All games and PlayCounter are identical.
  if (providers.length === 0 && !input.mobileGameCount) return [];

  return [
    { id: "all", kind: "all", label: t("All games"), count: input.allTabCount },
    {
      id: "unimported",
      kind: "unimported",
      label: "PlayCounter",
      count: input.unimportedGameCount,
    },
    ...(input.mobileGameCount
      ? [
          {
            id: "mobile",
            kind: "mobile",
            label: PLAYCOUNTER_MOBILE.label,
            count: input.mobileGameCount,
          } as const,
        ]
      : []),
    ...providers.map<LibraryTabDescriptor>((provider) => ({
      id: provider.provider,
      kind: "provider",
      label: provider.label,
      count: provider.gameCount,
    })),
  ];
}

export function resolveLibraryTab(
  requested: LibraryTabId,
  tabs: readonly LibraryTabDescriptor[],
): LibraryTabId {
  return tabs.some((tab) => tab.id === requested) ? requested : "all";
}
