/** "#fda4af" as "253 164 175", what the board and the picture take. */
export function toneOf(color: string) {
  const value = Number.parseInt(color.slice(1), 16);
  return `${value >> 16} ${(value >> 8) & 255} ${value & 255}`;
}
