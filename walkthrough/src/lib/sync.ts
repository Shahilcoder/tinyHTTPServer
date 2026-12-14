// Pure timing maths for say(), kept free of Motion Canvas imports so Node can test it.
export type Segment = {start: number; duration: number};
export type Timings = Record<string, Segment>;

export function segment(timings: Timings, id: string): Segment {
  const seg = timings[id];
  if (!seg) {
    throw new Error(`say: no narration segment "${id}" in timings (typo, or re-run make audio?)`);
  }
  return seg;
}

export function waitsFor(now: number, seg: Segment): {before: number} {
  return {before: Math.max(0, seg.start - now)};
}

export function remaining(now: number, seg: Segment): number {
  return Math.max(0, seg.start + seg.duration - now);
}
