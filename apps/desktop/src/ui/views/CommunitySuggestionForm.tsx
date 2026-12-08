import clsx from "clsx";
import { Check, Gamepad2, Search, Send } from "lucide-react";
import type { CommunityMetadataCandidate } from "@playcounter/shared";
import { useState } from "react";
import {
  isSearchableGameQuery,
  type CommunityMetadataSearchOptions,
  type CommunityMetadataSort,
} from "../../communityMetadataSearch";
import { getT } from "../../i18n";
import { formatLocalizedSearchPlatforms } from "../../igdbTerms";
import { Button, Input, Modal, Select } from "../primitives";

const t = getT("discovered");

export function CommunitySuggestionForm({
  candidates,
  exeName,
  hasMore,
  isOffline,
  message,
  search,
  selection,
  state,
  title = t("Suggest community game"),
  practice = false,
  localOnly = false,
  localAction,
  onApplyCandidate,
  onCancel,
  onLoadMore,
  onSearch,
  onSearchChange,
  onSearchOptionsChange,
  onSubmit,
}: {
  candidates: CommunityMetadataCandidate[];
  exeName: string;
  hasMore?: boolean;
  isOffline?: boolean;
  message: string;
  search: string;
  selection: CommunityMetadataCandidate | null;
  state: "idle" | "loading" | "loading-more" | "saving" | "saved" | "error";
  title?: string;
  /** A guide's sample search. "share" stands in for Add & Share and keeps
   *  that dialog's own button. */
  practice?: boolean | "share";
  /** A pick that stays on this PC and is never sent (My Games' Change
   *  game). */
  localOnly?: boolean;
  /** Title and button of a local search, e.g. "Change game". */
  localAction?: string;
  onApplyCandidate: (candidate: CommunityMetadataCandidate) => void;
  onCancel: () => void;
  onLoadMore?: (options: CommunityMetadataSearchOptions) => void;
  onSearch: (options: CommunityMetadataSearchOptions) => void;
  onSearchChange: (value: string) => void;
  onSearchOptionsChange?: () => void;
  onSubmit: () => void;
}) {
  const busy =
    state === "loading" || state === "loading-more" || state === "saving";
  const [releaseYearInput, setReleaseYearInput] = useState("");
  const [sort, setSort] = useState<CommunityMetadataSort>("relevance");
  const parsedReleaseYear = Number(releaseYearInput);
  const releaseYearValid =
    !releaseYearInput ||
    (/^\d{4}$/.test(releaseYearInput) &&
      parsedReleaseYear >= 1950 &&
      parsedReleaseYear <= 2100);
  const searchOptions: CommunityMetadataSearchOptions = {
    sort,
    ...(releaseYearInput && releaseYearValid
      ? { releaseYear: parsedReleaseYear }
      : {}),
  };
  const canSubmit =
    Boolean(selection?.coverUrl) && !busy && state !== "saved" && !isOffline;

  const footer = (
    <div className="flex flex-col gap-3 sm:flex-row sm:items-center sm:justify-between">
      <div
        className={clsx(
          "text-sm",
          state === "error"
            ? "text-danger"
            : state === "saved"
              ? "text-success"
              : "text-text-muted",
        )}
      >
        {isOffline
          ? t("Database search is unavailable offline.")
          : message || (!selection ? t("Select a result to continue.") : "")}
      </div>
      <div className="flex shrink-0 justify-end gap-3">
        <Button variant="ghost" onClick={onCancel}>
          {t("Cancel")}
        </Button>
        <Button
          type="submit"
          form="community-suggestion-form"
          variant="primary"
          icon={localOnly ? Check : Send}
          disabled={!canSubmit}
        >
          {state === "saving"
            ? t("Adding…")
            : practice === true
              ? t("Confirm sample match")
              : localOnly
                ? (localAction ?? t("Add"))
                : t("Add and share")}
        </Button>
      </div>
    </div>
  );

  return (
    <Modal
      dataTour={practice ? "demo-sample-search" : undefined}
      backdropDataTour={practice ? "demo-library-modal" : undefined}
      size="wide"
      labelId="community-suggestion-dialog-title"
      eyebrow={
        practice
          ? t("Practice · nothing is submitted")
          : localOnly
            ? t("This PC only")
            : t("Community")
      }
      title={localOnly ? (localAction ?? t("Find the game")) : title}
      subtitle={t("Link the correct game to {{exeName}}", { exeName })}
      icon={Send}
      onClose={onCancel}
      bodyClassName="flex overflow-hidden !p-0"
      footer={footer}
    >
      <form
        id="community-suggestion-form"
        className="flex min-h-0 flex-1 flex-col bg-bg"
        onSubmit={(event) => {
          event.preventDefault();
          if (isOffline) return;
          onSubmit();
        }}
      >
        <div className="flex shrink-0 flex-col gap-3 border-b border-border p-5">
          <div className="flex items-center gap-2">
            <div className="relative h-10 min-w-0 flex-1">
              <span className="pointer-events-none absolute inset-y-0 left-0 grid w-10 place-items-center text-text-faint">
                <Search size={16} />
              </span>
              <Input
                value={search}
                onChange={(event) => onSearchChange(event.target.value)}
                onKeyDown={(event) => {
                  if (event.key === "Enter") {
                    event.preventDefault();
                    if (
                      isSearchableGameQuery(search) &&
                      releaseYearValid &&
                      !isOffline
                    )
                      onSearch(searchOptions);
                  }
                }}
                disabled={isOffline}
                maxLength={120}
                data-autofocus
                placeholder={t("Search by game title or IGDB ID...")}
                className="h-10 w-full pl-10 text-base"
              />
            </div>
            <Button
              variant="primary"
              icon={Search}
              loading={state === "loading"}
              disabled={
                busy ||
                isOffline ||
                !isSearchableGameQuery(search) ||
                !releaseYearValid
              }
              title={
                isOffline ? t("Database search unavailable offline") : undefined
              }
              onClick={() => onSearch(searchOptions)}
              className="h-10 shrink-0 px-5"
            >
              {t("Search")}
            </Button>
          </div>
          <div className="flex flex-wrap items-end gap-3">
            <label className="flex flex-col gap-1 text-xs font-medium text-text-muted">
              {t("Release year")}
              <Input
                type="text"
                inputMode="numeric"
                pattern="[0-9]*"
                maxLength={4}
                value={releaseYearInput}
                onChange={(event) => {
                  setReleaseYearInput(
                    event.target.value.replace(/\D/g, "").slice(0, 4),
                  );
                  onSearchOptionsChange?.();
                }}
                onKeyDown={(event) => {
                  if (event.key !== "Enter") return;
                  event.preventDefault();
                  if (
                    isSearchableGameQuery(search) &&
                    releaseYearValid &&
                    !isOffline
                  )
                    onSearch(searchOptions);
                }}
                disabled={busy || isOffline}
                placeholder={t("Any year")}
                aria-invalid={!releaseYearValid}
                className={clsx(
                  "h-9 w-28",
                  !releaseYearValid && "border-danger focus:border-danger",
                )}
              />
            </label>
            <label className="flex flex-col gap-1 text-xs font-medium text-text-muted">
              {t("Sort by")}
              <Select
                value={sort}
                onChange={(event) => {
                  setSort(event.target.value as CommunityMetadataSort);
                  onSearchOptionsChange?.();
                }}
                disabled={busy || isOffline}
                className="h-9 !py-0"
              >
                <option value="relevance">{t("IGDB relevance")}</option>
                <option value="release-desc">{t("Newest release")}</option>
                <option value="release-asc">{t("Oldest release")}</option>
              </Select>
            </label>
            {!releaseYearValid ? (
              <span className="pb-2 text-xs text-danger">
                {t("Enter a year from 1950 to 2100.")}
              </span>
            ) : null}
          </div>
        </div>

        <div className="min-h-0 flex-1 overflow-y-auto p-5">
          {state === "loading" ? (
            <div className="grid h-full place-items-center rounded-md border border-dashed border-border bg-surface p-10 text-center text-sm text-text-muted">
              <div className="flex flex-col items-center gap-3">
                <span className="animate-spin text-text-faint">
                  <Search size={24} />
                </span>
                {t("Searching database...")}
              </div>
            </div>
          ) : candidates.length > 0 ? (
            <div className="flex flex-col gap-5">
              <div className="grid grid-cols-2 gap-4 sm:grid-cols-3 md:grid-cols-4 lg:grid-cols-5">
                {candidates.map((candidate) => {
                  const selected = selection?.igdbId === candidate.igdbId;
                  const missingCover = !candidate.coverUrl;
                  const platforms = formatLocalizedSearchPlatforms(
                    candidate.platforms,
                    2,
                  );

                  return (
                    <button
                      key={candidate.igdbId}
                      type="button"
                      onClick={() => onApplyCandidate(candidate)}
                      disabled={missingCover}
                      className={clsx(
                        "group relative flex flex-col overflow-hidden rounded-lg border text-left transition focus:outline-none focus:ring-2 focus:ring-accent",
                        selected
                          ? "border-accent bg-accent/5 ring-1 ring-accent"
                          : "border-border bg-surface hover:border-text-muted",
                        missingCover &&
                          "cursor-not-allowed opacity-60 hover:border-border",
                      )}
                    >
                      <div className="aspect-[3/4] w-full bg-surface-hover">
                        {candidate.coverUrl ? (
                          <img
                            src={candidate.coverUrl}
                            alt=""
                            className="h-full w-full object-cover transition duration-300 group-hover:scale-105"
                          />
                        ) : (
                          <div className="grid h-full place-items-center text-text-faint">
                            <Gamepad2 size={32} className="opacity-50" />
                          </div>
                        )}
                      </div>

                      <div className="flex flex-1 flex-col p-3">
                        <span
                          className="line-clamp-2 text-sm font-medium leading-tight text-text"
                          title={candidate.name}
                        >
                          {candidate.name}
                        </span>
                        {platforms && (
                          <span
                            className="mt-1 truncate text-xs text-text-muted"
                            title={platforms.tooltip}
                          >
                            {platforms.summary}
                          </span>
                        )}
                        <div className="mt-auto pt-2 flex items-center justify-between text-xs text-text-faint">
                          <span>
                            {missingCover
                              ? t("No cover available")
                              : practice
                                ? t("Sample")
                                : t("ID: {{id}}", { id: candidate.igdbId })}
                          </span>
                          {candidate.releaseYear && (
                            <span className="shrink-0 rounded-md bg-surface-hover px-1.5 py-0.5">
                              {candidate.releaseYear}
                            </span>
                          )}
                        </div>
                      </div>

                      {selected && (
                        <div className="absolute right-2 top-2 rounded-full bg-accent p-1 text-accent-fg shadow-sm">
                          <Check size={14} />
                        </div>
                      )}
                    </button>
                  );
                })}
              </div>
              {hasMore && onLoadMore ? (
                <Button
                  type="button"
                  variant="secondary"
                  loading={state === "loading-more"}
                  disabled={busy || isOffline}
                  onClick={() => onLoadMore(searchOptions)}
                  className="mx-auto min-w-40"
                >
                  {t("Load more matches")}
                </Button>
              ) : null}
            </div>
          ) : (
            <div className="grid h-full place-items-center rounded-md border border-dashed border-border bg-surface p-10 text-center text-text-muted">
              <div className="max-w-sm">
                <div className="mx-auto mb-4 grid h-12 w-12 place-items-center rounded-full bg-surface-hover">
                  <Search size={20} className="text-text-faint" />
                </div>
                <h3 className="mb-2 font-medium text-text">
                  {t("No game selected")}
                </h3>
                <p className="text-sm">
                  {t(
                    "Search the database using the field above to find and select the correct game metadata for this executable.",
                  )}
                </p>
              </div>
            </div>
          )}
        </div>
      </form>
    </Modal>
  );
}
