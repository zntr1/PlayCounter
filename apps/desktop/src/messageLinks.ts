/* Links in messages to players (docs/player-messages-plan.md). Any https
   address may be one; the admin panel's public/messageRules.js reads texts
   by the same rule. */

/** The address as a browser reads it, or null. */
export function safeMessageLink(value: unknown): string | null {
  if (
    typeof value !== "string" ||
    value.length > 500 ||
    /[\s()<>"\\]/.test(value)
  )
    return null;
  try {
    const url = new URL(value);
    return url.protocol === "https:" &&
      url.hostname.includes(".") &&
      !url.username &&
      !url.password
      ? url.href
      : null;
  } catch {
    return null;
  }
}

export type MessageTextPart = { words: string; link?: string };

/** [words](https://…). Anything else stays the text it is. */
export function messageTextParts(text: string): MessageTextPart[] {
  const parts: MessageTextPart[] = [];
  let end = 0;
  for (const match of text.matchAll(
    /\[([^[\]\n]+)\]\((https:\/\/[^\s()]+)\)/g,
  )) {
    const link = safeMessageLink(match[2]);
    if (!link) continue;
    if (match.index > end) parts.push({ words: text.slice(end, match.index) });
    parts.push({ words: match[1]!, link });
    end = match.index + match[0].length;
  }
  if (end < text.length) parts.push({ words: text.slice(end) });
  return parts;
}

const OWN_PAGES = new Set([
  "https://ko-fi.com/playcounter",
  "https://discord.gg/FeW3jUhR4h",
  "https://discord.gg/t2nG3jaEEY",
]);

/** PlayCounter's own pages open right away. For any other the player is told
 *  first where the link goes. */
export function isOwnPage(link: string) {
  return (
    OWN_PAGES.has(link) || new URL(link).origin === "https://playcounter.app"
  );
}
