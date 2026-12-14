import {Code, LezerHighlighter} from '@motion-canvas/2d';
import {parser as cppParser} from '@lezer/cpp';

export const BG = '#0f1117';
export const PANEL = '#171a23';
export const FG = '#e6e8ee';
export const MUTED = '#8b93a7';
// Menlo: no programming ligatures, so `!=`, `->`, `>=` render as the characters in the source.
export const FONT_CODE = 'Menlo, monospace';
export const FONT_UI = 'Inter, Helvetica Neue, Helvetica, sans-serif';

/** One colour per module, used consistently across every episode. */
export const MODULE_COLORS = {
  build: '#9aa5b1',
  status: '#f2c94c',
  request: '#56ccf2',
  response: '#6fcf97',
  static: '#eb5757',
  router: '#bb6bd9',
  server: '#f2994a',
  main: '#5b8def',
} as const;
export type Module = keyof typeof MODULE_COLORS;

// C is close enough to C++ for highlighting purposes.
Code.defaultHighlighter = new LezerHighlighter(cppParser);
