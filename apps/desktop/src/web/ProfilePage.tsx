import { Lock, LogOut, Mail } from "lucide-react";
import { useState } from "react";
import { useAccount } from "../account/session";
import { getT } from "../i18n";
import { PlayerCard } from "../ui/account/PlayerCard";
import { Showcase } from "../ui/account/Showcase";
import { Button } from "../ui/primitives";
import { signOut, useWebLibrary } from "./library";
import { OfflineNote } from "./LibraryPage";
import { Card } from "./parts";

const t = getT("web");
const accounts = getT("accounts");

/** The player's card and showcase, to look at; changed in the app. */
export function ProfilePage() {
  const email = useAccount((state) => state.session?.email);
  const loaded = useWebLibrary((state) => state.loaded);
  const [leaving, setLeaving] = useState(false);
  if (!loaded) return null;
  return (
    <div className="md:mx-auto md:max-w-[980px]">
      <h1 className="pb-3 pt-2 text-[26px] font-bold tracking-tight md:pt-6">
        {accounts("Profile")}
      </h1>
      <OfflineNote />
      <div className="mt-1 grid grid-cols-[minmax(0,1fr)] gap-3 md:gap-4">
        <PlayerCard readOnly />
        <Showcase editing={false} onDone={() => undefined} />
        <Card className="grid grid-cols-[minmax(0,1fr)] gap-3">
          <div className="flex items-center gap-3">
            <Mail size={18} className="shrink-0 text-text-muted" />
            <div className="min-w-0 flex-1">
              <b className="block truncate font-semibold">{email}</b>
              <span className="text-[12.5px] text-text-faint">
                {t("Signed in in this browser")}
              </span>
            </div>
            <Button
              icon={LogOut}
              loading={leaving}
              onClick={() => {
                setLeaving(true);
                void signOut();
              }}
            >
              {accounts("Sign out")}
            </Button>
          </div>
          <p className="flex gap-3 border-t border-border/50 pt-3 text-[12.5px] text-text-faint">
            <Lock size={16} className="mt-px shrink-0" />
            {t(
              "Your library is kept in this browser until you sign out. You change your profile and showcase in the PlayCounter app.",
            )}
          </p>
        </Card>
      </div>
    </div>
  );
}
