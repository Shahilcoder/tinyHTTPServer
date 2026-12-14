import {all, useThread, waitFor, type ThreadGenerator} from '@motion-canvas/core';
import {remaining, segment, waitsFor, type Timings} from './sync';

export type {Timings};

/**
 * Plays `anims` in sync with narration segment `id`: waits for the segment's
 * audio to start, runs the animations, then holds until its audio ends.
 * Times are absolute (one scene per episode), so a late animation catches up
 * at the next segment instead of drifting.
 */
export function* say(timings: Timings, id: string, ...anims: ThreadGenerator[]): ThreadGenerator {
  const seg = segment(timings, id);
  const thread = useThread();
  yield* waitFor(waitsFor(thread.time(), seg).before);
  yield* all(...anims);
  yield* waitFor(remaining(thread.time(), seg));
}
