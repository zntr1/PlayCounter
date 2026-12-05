/**
 * The place a player picked in a save window, ending in what is saved there.
 * PlayCounter writes a picture only under a .png name and a backup only under
 * a .json name (src-tauri/src/lib.rs), and the save window lets a player type
 * any name: one without the ending, or with another, gets the ending added.
 */
export function savePathEnding(path: string, ending: "png" | "json") {
  return path.toLowerCase().endsWith(`.${ending}`) ? path : `${path}.${ending}`;
}
