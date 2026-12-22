/** Dusk: blue-green ground, warm lamps, and one red that only ever means danger. */
export const C = {
  void: '#12303a',
  street: '#27454c',
  streetLine: '#5d7c7c',
  ground: '#3c7a6e',
  groundLight: '#478778',
  groundDark: '#336c65',
  roofs: '#1a3d47',
  ink: '#0d2228',
  lamp: '#ffc867',
  lampDeep: '#e8963f',
  cream: '#f3ecd8',
  danger: '#ff4d47',
  wood: '#a9764a',
  woodDark: '#75502f',
  metal: '#8fa9ab',
  metalDark: '#4d6a70',
  steel: '#c6d5d2',
  leaf: '#7cc47a',
  leafDark: '#3f8a58',
  part: '#8fc7f0',
  zombie: '#8fa67a',
  zombieDark: '#5b7058',
};
export const RES_COLOR = { scrap: C.lamp, food: '#9be08a', parts: C.part } as const;

export const SKIN = ['#f2c9a0', '#d9a06f', '#a86f45', '#7a4b2e', '#efb58c'];
export const HAIR = ['#2b1d16', '#6b3f22', '#c98b3c', '#d9d2c4', '#8a3b2a', '#1a2430'];
export const SHIRT = ['#e07a4f', '#4f9bb0', '#d9b44a', '#7f79c0', '#6fae72', '#c86f8d', '#c9d0c0'];
/** Stable appearance from a survivor's seed; used on the map and in portraits. */
export const looks = (n: number) => ({
  skin: SKIN[n % 5], hair: HAIR[Math.floor(n / 5) % 6], shirt: SHIRT[Math.floor(n / 30) % 7],
  style: Math.floor(n / 210) % 5, brow: Math.floor(n / 1050) % 3, extra: Math.floor(n / 3150) % 5,
});
