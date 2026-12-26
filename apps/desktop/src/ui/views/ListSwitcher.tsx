import { ClipboardPaste, Link2, Plus } from "lucide-react";
import { listText, type OnlineList } from "@playcounter/core/onlineList";
import { groupLists, type OwnTierList } from "@playcounter/core/ownTierList";
import { useAccount } from "../../account/session";
import { appLanguage, appLocale, getT } from "../../i18n";
import {
  officialCategories,
  type OfficialCategory,
} from "../../officialLists/bundledLists";
import { useAppStore } from "../../store";
import {
  ContextMenuItem,
  ContextMenuSeparator,
  ContextMenuSubmenu,
} from "../ContextMenu";

const t = getT("tierList");
const official = getT("officialLists");
const links = getT("shareLists");

const categoryName = (id: OfficialCategory) =>
  id === "series"
    ? official("Series")
    : id === "genres"
      ? official("Genres")
      : official("Years");

/** The name of one of the player's lists, as the menus show it. */
export const ownListName = (
  list: OwnTierList,
  all: readonly OwnTierList[],
): string =>
  list.copyOf && all.some((entry) => entry.id === list.copyOf)
    ? t("{{name}} (second version)", { name: list.name })
    : list.name;

/** The menu behind the page's title: every list, the player's own and the
 *  Official ones folded away under their categories. */
export function ListSwitcher({
  ownId,
  officialId,
  ratings,
  onRatings,
  onOwn,
  onOfficial,
  onNew,
  onPaste,
  onLinks,
}: {
  ownId: string | null;
  officialId: string | null;
  /** How many games are in My ratings. */
  ratings: number;
  onRatings: () => void;
  onOwn: (id: string) => void;
  onOfficial: (list: OnlineList) => void;
  onNew: () => void;
  onPaste: () => void;
  onLinks: () => void;
}) {
  const tierLists = useAppStore((state) => state.tierLists);
  const signedIn = useAccount((state) => state.session !== null);
  const { categories, loose } = groupLists(tierLists, appLocale());
  const ownItem = (list: OwnTierList) => (
    <ContextMenuItem
      key={list.id}
      title={list.name}
      selected={ownId === list.id}
      onClick={() => onOwn(list.id)}
    >
      {ownListName(list, tierLists)}
    </ContextMenuItem>
  );
  return (
    <>
      <ContextMenuItem
        selected={!ownId && !officialId}
        onClick={onRatings}
        suffix={
          <span className="pl-4 text-xs tabular-nums text-text-faint">
            {ratings.toLocaleString(appLocale())}
          </span>
        }
      >
        {t("My ratings")}
      </ContextMenuItem>
      {tierLists.length ? (
        <ContextMenuSubmenu label={t("Own lists")} current={ownId !== null}>
          {categories.map(({ name, lists }) => (
            <ContextMenuSubmenu
              key={name}
              label={name}
              current={lists.some((list) => list.id === ownId)}
            >
              {lists.map(ownItem)}
            </ContextMenuSubmenu>
          ))}
          {categories.length && loose.length ? <ContextMenuSeparator /> : null}
          {loose.map(ownItem)}
        </ContextMenuSubmenu>
      ) : null}
      <ContextMenuSubmenu
        label={official("Official Lists")}
        current={officialId !== null}
      >
        {officialCategories.map(({ id, lists }) => (
          <ContextMenuSubmenu
            key={id}
            label={categoryName(id)}
            current={lists.some((list) => list.origin.id === officialId)}
          >
            {lists.map((list) => (
              <ContextMenuItem
                key={list.origin.id}
                selected={officialId === list.origin.id}
                onClick={() => onOfficial(list)}
              >
                {listText(list.title, appLanguage())}
              </ContextMenuItem>
            ))}
          </ContextMenuSubmenu>
        ))}
      </ContextMenuSubmenu>
      <ContextMenuSeparator />
      <ContextMenuItem icon={Plus} onClick={onNew}>
        {t("New list")}
      </ContextMenuItem>
      <ContextMenuItem icon={ClipboardPaste} onClick={onPaste}>
        {links("Paste a link")}
      </ContextMenuItem>
      {signedIn ? (
        <ContextMenuItem icon={Link2} onClick={onLinks}>
          {links("My links")}
        </ContextMenuItem>
      ) : null}
    </>
  );
}
