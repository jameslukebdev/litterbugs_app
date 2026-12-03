// Litterbugs brand tokens for the app, matched to the website
// (apps/web/components/public-website/brand.module.css and app/globals.css).
// Use these instead of typing colour values into screens.

export const colors = Object.freeze({
  white: '#FFFFFF',
  black: '#000000',

  // Brand purple (website --green / --green-dark / --green-soft)
  primaryDark: '#4438BB',
  primary: '#5146ED',
  primaryLight: '#A89AE0',
  primaryBorder: '#D8D1F0',
  primarySoft: '#EFEDFF',
  primaryTint: '#F9F7FF',

  // Text and surfaces (website --ink, body, --muted, --line, --soft)
  ink: '#292932',
  body: '#4A4857',
  muted: '#686477',
  subtle: '#9A97A6',
  lineStrong: '#CFCBDC',
  line: '#E3DFF0',
  mist: '#F4F3F7',
  soft: '#F8F7FC',

  // Report states: ladybug = needs a cleanup, cocoon = being cleaned,
  // flower = cleaned up. Shown as the bug + coloured text on white.
  needsCleanup: '#A8323B',
  availableCardEdge: '#ED9DA2',
  availableCardShadow: '#F7CDD0',
  availableSelectedEdge: '#D87C84',
  beingCleaned: '#2F6B3A',
  done: '#176350',
  doneBorder: '#B9E9DD',
  doneCardEdge: '#8ED7C5',
  doneSelectedEdge: '#6CC6AF',
  doneSoft: '#E2F8F3',
  expired: '#5C5966',

  // Accent inks with their hover tints (website footer and account nav)
  red: '#AC343B',
  redSoft: '#FFF0EE',
  yellow: '#775700',
  yellowSoft: '#FFF4CC',
  // Website fund breakdown / starting-fund card fill.
  yellowPale: '#FFFBEA',
  // Website cleaner guidelines card fill and fact-chip words.
  greenPale: '#F6FBF1',
  greenDeep: '#24521F',
  plum: '#783398',
  plumSoft: '#F7EBFB',

  // Lines and soft fills that go with the accent inks above
  redBorder: '#ED8F97',
  yellowBorder: '#FFE08A',
  green: '#2F6B3A',
  greenBorder: '#B8E198',
  greenSoft: '#ECF6E3',

  // The 3-point drop edge under website cards and buttons
  edge: '#ECE8F8',

  // Severity dots: green for Low, orange for Medium, red for High
  severityLow: '#77B847',
  severityMedium: '#F2A93B',
  severityHigh: '#ED3F48',

  // Report Litter (dragonfly blue) wizard accents
  reportInk: '#234485',
  reportEdge: '#9BBBF3',
  reportSoft: '#E5EFFF',

  // Fund (yellow) and Clean (lilac) action buttons
  fundFill: '#FFDA61',
  fundInk: '#493A10',
  // Website card reward: "Pays $6" in gold beside the bee.
  gold: '#8A5A00',
  fundEdge: '#D9AC19',
  cleanFill: '#F2E5FA',
  cleanInk: '#60237E',
  cleanEdge: '#CFA2E5',

  // Street sweeps: their own family, the centipede and mint (fills, edges, dark teal text and lines).
  sweepFill: '#B9E9DD',
  sweepSoft: '#ECF9F5',
  sweepEdge: '#8ED7C5',
  sweepInk: '#174A3D',
  sweepText: '#1F7A63',
  sweepLine: '#23866D',
  sweepDeep: '#17604E',
});

// Nunito Black for headings, as on the website. Body text stays on the
// system font. Loaded in App.js with expo-font.
export const fonts = Object.freeze({
  heading: 'Nunito-Black',
});
