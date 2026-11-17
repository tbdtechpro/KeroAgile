import { tint } from './colour'
test('tint mixes a CSS variable with transparency', () => {
  expect(tint('var(--ka-yellow)', 20)).toBe('color-mix(in srgb, var(--ka-yellow) 20%, transparent)')
})
