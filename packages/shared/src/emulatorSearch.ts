// Dump sets tag their files freely: regions, languages, revisions, serials,
// "(SGB Enhanced)", "(PRG0)". Only these words mark a different game or
// edition, which may not pass for the full game.
const editionTag =
  /\b(?:demo|taikenban|kiosk|trial|sample|preview|alpha|beta|proto(?:type)?|hack|mod|translat(?:ed|ion)|edition|remaster(?:ed)?|remake|remix|cut|dx|hd)\d*\b|体験版/;

/** For automatic searches and picker defaults only. Keep the original identity. */
export function stripEmulatorTags(value: string) {
  let name = value.trim();
  let kept = "";
  // Walk the trailing groups only, keeping editions in either order:
  // "Title (USA) (Demo) [!]" and "Title (Demo) (USA)" both keep "(Demo)".
  for (;;) {
    const group =
      /\s*(?:\([^()]*\)|\[[^[\]]*\]|（[^（）]*）|［[^［］]*］)$/.exec(name);
    if (!group) break;
    if (editionTag.test(group[0].normalize("NFKC").toLowerCase())) {
      kept = group[0] + kept;
    } else if (kept && /^\s/.test(group[0])) {
      // Keep the gap before the edition in "Title (U)(Beta)".
      kept = " " + kept.trimStart();
    }
    name = name.slice(0, group.index);
  }
  return (name + kept).trim();
}
