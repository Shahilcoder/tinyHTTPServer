import {Code, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, waitFor, type ThreadGenerator} from '@motion-canvas/core';
import request from '../../../src/http_request.c?raw';
import server from '../../../src/server.c?raw';
import narration from '../../narration/ep04.txt?raw';
import T from '../timings/ep04.json';
import {Box, CodePanel, Heading, Label, Terminal, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED, PANEL} from '../lib/theme';

const BAD = '#eb5757';
const OK = '#6fcf97';

// Segment text by id, to place a cue where its words are spoken.
const parts = narration.split(/^\[(\w+)\]$/m);
const TEXT: Record<string, string> = {};
for (let i = 1; i < parts.length; i += 2) TEXT[parts[i]] = parts[i + 1].replace(/\n/g, ' ').trim();
function at(id: string, phrase: string): number {
  const t = TEXT[id];
  const i = t.indexOf(phrase);
  if (i < 0) throw new Error(`cue: "${phrase}" not in segment ${id}`);
  return (i / t.length) * (T as Record<string, {duration: number}>)[id].duration;
}
/** Run `anim` when `phrase` is spoken inside segment `id`. */
const cue = (id: string, phrase: string, anim: ThreadGenerator) => chain(waitFor(at(id, phrase)), anim);

// Drop the last `n` lines of a snippet (to end a cut on a closing brace that has no unique anchor).
const dropLast = (s: string, n: number) => s.split('\n').slice(0, -n).join('\n');

const PARSE = snippet(request, 'size_t method_len', 'return HTTP_OK;');

// [input, outcome, colour]
const METHODS: [string, string, string][] = [
  ['GET · HEAD', 'valid: parsing continues', OK],
  ['get · G3T · (empty) · byte ≥ 0x80', 'parser → HTTP 400 Bad Request', BAD],
  ['PUT · DELETE', 'valid here · router → HTTP 405 Method Not Allowed', C.router],
  ['PROPFIND', '8 bytes > HTTP_METHOD_MAX (7) → HTTP 400 Bad Request', BAD],
];
const VERSIONS: [string, string, string][] = [
  ['HTTP/1.1 · HTTP/1.0', 'valid', OK],
  ['HTTP/1.10 · XTTP/1.1', 'malformed → HTTP 400 Bad Request', BAD],
  ['HTTP/2.0', 'right shape, unsupported (even HTTP/abc) → HTTP 505 HTTP Version Not Supported', C.status],
];

function Row({input, outcome, color, ...rest}: {input: string; outcome: string; color: string} & Record<string, unknown>) {
  return (
    <Rect layout direction="column" gap={6} opacity={0} {...rest}>
      <Txt text={input} fill={FG} fontFamily={FONT_CODE} fontSize={36} />
      <Txt text={outcome} fill={color} fontFamily={FONT_UI} fontSize={28} />
    </Rect>
  );
}

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={4} title="Validating and decoding" color={C.request} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ------------------------------------------------------- trust boundary
  const sParse = createRef<Node>();
  const parse = createRef<Code>();
  view.add(
    <Node ref={sParse} opacity={0}>
      <Heading text="The request line: attacker-controlled bytes" color={C.request} />
      <CodePanel file="src/http_request.c · http_request_parse(), second half" code={PARSE} color={C.request} codeRef={parse} fontSize={22} y={45} />
    </Node>,
  );
  yield* say(T, 'boundary',
    chain(title().opacity(0, 0.5), sParse().opacity(1, 0.5)),
    cue('boundary', 'pointer and length', select(parse, /size_t \w+_len = .*;/g)),
    cue('boundary', 'every length is checked', select(parse, /if \(.*(_len|HTTP_PATH_MAX).*\{/g)),
  );
  yield* say(T, 'order',
    cue('order', 'the method', select(parse, '!is_valid_method(method, method_len)')),
    cue('order', "the target's length", select(parse, 'target_len > HTTP_PATH_MAX')),
    cue('order', 'the version', select(parse, /version_len != HTTP_VERSION_LENGTH.*|strncmp\(version, "HTTP\/1\.[01]".*/g)),
    cue('order', 'then decoding', select(parse, /decode_path\(.*\);/g)),
    cue('order', 'returns its status code', select(parse, /return HTTP_\w+;|return status;/g)),
  );

  // --------------------------------------------------------------- method
  const sMethod = createRef<Node>();
  const meth = createRef<Code>();
  const mRows = createRefArray<Rect>();
  view.add(
    <Node ref={sMethod} opacity={0}>
      <Heading text="Method: malformed vs. not implemented" color={C.request} />
      <CodePanel file="is_valid_method()" code={snippet(request, 'static bool is_valid_method')} color={C.request} codeRef={meth} fontSize={24} offset={[-1, 0]} x={-880} y={40} />
      <Rect layout direction="column" gap={44} offset={[-1, 0]} x={110} y={40}>
        {METHODS.map(([i, o, c]) => <Row ref={mRows} input={i} outcome={o} color={c} />)}
      </Rect>
    </Node>,
  );
  yield* say(T, 'method',
    chain(sParse().opacity(0, 0.5), sMethod().opacity(1, 0.5)),
    cue('method', 'one to seven bytes', select(meth, 'len == 0 || len > HTTP_METHOD_MAX')),
    cue('method', 'upper-case letter', all(select(meth, "method[i] < 'A' || method[i] > 'Z'"), mRows[0].opacity(1, 0.4))),
    cue('method', 'Seven is', select(meth, 'HTTP_METHOD_MAX')),
  );
  yield* say(T, 'method_400', select(meth, 'return false;'), cue('method_400', 'an empty method', mRows[1].opacity(1, 0.4)));
  yield* say(T, 'method_405',
    select(meth, 'return true;'),
    cue('method_405', 'like PUT', mRows[2].opacity(1, 0.4)),
    cue('method_405', 'PROPFIND', all(mRows[3].opacity(1, 0.4), select(meth, 'len > HTTP_METHOD_MAX'))),
  );

  // -------------------------------------------------------------- version
  const sVer = createRef<Node>();
  const ver = createRef<Code>();
  const vRows = createRefArray<Rect>();
  view.add(
    <Node ref={sVer} opacity={0}>
      <Heading text="Version: 400 or 505" color={C.request} />
      <CodePanel file="src/http_request.c · http_request_parse()" code={dropLast(snippet(request, 'if (version_len != HTTP_VERSION_LENGTH', 'HttpStatus status = decode_path'), 2)} color={C.request} codeRef={ver} fontSize={26} y={-210} />
      <Rect layout direction="column" gap={36} offset={[-1, 0]} x={-760} y={200}>
        {VERSIONS.map(([i, o, c]) => <Row ref={vRows} input={i} outcome={o} color={c} />)}
      </Rect>
    </Node>,
  );
  yield* say(T, 'version',
    chain(sMethod().opacity(0, 0.5), sVer().opacity(1, 0.5)),
    cue('version', 'exactly eight bytes', all(select(ver, 'version_len != HTTP_VERSION_LENGTH'), vRows[0].opacity(1, 0.4))),
    cue('version', 'start with', select(ver, 'strncmp(version, "HTTP/", 5) != 0')),
    cue('version', "Anything else", all(select(ver, 'return HTTP_BAD_REQUEST;'), vRows[1].opacity(1, 0.4))),
  );
  yield* say(T, 'version_505',
    select(ver, /strncmp\(version, "HTTP\/1\.[01]", version_len\) != 0/g),
    cue('version_505', 'gets H T T P status code', all(select(ver, 'return HTTP_VERSION_NOT_SUPPORTED;'), vRows[2].opacity(1, 0.4))),
  );

  // ------------------------------------------------------ percent-encoding
  const sPct = createRef<Node>();
  const hex = createRef<Code>();
  const hexPanel = createRef<Rect>();
  const ex = createRefArray<Txt>();
  view.add(
    <Node ref={sPct} opacity={0}>
      <Heading text="Percent-encoding (RFC 3986)" color={C.request} />
      <Rect layout direction="column" gap={40} offset={[-1, 0]} x={-820} y={20}>
        <Txt ref={ex} text="%  hex  hex  →  one byte" fill={FG} fontFamily={FONT_CODE} fontSize={44} opacity={0} />
        <Txt ref={ex} text="%20  →  0x20  ' '" fill={C.request} fontFamily={FONT_CODE} fontSize={44} opacity={0} />
        <Txt ref={ex} text="%2E  →  0x2E  '.'" fill={C.request} fontFamily={FONT_CODE} fontSize={44} opacity={0} />
        <Txt ref={ex} text="%2e  =  %2E" fill={MUTED} fontFamily={FONT_CODE} fontSize={36} opacity={0} />
        <Txt ref={ex} text="%zz  →  -1  →  HTTP 400 Bad Request" fill={BAD} fontFamily={FONT_CODE} fontSize={36} opacity={0} />
      </Rect>
      <CodePanel ref={hexPanel} file="hex_value()" code={snippet(request, 'static int hex_value')} color={C.request} codeRef={hex} fontSize={26} offset={[-1, 0]} x={100} y={40} opacity={0} />
    </Node>,
  );
  yield* say(T, 'pct',
    chain(sVer().opacity(0, 0.5), sPct().opacity(1, 0.5)),
    cue('pct', 'a percent sign', ex[0].opacity(1, 0.4)),
    cue('pct', 'Percent two zero', ex[1].opacity(1, 0.4)),
    cue('pct', 'Percent two E', ex[2].opacity(1, 0.4)),
  );
  yield* say(T, 'hex',
    hexPanel().opacity(1, 0.4),
    cue('hex', 'Digits map', select(hex, /if \(c >= '0'.*\n.*\n/g)),
    cue('hex', 'Lower-case a', all(select(hex, /if \(c >= '[aA]'.*\n.*\n/g), ex[3].opacity(1, 0.4))),
    cue('hex', 'Anything else', all(select(hex, 'return -1;'), ex[4].opacity(1, 0.4))),
  );

  // ----------------------------------------------------- decode_path, part 1
  const sDec = createRef<Node>();
  const dec = createRef<Code>();
  view.add(
    <Node ref={sDec} opacity={0}>
      <Heading text="decode_path(): reading the target" color={C.request} />
      <CodePanel file="src/http_request.c · decode_path()" code={dropLast(snippet(request, 'static HttpStatus decode_path', 'if (is_control(c))'), 2)} color={C.request} codeRef={dec} fontSize={24} y={45} />
    </Node>,
  );
  yield* say(T, 'decode_root',
    chain(sPct().opacity(0, 0.5), sDec().opacity(1, 0.5)),
    cue('decode_root', 'destination buffer', select(dec, 'char *dst, size_t dst_size')),
    cue('decode_root', 'start with a slash', select(dec, "if (len == 0 || target[0] != '/')")),
  );
  yield* say(T, 'decode_query', select(dec, "target[i] != '?'"));
  yield* say(T, 'decode_cast', select(dec, '(unsigned char)target[i]'));
  yield* say(T, 'decode_escape',
    select(dec, "if (c == '%')"),
    cue('decode_escape', 'two more bytes', select(dec, /if \(i\+2 >= len\) \{\n.*return HTTP_BAD_REQUEST;/g)),
  );
  yield* say(T, 'decode_hex',
    select(dec, /int (hi|lo) = hex_value\(.*\);/g),
    cue('decode_hex', 'If either', select(dec, /if \(hi < 0 \|\| lo < 0\) \{\n.*return HTTP_BAD_REQUEST;/g)),
    cue('decode_hex', 'Otherwise', select(dec, /c = \(hi \* 16\) \+ lo;|i \+= 2;/g)),
  );

  // ----------------------------------------------------------- decode demo
  const sDemo = createRef<Node>();
  const inCells = createRefArray<Rect>();
  const inTxt = createRefArray<Txt>();
  const outCells = createRefArray<Rect>();
  const outTxt = createRefArray<Txt>();
  const verdict = createRef<Txt>();
  const IN = ['/', 'a', '%', '2', '0', 'b'];
  const OUT = ['/', 'a', "' '", 'b', '\\0'];
  view.add(
    <Node ref={sDemo} opacity={0}>
      <Heading text="Decoding, byte by byte" color={C.request} />
      <Label text="target" color={MUTED} fontSize={30} x={-640} y={-170} />
      <Rect layout gap={16} y={-170}>
        {IN.map(ch => (
          <Rect ref={inCells} layout width={110} height={120} radius={12} fill={PANEL} stroke={MUTED} lineWidth={3} justifyContent="center" alignItems="center">
            <Txt ref={inTxt} text={ch} fill={FG} fontFamily={FONT_CODE} fontSize={52} />
          </Rect>
        ))}
      </Rect>
      <Label text="dst" color={MUTED} fontSize={30} x={-640} y={110} />
      <Rect layout gap={16} y={110} offset={[-1, 0]} x={-370}>
        {OUT.map(ch => (
          <Rect ref={outCells} layout width={110} height={120} radius={12} fill={PANEL} stroke={C.request} lineWidth={3} justifyContent="center" alignItems="center" opacity={0}>
            <Txt ref={outTxt} text={ch} fill={FG} fontFamily={FONT_CODE} fontSize={ch.length > 1 ? 40 : 52} />
          </Rect>
        ))}
      </Rect>
      <Txt ref={verdict} text="" fill={OK} fontFamily={FONT_UI} fontSize={40} y={330} />
    </Node>,
  );
  const hi = (idx: number[], on: boolean) => all(...idx.map(i => inCells[i].stroke(on ? C.request : MUTED, 0.2)));
  const step = (idx: number[], out: number) => chain(hi(idx, true), outCells[out].opacity(1, 0.3), hi(idx, false));
  yield* say(T, 'demo_ok',
    chain(sDec().opacity(0, 0.5), sDemo().opacity(1, 0.5)),
    cue('demo_ok', 'Slash and a', chain(step([0], 0), step([1], 1))),
    cue('demo_ok', 'Percent two zero becomes', step([2, 3, 4], 2)),
    cue('demo_ok', 'Then b', chain(step([5], 3), outCells[4].opacity(1, 0.3))),
    cue('demo_ok', 'Six bytes in', verdict().text('6 bytes in, 4 out (+ NUL terminator): decoding never lengthens', 0.4)),
  );
  yield* say(T, 'demo_nul',
    chain(
      all(verdict().text('', 0.3), ...outCells.map(c => c.opacity(0, 0.3))),
      all(inTxt[3].text('0', 0.3), outTxt[2].text('0x00', 0)),
      step([0], 0), step([1], 1), hi([2, 3, 4], true),
    ),
    cue('demo_nul', 'produces a zero byte', all(outCells[2].stroke(BAD, 0), outCells[2].opacity(1, 0.3))),
    cue('demo_nul', 'rejects it', all(verdict().fill(BAD, 0), verdict().text('is_control(0x00) → HTTP 400 Bad Request', 0.4))),
  );

  // ------------------------------------------------- control characters
  const sCtl = createRef<Node>();
  const ctl = createRef<Code>();
  const tail = createRef<Code>();
  const tailPanel = createRef<Rect>();
  const nulEx = createRef<Node>();
  const lfEx = createRef<Node>();
  const logLine = createRef<Code>();
  view.add(
    <Node ref={sCtl} opacity={0}>
      <Heading text="After decoding: control characters and length" color={C.request} />
      <CodePanel file="is_control()" code={snippet(request, '/* Control characters')} color={C.request} codeRef={ctl} fontSize={24} y={-250} />
      <CodePanel ref={tailPanel} file="decode_path(), after the escape" code={snippet(request, 'if (is_control(c))')} color={C.request} codeRef={tail} fontSize={24} y={190} />
      <Node ref={nulEx} y={190} opacity={0}>
        <Txt text="/secret.txt%00.html" fill={FG} fontFamily={FONT_CODE} fontSize={48} y={-130} />
        <Rect layout direction="column" gap={30} offset={[-1, 0]} x={-700} y={60}>
          <Rect layout gap={30}><Txt text="every byte:" width={260} fill={MUTED} fontFamily={FONT_UI} fontSize={32} /><Txt text={'/secret.txt\\0.html'} width={420} fill={MUTED} fontFamily={FONT_CODE} fontSize={32} /><Txt text="→ looks like an .html file" fill={MUTED} fontFamily={FONT_UI} fontSize={32} /></Rect>
          <Rect layout gap={30}><Txt text="C string:" width={260} fill={BAD} fontFamily={FONT_UI} fontSize={32} /><Txt text="/secret.txt" width={420} fill={BAD} fontFamily={FONT_CODE} fontSize={32} /><Txt text="→ what open() sees" fill={BAD} fontFamily={FONT_UI} fontSize={32} /></Rect>
        </Rect>
      </Node>
      <Node ref={lfEx} y={190} opacity={0}>
        <CodePanel file="src/server.c · handle_client()" code={snippet(server, '/* Safe to print', 'printf("%s %s -> %d')} color={C.server} codeRef={logLine} fontSize={26} y={-110} />
        <Terminal y={150}>
          <Txt text="# if %0A were allowed: GET /x%0AGET%20/admin%20->%20200 HTTP/1.1" fill={MUTED} fontFamily={FONT_CODE} fontSize={26} />
          <Txt text="GET /x" fill={FG} fontFamily={FONT_CODE} fontSize={30} />
          <Txt text="GET /admin -> 200 …   ← forged line" fill={BAD} fontFamily={FONT_CODE} fontSize={30} />
        </Terminal>
      </Node>
    </Node>,
  );
  yield* say(T, 'control',
    chain(sDemo().opacity(0, 0.5), sCtl().opacity(1, 0.5)),
    cue('control', 'every byte below', select(ctl, 'c < 0x20 || c == 0x7f')),
    cue('control', 'runs on the decoded byte', select(tail, 'if (is_control(c))')),
  );
  yield* say(T, 'nul_why', chain(tailPanel().opacity(0, 0.4), nulEx().opacity(1, 0.4)));
  yield* say(T, 'lf_why',
    chain(nulEx().opacity(0, 0.4), lfEx().opacity(1, 0.4)),
    cue('lf_why', 'the access log prints', select(logLine, /printf\(.*\);/g)),
  );
  yield* say(T, 'length',
    chain(lfEx().opacity(0, 0.4), tailPanel().opacity(1, 0.4)),
    cue('length', 'out plus one', select(tail, 'if (out + 1 >= dst_size)')),
    cue('length', 'Otherwise', select(tail, 'return HTTP_URI_TOO_LONG;')),
    cue('length', 'trusts nothing', select(tail, /out \+ 1 >= dst_size|dst\[out\+\+\] = \(char\)c;|dst\[out\] = '\\0';/g)),
  );

  // ----------------------------------------------- back in the caller
  const sBack = createRef<Node>();
  const back = createRef<Code>();
  view.add(
    <Node ref={sBack} opacity={0}>
      <Heading text="Back in http_request_parse()" color={C.request} />
      <CodePanel file="src/http_request.c · http_request_parse(), second half" code={PARSE} color={C.request} codeRef={back} fontSize={22} y={45} />
    </Node>,
  );
  yield* say(T, 'length_caller',
    chain(sCtl().opacity(0, 0.5), sBack().opacity(1, 0.5)),
    cue('length_caller', 'A target longer', select(back, /if \(target_len > HTTP_PATH_MAX\) \{\n.*return HTTP_URI_TOO_LONG;/g)),
    cue('length_caller', 'the inner check', select(back, 'sizeof out->path')),
    cue('length_caller', 'counts the query string', select(back, 'target_len > HTTP_PATH_MAX')),
  );
  yield* say(T, 'copy',
    select(back, /memcpy\(.*\);\n.*\n.*memcpy\(.*\);\n.*;/g),
    cue('copy', 'safe because of the checks', select(back, /if \(!is_valid_method.*|if \(version_len != HTTP_VERSION_LENGTH.*|memcpy\(.*\);/g)),
  );

  // ----------------------------------------------- decode, then check
  const sWhy = createRef<Node>();
  const good = createRef<Rect>();
  const bad = createRef<Rect>();
  const arrow = (color: string) => <Txt text="→" fill={color} fontFamily={FONT_UI} fontSize={48} />;
  view.add(
    <Node ref={sWhy} opacity={0}>
      <Heading text="Decode first, then check" color={C.request} />
      <Rect ref={good} layout direction="column" gap={20} y={-110} opacity={0} alignItems="center">
        <Label text="this code: check the decoded path" color={OK} fontSize={32} />
        <Rect layout gap={16} alignItems="center">
          <Box label="/%2e%2E/secret" color={MUTED} fontSize={28} />
          {arrow(MUTED)}
          <Box label="decode_path" color={C.request} fontSize={28} />
          {arrow(MUTED)}
          <Box label="/../secret" color={MUTED} fontSize={28} />
          {arrow(MUTED)}
          <Box label="static_files_is_safe_path" sub="episode 6" color={C.static} fontSize={28} />
          {arrow(OK)}
          <Label text="rejected" color={OK} fontSize={34} />
        </Rect>
      </Rect>
      <Rect ref={bad} layout direction="column" gap={20} y={200} opacity={0} alignItems="center">
        <Label text="the other order: check the raw target" color={BAD} fontSize={32} />
        <Rect layout gap={16} alignItems="center">
          <Box label="/%2e%2E/secret" color={MUTED} fontSize={28} />
          {arrow(MUTED)}
          <Box label="safety check" sub="no '/.' in the raw bytes" color={C.static} fontSize={28} />
          {arrow(BAD)}
          <Label text="passes" color={BAD} fontSize={34} />
          {arrow(MUTED)}
          <Box label="decode → /../secret" color={BAD} fontSize={28} />
        </Rect>
      </Rect>
    </Node>,
  );
  yield* say(T, 'order_why',
    chain(sBack().opacity(0, 0.5), sWhy().opacity(1, 0.5)),
    cue('order_why', 'static files is safe path', good().opacity(1, 0.5)),
    cue('order_why', 'Run on the raw target', bad().opacity(1, 0.5)),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={5} title="Next: writing responses" color={C.response} opacity={0} />);
  yield* say(T, 'outro', all(sWhy().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
