import { BadgeCheck, CircleCheck, Mail, Monitor, RefreshCw } from "lucide-react";
import { useEffect, useState } from "react";
import { refreshAccount } from "../../account/runtime";
import { useAccount } from "../../account/session";
import { getT } from "../../i18n";
import { useAppStore } from "../../store";
import { NameDialog } from "../account/AccountDialogs";
import { HoldsList } from "../account/HoldsList";
import { PlayerCard } from "../account/PlayerCard";
import { ProfileStage } from "../account/ProfileStage";
import { Showcase } from "../account/Showcase";
import { openTierList } from "../tierListEntry";
import { SignInDialog } from "../account/SignInDialog";
import { Panel } from "../components";
import { Button } from "../primitives";

const t = getT("accounts");

function SignedOut() {
  const [signingIn, setSigningIn] = useState(false);
  const ended = useAccount((state) => state.ended);
  const points = [
    {
      icon: Monitor,
      title: t("New PC? Sign in and everything is there."),
      text: t("Games, hours, tiers, notes and shelves."),
    },
    {
      icon: RefreshCw,
      title: t("Your desktop and laptop show the same library."),
      text: t("Changes on one PC show up on the others."),
    },
    {
      icon: BadgeCheck,
      title: t("A player card that is yours."),
      text: t("Your hours, your top games, your S tier."),
    },
  ];
  return (
    <div className="grid max-w-[980px] gap-4">
      <Panel className="grid overflow-hidden lg:grid-cols-[1.15fr_1fr]">
        <div className="grid content-start gap-5 p-7">
          <h2 className="text-2xl font-bold leading-tight tracking-tight text-text">
            {t("Your gaming life, on every PC")}
          </h2>
          <ul className="grid gap-3">
            {points.map(({ icon: Icon, title, text }) => (
              <li key={title} className="flex gap-3">
                <Icon size={18} className="mt-0.5 shrink-0 text-accent" />
                <div>
                  <b className="block font-semibold text-text">{title}</b>
                  <span className="text-sm text-text-muted">{text}</span>
                </div>
              </li>
            ))}
          </ul>
          {ended ? (
            <p className="rounded-lg border border-border/60 bg-surface-hover/40 px-3 py-2.5 text-sm leading-6 text-text-muted">
              {t(
                "This PC was signed out of {{email}}. Sign in again to pick up where you left off. Anything tracked since then will sync to your account.",
                { email: ended.email },
              )}
            </p>
          ) : null}
          <div className="flex flex-wrap items-center gap-3">
            <Button
              variant="primary"
              icon={Mail}
              className="px-4 py-2.5 text-[15px]"
              onClick={() => setSigningIn(true)}
            >
              {t("Sign in with email")}
            </Button>
            <span className="text-[13px] text-text-faint">
              {t("No password. We send you a code.")}
            </span>
          </div>
        </div>
        <div className="flex items-center bg-bg/40 p-6">
          <PlayerCard preview className="w-full" />
        </div>
      </Panel>
      <Panel className="flex items-center gap-2.5 p-5 text-sm text-text-muted">
        <CircleCheck size={18} className="shrink-0 text-success" />
        <span>
          <b className="font-semibold text-text">
            {t("PlayCounter works without an account, exactly as it does now.")}
          </b>{" "}
          {t("Without one, everything stays on this PC.")}
        </span>
      </Panel>
      {/* What an account holds, and what is coming to it
          (docs/account-coming-plan.md). */}
      <Panel className="p-5">
        <h3 className="text-[15.5px] font-semibold tracking-tight text-text">
          {t("What an account holds")}
        </h3>
        <p className="mb-4 text-[13.5px] text-text-muted">
          {t("The same on every PC.")}
        </p>
        <HoldsList />
      </Panel>
      {signingIn ? <SignInDialog onClose={() => setSigningIn(false)} /> : null}
    </div>
  );
}

function SignedIn() {
  const session = useAccount((state) => state.session);
  const [naming, setNaming] = useState(false);
  const [editingShowcase, setEditingShowcase] = useState(false);

  useEffect(() => {
    void refreshAccount();
  }, []);

  if (!session) return null;

  // docs/profile-redesign-mockups.html, A: the banner is the page's stage,
  // the showcase under it as wide as the page.
  return (
    <div className="grid gap-4">
      <ProfileStage
        onEditName={() => setNaming(true)}
        onEditShowcase={() => setEditingShowcase(true)}
        onOpenSettings={() => {
          const store = useAppStore.getState();
          store.setSettingsGroup("account");
          store.setActiveView("settings");
        }}
      />
      <div className="mx-auto grid w-full max-w-[1680px] gap-4">
        <Showcase
          editing={editingShowcase}
          onDone={() => setEditingShowcase(false)}
          onOpenTiers={openTierList}
        />
      </div>
      {naming ? <NameDialog onClose={() => setNaming(false)} /> : null}
    </div>
  );
}

export default function AccountView() {
  const signedIn = useAccount((state) => Boolean(state.session));
  return signedIn ? <SignedIn /> : <SignedOut />;
}
