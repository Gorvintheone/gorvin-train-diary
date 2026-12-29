// The logo: an athlete pushing a sled. Shapes with a `width` are lines, the others are filled.
export const MARK = {
  x: 0, y: 16, width: 97, height: 76,
  shapes: [
    { d: 'M36.5 25a8.5 8.5 0 1 0 17 0a8.5 8.5 0 1 0-17 0' },
    { d: 'M41 44L23 55', width: 14, round: true },
    { d: 'M23 55L37 68L30 87', width: 10, round: true },
    { d: 'M23 55L18 72L5 82', width: 10, round: true },
    { d: 'M41 44L61 48', width: 8, round: true },
    { d: 'M65 26V87H97', width: 8 },
    { d: 'M74 48H93V60H74ZM74 65H93V77H74Z' },
  ],
}
