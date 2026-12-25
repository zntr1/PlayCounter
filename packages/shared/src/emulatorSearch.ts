// Only complete, known tokens count. A short subtitle or edition can also
// be in brackets, e.g. (DX), (HD) or (Demo).
const locales = new Set(
  (
    "u j e us usa ca canada jp jpn japan eu eur europe world asia " +
    "pal ntsc ntsc-u ntsc-j " +
    "kr kor korea cn chn china tw twn taiwan hk " +
    "au aus australia uk germany france spain italy " +
    "netherlands brazil russia sweden portugal mexico " +
    "en ja ko zh zh-hans zh-hant fr de es it pt pt-br en-us en-gb es-mx fr-ca " +
    "nl ru pl sv da no fi " +
    "ar cs el hu tr he th vi id ro sk bg hr sl et lt lv ms hi " +
    "eng ger deu fra fre spa ita por rus zho chi " +
    "english japanese korean chinese german french spanish italian portuguese"
  )
    .split(" ")
    .concat("south korea", "hong kong", "united kingdom"),
);

function isRomTag(raw: string) {
  const group = raw.normalize("NFKC").trim().toLowerCase();
  const tag = group.slice(1, -1).trim();
  return (
    group === "[!]" ||
    /^(?:rev(?:ision)?\.?\s*(?:\d+(?:\.\d+)*[a-z]?|[a-z])|v\d+(?:\.\d+)+)$/.test(
      tag,
    ) ||
    /^(?:disc|disk|cd|track|side|tape)\s*(?:\d+|[a-d])(?:\s*(?:of|\/)\s*\d+)?$/.test(
      tag,
    ) ||
    tag.split(",").every((part) => locales.has(part.trim()))
  );
}

/** For automatic searches and picker defaults only. Keep the original identity. */
export function stripEmulatorTags(value: string) {
  // A scene release group next to the region in older DS sets.
  let name = value.trim().replace(/(\([uje]\))\(supremacy\)$/i, "$1");
  let kept = "";
  // Walk the trailing groups only, preserving unknown ones in either order:
  // "Title (USA) (Demo) [!]" and "Title (Demo) (USA)" both keep "(Demo)".
  for (;;) {
    const group =
      /\s*(?:\([^()]*\)|\[[^[\]]*\]|（[^（）]*）|［[^［］]*］)$/.exec(name);
    if (!group) break;
    if (!isRomTag(group[0])) {
      kept = group[0] + kept;
    } else if (kept && /^\s/.test(group[0])) {
      // Keep the gap before the edition in "Title (U)(Beta)".
      kept = " " + kept.trimStart();
    }
    name = name.slice(0, group.index);
  }
  return (name + kept).trim();
}
