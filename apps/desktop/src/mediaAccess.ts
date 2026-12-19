import { invoke } from "@tauri-apps/api/core";
import { isVisiting } from "@playcounter/core/account/visitFlag";

/** All local media belongs to the owner, even for the same game id.
 * Ignore results from requests that crossed the start of a visit. */
export async function invokeMedia<T>(
  command: string,
  args?: Record<string, unknown>,
) {
  if (isVisiting()) throw new DOMException("Aborted", "AbortError");
  const result = await (args ? invoke<T>(command, args) : invoke<T>(command));
  if (isVisiting()) throw new DOMException("Aborted", "AbortError");
  return result;
}
