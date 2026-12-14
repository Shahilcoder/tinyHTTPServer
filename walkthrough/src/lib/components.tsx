import {Code, Line, Rect, Txt, type RectProps} from '@motion-canvas/2d';
import {type PossibleVector2, type Reference, type SignalValue} from '@motion-canvas/core';
import {BG, FG, FONT_CODE, FONT_UI, MUTED, PANEL} from './theme';

/** Editor-style panel: a filename tab above highlighted code. */
export function CodePanel({file, code, color, codeRef, fileRef, fontSize = 26, plain = false, ...rest}: RectProps & {
  file: string;
  code: string;
  color: string;
  codeRef: Reference<Code>;
  /** Optional ref to the filename tab, to relabel it when the code changes. */
  fileRef?: Reference<Txt>;
  fontSize?: number;
  /** No syntax colours (for HTTP text, CMake, shell...). */
  plain?: boolean;
}) {
  return (
    <Rect layout direction="column" fill={PANEL} radius={16} padding={32} gap={20} stroke={color} lineWidth={2} {...rest}>
      <Txt ref={fileRef} text={file} fill={color} fontFamily={FONT_CODE} fontSize={22} />
      <Code ref={codeRef} code={code} fontFamily={FONT_CODE} fontSize={fontSize} {...(plain ? {highlighter: null, fill: FG} : {})} />
    </Rect>
  );
}

/** Opening card of an episode. */
export function TitleCard({ep, title, color, ...rest}: RectProps & {ep: number; title: string; color: string}) {
  return (
    <Rect layout direction="column" alignItems="center" gap={28} width={1920} height={1080} justifyContent="center" fill={BG} {...rest}>
      <Txt text={`tinyhttp · episode ${ep}`} fill={MUTED} fontFamily={FONT_UI} fontSize={36} />
      <Txt text={title} fill={FG} fontFamily={FONT_UI} fontSize={92} fontWeight={700} />
      <Rect width={240} height={8} radius={4} fill={color} />
    </Rect>
  );
}

/** Section heading pinned to the top-left. */
export function Heading({text, color, ...rest}: RectProps & {text: string; color: string}) {
  return (
    <Rect layout gap={20} alignItems="center" offset={[-1, 0]} x={-880} y={-460} {...rest}>
      <Rect width={10} height={48} radius={5} fill={color} />
      <Txt text={text} fill={FG} fontFamily={FONT_UI} fontSize={48} fontWeight={600} />
    </Rect>
  );
}

/** Labelled box for diagrams. */
export function Box({label, color, sub, fontSize = 34, ...rest}: RectProps & {
  label: string;
  color: string;
  sub?: string;
  fontSize?: number;
}) {
  return (
    <Rect layout direction="column" alignItems="center" padding={[22, 34]} gap={8} radius={14} fill={PANEL} stroke={color} lineWidth={3} {...rest}>
      <Txt text={label} fill={FG} fontFamily={FONT_CODE} fontSize={fontSize} />
      {sub ? <Txt text={sub} fill={MUTED} fontFamily={FONT_UI} fontSize={fontSize * 0.65} /> : null}
    </Rect>
  );
}

/** Arrow between two points; animate with `ref().end(0)` → `end(1, t)`. */
export function Arrow({from, to, color = MUTED, ...rest}: {from: SignalValue<PossibleVector2>; to: SignalValue<PossibleVector2>; color?: string} & Record<string, unknown>) {
  return <Line points={[from, to]} stroke={color} lineWidth={5} endArrow arrowSize={16} {...rest} />;
}

/** Plain text in the UI font, for bullet points and labels. */
export function Label({text, color = FG, fontSize = 38, ...rest}: {text: string; color?: string; fontSize?: number} & Record<string, unknown>) {
  return <Txt text={text} fill={color} fontFamily={FONT_UI} fontSize={fontSize} {...rest} />;
}

/** A terminal window; put Txt lines inside via `children`. */
export function Terminal({children, ...rest}: RectProps) {
  return (
    <Rect layout direction="column" fill="#05060a" radius={14} padding={36} gap={6} stroke="#2a2f3a" lineWidth={2} {...rest}>
      {children}
    </Rect>
  );
}
