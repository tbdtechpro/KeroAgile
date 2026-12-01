/** Mix a CSS colour (a hex value or a var(...) reference) with transparency. */
export function tint(colour: string, percent: number): string {
  return `color-mix(in srgb, ${colour} ${percent}%, transparent)`
}
