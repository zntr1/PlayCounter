import { useEffect, useRef, useState } from "react";
import {
  prioritizePcSearchResults,
  type CommunityGameSuggestionPayload,
  type CommunityGameSuggestionResponse,
  type CommunitySuggestionContext,
  type CommunityMetadataCandidate,
  type CommunityMetadataSearchResponse,
  type Game,
} from "@playcounter/shared";
import {
  communityMetadataSearchUrl,
  isSearchableGameQuery,
  mergeCommunityMetadataCandidates,
  type CommunityMetadataSearchOptions,
} from "../communityMetadataSearch";
import { isGenericExeName } from "@playcounter/core/library/exeCandidates";
import { requestJson } from "../requestJson";
import { useAppStore, useIsOffline } from "../store";
import { linkServerKnownFiles } from "../tracker";
import { getT } from "../i18n";

const t = getT("dialogs");

/* Searching the database and sending a correction ────────────────────────────
   Discovery, library sharing and the ambiguity picker run the same flow: search
   IGDB through the API, page through results, pick one with cover art, post it
   as a community suggestion. Only what happens with the answer differs, so the
   three outcomes are handed back to the caller together with the selection. */

export type CommunityCorrectionState =
  | "idle"
  | "loading"
  | "loading-more"
  | "saving"
  | "saved"
  | "error";

export type CommunityCorrectionOutcome = {
  selection: CommunityMetadataCandidate & { coverUrl: string };
};

export function useCommunityGameCorrection({
  exeName,
  context,
  targetKey = exeName,
  resultInstruction = t("Pick the game you started."),
  onKnownGame,
  onRejected,
  onSuggested,
}: {
  exeName: string;
  context: CommunitySuggestionContext;
  /** Distinguishes local links that share an executable name. */
  targetKey?: string;
  resultInstruction?: string;
  /** The API already knows this game: it was applied directly. */
  onKnownGame: (game: Game) => void;
  /** Reviewed before and turned down; `id` is the earlier suggestion. */
  onRejected: (
    id: number,
    reviewNote: string | undefined,
    outcome: CommunityCorrectionOutcome,
  ) => void;
  /** Accepted for review (or auto-verified). */
  onSuggested: (
    id: number,
    verified: boolean,
    outcome: CommunityCorrectionOutcome,
  ) => void;
}) {
  const apiEndpoint = useAppStore((state) => state.settings.apiEndpoint);
  const installUuid = useAppStore((state) => state.installUuid);
  const isOffline = useIsOffline();
  const [search, setSearchValue] = useState("");
  const [candidates, setCandidates] = useState<CommunityMetadataCandidate[]>(
    [],
  );
  const [hasMore, setHasMore] = useState(false);
  const [nextOffset, setNextOffset] = useState(0);
  const [selection, setSelection] = useState<CommunityMetadataCandidate | null>(
    null,
  );
  const [state, setState] = useState<CommunityCorrectionState>("idle");
  const [message, setMessage] = useState("");
  const request = useRef<{
    controller: AbortController;
    kind: "search" | "submit";
  } | null>(null);
  const contextKey = JSON.stringify([apiEndpoint, exeName, targetKey]);
  const previousContext = useRef(contextKey);

  function cancelRequest() {
    request.current?.controller.abort();
    request.current = null;
  }

  useEffect(() => {
    if (previousContext.current !== contextKey) {
      previousContext.current = contextKey;
      reset();
    }
    return cancelRequest;
  }, [contextKey]);

  function resetResults() {
    cancelRequest();
    setSelection(null);
    setCandidates([]);
    setHasMore(false);
    setNextOffset(0);
    setMessage("");
    setState("idle");
  }

  function reset() {
    setSearchValue("");
    resetResults();
  }

  function setSearch(value: string) {
    setSearchValue(value);
    resetResults();
  }

  async function searchPage(
    offset: number,
    append: boolean,
    options: CommunityMetadataSearchOptions,
  ) {
    const query = search.trim();
    if (
      !isSearchableGameQuery(query) ||
      isOffline ||
      request.current?.kind === "submit"
    )
      return;

    cancelRequest();
    const controller = new AbortController();
    request.current = { controller, kind: "search" };

    setState(append ? "loading-more" : "loading");
    setMessage("");
    if (!append) {
      setSelection(null);
      setCandidates([]);
      setHasMore(false);
      setNextOffset(0);
    }
    try {
      const body = await requestJson<CommunityMetadataSearchResponse>(
        communityMetadataSearchUrl(apiEndpoint, query, offset, options),
        { signal: controller.signal },
      );
      if (request.current?.controller !== controller) return;
      const incoming =
        options.sort === "relevance"
          ? prioritizePcSearchResults(body.candidates)
          : body.candidates;
      const results = append
        ? mergeCommunityMetadataCandidates(candidates, incoming)
        : incoming;
      setCandidates(results);
      setHasMore(Boolean(body.hasMore));
      setNextOffset(body.nextOffset ?? 0);
      setMessage(
        results.length > 0
          ? body.hasMore
            ? t("{{count}} matches shown. Load more to keep looking.", {
                count: results.length,
              })
            : t("All {{count}} matches shown. {{resultInstruction}}", {
                count: results.length,
                resultInstruction,
              })
          : t("No matching games found."),
      );
      setState("idle");
    } catch (error) {
      if (request.current?.controller !== controller) return;
      setState("error");
      setMessage(formatError(error));
    } finally {
      if (request.current?.controller === controller) request.current = null;
    }
  }

  function searchFirstPage(options: CommunityMetadataSearchOptions) {
    return searchPage(0, false, options);
  }

  function loadMore(options: CommunityMetadataSearchOptions) {
    if (!hasMore || request.current) return;
    return searchPage(nextOffset, true, options);
  }

  function applyCandidate(candidate: CommunityMetadataCandidate) {
    if (!candidate.coverUrl) {
      setSelection(null);
      setMessage(
        t("{{name}} has no cover art. Pick a result with cover art.", {
          name: candidate.name,
        }),
      );
      return;
    }
    setSelection(candidate);
    setMessage(
      t("Selected {{name}} from the database.", { name: candidate.name }),
    );
  }

  async function submit() {
    if (
      !selection?.coverUrl ||
      !exeName ||
      // Game.exe names no game for anyone else: it is never shared.
      isGenericExeName(exeName) ||
      isOffline ||
      request.current?.kind === "submit"
    )
      return;
    const chosen = { ...selection, coverUrl: selection.coverUrl };
    cancelRequest();
    const controller = new AbortController();
    request.current = { controller, kind: "submit" };

    setState("saving");
    setMessage("");
    try {
      const result = await requestJson<CommunityGameSuggestionResponse>(
        `${apiEndpoint}/api/community/suggestions`,
        {
          method: "POST",
          signal: controller.signal,
          headers: { "content-type": "application/json" },
          body: JSON.stringify({
            exeName,
            name: chosen.name,
            coverUrl: chosen.coverUrl,
            igdbId: chosen.igdbId,
            installUuid: installUuid ?? undefined,
            origin: context.origin,
            previousMatch: context.previousMatch,
          } satisfies CommunityGameSuggestionPayload),
        },
      );
      if (request.current?.controller !== controller) return;
      if (result.igdbGame) {
        setState("saved");
        onKnownGame(result.igdbGame);
        // The game's other files join the corrected one, as for a launcher
        // import; the same after a suggestion below.
        void linkServerKnownFiles(result.igdbGame);
        return;
      }
      if (result.id === undefined) throw new Error(t("Something went wrong. Please try again."));
      setState("saved");
      if (result.rejected) {
        onRejected(result.id, result.reviewNote, { selection: chosen });
      } else {
        onSuggested(result.id, result.verified ?? false, { selection: chosen });
      }
      void linkServerKnownFiles({ igdbId: chosen.igdbId });
    } catch (error) {
      if (request.current?.controller !== controller) return;
      setState("error");
      setMessage(formatError(error));
    } finally {
      if (request.current?.controller === controller) request.current = null;
    }
  }

  return {
    isOffline,
    search,
    setSearch,
    candidates,
    hasMore,
    selection,
    state,
    message,
    resetResults,
    reset,
    searchFirstPage,
    loadMore,
    applyCandidate,
    submit,
  };
}

function formatError(error: unknown) {
  return error instanceof Error ? error.message : String(error);
}
