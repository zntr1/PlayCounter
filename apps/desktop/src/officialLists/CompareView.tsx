import type { CSSProperties } from "react";
import {
  compareResults,
  gameTitle,
  listText,
  type ListResult,
  type OnlineList,
} from "@playcounter/core/onlineList";
import { appLanguage, getT } from "../i18n";
import { ListCover } from "./ListCover";
import { toneOf } from "./tones";

const t = getT("officialLists");

/** Differences shown at once; the two lists below show the rest. */
const MOST = 8;

function TierName({ list, tier }: { list: OnlineList; tier: number }) {
  return (
    <span
      className="inline-block max-w-full rounded-md px-2 py-0.5 text-[13px] font-bold text-black [overflow-wrap:anywhere]"
      style={{ background: list.tiers[tier].color }}
    >
      {listText(list.tiers[tier].name, appLanguage())}
    </span>
  );
}

/** A result to look at: the same rows as the board, nothing to click. */
export function ResultRows({
  list,
  result,
  label,
}: {
  list: OnlineList;
  result: ListResult;
  label: string;
}) {
  return (
    <div role="group" aria-label={label} className="grid gap-1">
      {list.tiers.map((tier, index) => {
        const name = listText(tier.name, appLanguage());
        return (
          <section
            key={tier.id}
            aria-label={name}
            data-result-tier={tier.id}
            style={{ "--t": toneOf(tier.color) } as CSSProperties}
            className="grid grid-cols-[84px_minmax(0,1fr)] overflow-hidden rounded-[10px] bg-[rgb(var(--t)/0.12)]"
          >
            <b
              dir="auto"
              className="grid place-items-center bg-[rgb(var(--t))] p-1.5 text-center font-extrabold leading-tight text-black [overflow-wrap:anywhere]"
              style={{ fontSize: name.length === 1 ? 30 : 13 }}
            >
              {name}
            </b>
            <ul className="m-0 flex min-h-[84px] list-none flex-wrap content-start gap-1.5 px-2 py-1.5">
              {result.tiers[index].map((game) => (
                <li key={game} title={gameTitle(list.games[game])}>
                  <span className="sr-only">{gameTitle(list.games[game])}</span>
                  <span aria-hidden="true">
                    <ListCover
                      game={list.games[game]}
                      className="h-[72px] w-[54px] rounded-md"
                    />
                  </span>
                </li>
              ))}
            </ul>
          </section>
        );
      })}
    </div>
  );
}

/** Two results side by side. Only the games both rated count. `original`: the
 *  first is how the list was shared, not the visitor's own. */
export function CompareView({
  list,
  mine,
  theirs,
  original = false,
}: {
  list: OnlineList;
  mine: ListResult;
  theirs: ListResult;
  original?: boolean;
}) {
  const { games, same } = compareResults(mine, theirs);
  const different = games.filter((game) => game.distance > 0).slice(0, MOST);
  return (
    <div className="grid gap-6">
      {games.length ? (
        <p className="text-base text-text">
          {original
            ? t("Both lists agree on {{same}} of {{count, number}} games.", {
                same,
                count: games.length,
              })
            : t("You agree on {{same}} of {{count, number}} games.", {
                same,
                count: games.length,
              })}
        </p>
      ) : (
        <p className="rounded-xl border border-border bg-surface px-4 py-3 text-text">
          {t(
            "You two haven't rated any of the same games yet, so there is nothing to compare. Rate a few games from the shared list.",
          )}
        </p>
      )}
      {different.length ? (
        <section aria-labelledby="list-differences">
          <h2 id="list-differences" className="mb-3 text-xl font-bold">
            {t("Biggest differences")}
          </h2>
          <ul className="m-0 grid list-none gap-2 p-0 sm:grid-cols-2">
            {different.map(({ game, mine: own, theirs: other }) => (
              <li
                key={game}
                data-difference={game}
                className="flex items-center gap-3 rounded-xl border border-border bg-surface p-2.5"
              >
                <ListCover
                  game={list.games[game]}
                  className="h-[72px] w-[54px] shrink-0 rounded-md"
                />
                <div className="min-w-0 flex-1">
                  <b className="block text-[15px] leading-snug text-text">
                    {gameTitle(list.games[game])}
                  </b>
                  <dl className="m-0 mt-1.5 grid grid-cols-[auto_minmax(0,1fr)] items-center gap-x-2 gap-y-1 text-[13px]">
                    <dt>{original ? t("Original list") : t("You")}</dt>
                    <dd className="m-0">
                      <TierName list={list} tier={own} />
                    </dd>
                    <dt>{t("Shared list")}</dt>
                    <dd className="m-0">
                      <TierName list={list} tier={other} />
                    </dd>
                  </dl>
                </div>
              </li>
            ))}
          </ul>
        </section>
      ) : null}
      <div className="grid gap-6 lg:grid-cols-2">
        {(
          [
            ["mine", original ? t("Original list") : t("Your list"), mine],
            ["theirs", t("Shared list"), theirs],
          ] as const
        ).map(([id, name, result]) => (
          <section key={id}>
            <h2 className="mb-3 text-xl font-bold">{name}</h2>
            <ResultRows list={list} result={result} label={name} />
          </section>
        ))}
      </div>
    </div>
  );
}
