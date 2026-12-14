import {type Code} from '@motion-canvas/2d';
import {all, DEFAULT, type Reference, type ThreadGenerator} from '@motion-canvas/core';

/**
 * Highlight every match of `pattern` (string or /regex/g). The text is searched
 * when this runs, not when it is created, so it works right after `code().code(...)`
 * has morphed the panel to new text.
 */
export function* select(code: Reference<Code>, pattern: string | RegExp, duration = 0.5): ThreadGenerator {
  // Motion Canvas turns strings into regexes, so escape them to match literally.
  const regex = typeof pattern === 'string' ? new RegExp(pattern.replace(/[.*+?^${}()|[\]\\]/g, '\\$&'), 'g') : pattern;
  const ranges = code().findAllRanges(regex);
  if (ranges.length === 0) {
    throw new Error(`select: "${pattern}" not found in the code panel`);
  }
  yield* code().selection(ranges, duration);
}

/**
 * Replace the panel's code (clearing any highlight). Run highlights for the new
 * code AFTER this in the same chain, never in parallel with a delay: a parallel
 * select() can land on the frame the morph finishes and search the old text.
 */
export function* morph(code: Reference<Code>, text: string, duration = 0.8): ThreadGenerator {
  yield* all(code().selection(DEFAULT, 0.3), code().code(text, duration));
}
