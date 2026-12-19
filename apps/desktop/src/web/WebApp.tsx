import {
  ArrowUp,
  Gamepad2,
  History,
  LogOut,
  RefreshCw,
  Search,
  UserRound,
} from "lucide-react";
import i18next from "i18next";
import { useEffect, useReducer } from "react";
import { usePlayerCard } from "../account/playerCardStore";
import { useAccount } from "../account/session";
import { requestCovers, useCurrentCovers } from "../currentCovers";
import { getT } from "../i18n";
import { cn } from "../ui/cn";
import { ContextMenu, ContextMenuItem, useAnchoredMenu } from "../ui/ContextMenu";
import { GameCover } from "../ui/GameCover";
import { usePlayerProfileArt } from "../ui/account/profileArt";
import { GamePage } from "./GamePage";
import { HistoryPage } from "./HistoryPage";
import { refreshLibrary, signOut, useWebLibrary } from "./library";
import { LibraryPage } from "./LibraryPage";
import { Brand } from "./parts";
import { ProfilePage } from "./ProfilePage";
import { SignInPage } from "./SignInPage";
import {
  goToSearch,
  toTop,
  useOpenGame,
  useScrolledPast,
  useTab,
  useTyping,
  type Tab,
} from "./state";
import { apiEndpoint, webOwner } from "./webAccount";

const t = getT("web");
const myGames = getT("myGames");
const accounts = getT("accounts");

function tabs(): { id: Tab; icon: typeof Gamepad2; label: string }[] {
  return [
    { id: "library", icon: Gamepad2, label: myGames("My Games") },
    { id: "history", icon: History, label: myGames("My History") },
    { id: "profile", icon: UserRound, label: accounts("Profile") },
  ];
}

/** The library in the browser (docs/web-library-plan.md). */
export function WebApp() {
  const owner = useAccount((state) => state.session && webOwner());
  // The account's language arrives with the library: draw everything anew.
  const [language, redraw] = useReducer((count: number) => count + 1, 0);
  useEffect(() => {
    i18next.on("languageChanged", redraw);
    return () => i18next.off("languageChanged", redraw);
  }, []);
  if (!owner) return <SignInPage key={language} />;
  return <Library key={owner + language} />;
}

function Library() {
  const loaded = useWebLibrary((state) => state.loaded);
  const offline = useWebLibrary((state) => state.offline);
  const { pictureGame } = usePlayerProfileArt();
  const coverId =
    loaded && pictureGame?.source !== "custom"
      ? pictureGame?.igdbId
      : undefined;
  useEffect(() => {
    // Keep only this picture in memory. Signing out of the web library
    // must not leave the player's game IDs in the desktop's disk cache.
    if (!coverId) return;
    const request = new AbortController();
    void requestCovers([coverId], apiEndpoint(), request.signal)
      .then((covers) => {
        const cover = covers.find((entry) => entry.igdbId === coverId);
        if (cover?.coverUrl && !request.signal.aborted) {
          useCurrentCovers.setState({
            byIgdbId: new Map([[coverId, cover.coverUrl]]),
          });
        }
      })
      .catch(() => {}); // The saved cover still works offline.
    return () => {
      request.abort();
      useCurrentCovers.setState({ byIgdbId: new Map() });
    };
  }, [coverId]);
  const [tab, setTab] = useTab();
  const open = useOpenGame((state) => state.key);
  // The search field is out of sight: the header offers it.
  const searchGone = useScrolledPast(240) && tab === "library";
  const far = useScrolledPast(900);
  // The keyboard is open: the bars at the bottom would ride up with it.
  const typing = useTyping();

  // The copy at once, then what changed; again whenever the page comes back.
  useEffect(() => {
    void refreshLibrary();
    const back = () => {
      if (document.visibilityState === "visible") void refreshLibrary();
    };
    document.addEventListener("visibilitychange", back);
    return () => document.removeEventListener("visibilitychange", back);
  }, []);

  return (
    <div className="min-h-[100dvh] bg-bg text-text">
      <header className="sticky top-0 z-20 border-b border-transparent bg-bg/95 pt-[env(safe-area-inset-top)] backdrop-blur md:border-border/55 md:bg-gradient-to-b md:from-surface md:to-bg">
        <div className="flex h-14 items-center justify-between gap-2.5 px-4 md:hidden">
          <Brand size={19} />
          <span className="flex items-center">
            {searchGone ? <SearchButton /> : null}
            <RefreshButton />
          </span>
        </div>
        <div className="mx-auto hidden h-16 max-w-[1120px] items-center gap-7 px-7 md:flex">
          <Brand size={19} />
          <nav className="flex gap-1">
            {tabs().map((entry) => (
              <button
                key={entry.id}
                type="button"
                onClick={() => setTab(entry.id)}
                className={cn(
                  "flex h-[38px] items-center gap-2 rounded-[10px] px-3.5 text-[14.5px] font-medium",
                  tab === entry.id
                    ? "bg-accent/[0.12] text-accent"
                    : "text-text/75 hover:bg-surface-hover",
                )}
              >
                <entry.icon size={17} />
                {entry.label}
              </button>
            ))}
          </nav>
          <div className="ml-auto flex items-center gap-2.5">
            {searchGone ? <SearchButton /> : null}
            <RefreshButton />
            <Me />
          </div>
        </div>
      </header>
      <main className="mx-auto w-full max-w-[1120px] px-4 pb-[calc(env(safe-area-inset-bottom)+96px)] md:px-7 md:pb-12">
        {!loaded && offline ? (
          <div className="grid justify-items-center gap-4 py-24 text-sm">
            <p role="status" className="text-text-muted">{t("Offline")}</p>
            <button className="font-semibold text-accent" onClick={() => void refreshLibrary()}>
              {t("Look for changes")}
            </button>
            <button className="text-text-muted hover:text-text" onClick={() => void signOut()}>
              {accounts("Sign out")}
            </button>
          </div>
        ) : tab === "history" ? <HistoryPage /> : tab === "profile" ? <ProfilePage /> : <LibraryPage />}
      </main>
      <nav
        className={cn(
          "fixed inset-x-0 bottom-0 z-20 grid grid-cols-3 border-t border-border/60 bg-surface/95 px-2.5 pb-[max(env(safe-area-inset-bottom),10px)] pt-1.5 backdrop-blur md:hidden",
          typing && "hidden",
        )}
      >
        {tabs().map((entry) => (
          <button
            key={entry.id}
            type="button"
            onClick={() => setTab(entry.id)}
            className={cn(
              "flex flex-col items-center gap-[3px] py-1.5 text-[11px] font-semibold",
              tab === entry.id ? "text-accent" : "text-text-muted",
            )}
          >
            <entry.icon size={22} />
            {entry.label}
          </button>
        ))}
      </nav>
      {far && !open && !typing ? (
        <button
          type="button"
          onClick={toTop}
          aria-label={t("Back to top")}
          title={t("Back to top")}
          className="fixed bottom-[calc(env(safe-area-inset-bottom)+84px)] right-4 z-20 grid h-11 w-11 place-items-center rounded-full border border-border bg-surface/95 text-text shadow-raised backdrop-blur md:bottom-8 md:right-8"
        >
          <ArrowUp size={20} />
        </button>
      ) : null}
      {loaded && open ? <GamePage id={open} /> : null}
    </div>
  );
}

function SearchButton() {
  return (
    <button
      type="button"
      title={t("Search your games")}
      aria-label={t("Search your games")}
      onClick={goToSearch}
      className="grid h-[38px] w-[38px] place-items-center rounded-[10px] text-text-muted hover:bg-surface-hover hover:text-text"
    >
      <Search size={18} />
    </button>
  );
}

function RefreshButton() {
  const loading = useWebLibrary((state) => state.loading);
  return (
    <button
      type="button"
      title={t("Look for changes")}
      aria-label={t("Look for changes")}
      disabled={loading}
      onClick={() => void refreshLibrary()}
      className="grid h-[38px] w-[38px] place-items-center rounded-[10px] text-text-muted hover:bg-surface-hover hover:text-text"
    >
      <RefreshCw size={18} className={loading ? "animate-spin" : undefined} />
    </button>
  );
}

function Me() {
  const name = useAccount((state) => state.session?.displayName);
  const art = usePlayerProfileArt();
  const card = usePlayerCard((state) => state.card);
  const menu = useAnchoredMenu();
  return (
    <>
      <button
        ref={menu.anchorRef}
        type="button"
        onClick={menu.toggle}
        aria-haspopup="menu"
        aria-expanded={menu.open}
        className="flex items-center gap-2.5 rounded-full font-semibold hover:opacity-85"
      >
        <span className="h-8 w-8 overflow-hidden rounded-full bg-surface-hover shadow-[0_0_0_2px_rgb(var(--color-accent)/0.8)]">
          {art.picture && card ? (
            <GameCover src={art.picture} alt="" className="h-full w-full object-cover" />
          ) : null}
        </span>
        {name ?? null}
      </button>
      <ContextMenu
        open={menu.open}
        position={menu.position}
        onClose={menu.close}
        anchorRef={menu.anchorRef}
        ariaLabel={accounts("Profile")}
      >
        <ContextMenuItem
          icon={LogOut}
          onClick={() => {
            menu.close();
            void signOut();
          }}
        >
          {accounts("Sign out")}
        </ContextMenuItem>
      </ContextMenu>
    </>
  );
}
