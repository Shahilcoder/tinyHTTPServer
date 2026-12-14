import {Code, Line, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, sequence, waitFor} from '@motion-canvas/core';
import reqH from '../../../src/http_request.h?raw';
import reqC from '../../../src/http_request.c?raw';
import T from '../timings/ep03.json';
import {Box, CodePanel, Heading, Label, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED, PANEL} from '../lib/theme';

const COL = C.request;
const RED = C.static;

// The receive buffer as bytes (illustration, not repo code). 'SP' is a space byte, '…' stands for the header fields.
const BUF = ['G', 'E', 'T', 'SP', '/', 'SP', 'H', 'T', 'T', 'P', '/', '1', '.', '1', '\\r', '\\n', '…', '\\r', '\\n', '\\r', '\\n', '?', '?', '?'];
const HEAD_END = 20; // index of the last byte of CR LF CR LF
const CELL = 64;
const cellX = (i: number, n: number, w = CELL) => (i - (n - 1) / 2) * w;

// The request line alone, with the pointers http_request_parse computes.
const LINE = ['G', 'E', 'T', 'SP', '/', 'SP', 'H', 'T', 'T', 'P', '/', '1', '.', '1', '\\r', '\\n'];
const PTRS: [string, number, boolean][] = [
  ['method', 0, true], ['sp1', 3, false], ['target', 4, true], ['sp2', 5, false], ['version', 6, true], ['line_end', 14, false],
];

// A request as it appears on the wire (same example as episode 1).
const REQUEST = `GET /docs/a%20b.html?x=1 HTTP/1.1\\r\\n
Host: 127.0.0.1:8080\\r\\n
User-Agent: curl/8.7.1\\r\\n
Accept: */*\\r\\n
\\r\\n`;

/** A strip of byte cells; returns the cell refs. */
function Bytes({bytes, refs, y, w = CELL, fontSize = 30, cellOpacity = 1}: {bytes: string[]; refs: ReturnType<typeof createRefArray<Rect>>; y: number; w?: number; fontSize?: number; cellOpacity?: number}) {
  return (
    <Node y={y}>
      {bytes.map((b, i) => (
        <Rect ref={refs} x={cellX(i, bytes.length, w)} width={w - 6} height={w + 4} radius={8} fill={PANEL} stroke={MUTED} lineWidth={2} opacity={cellOpacity}>
          <Txt text={b} fill={b === 'SP' ? MUTED : FG} fontFamily={FONT_CODE} fontSize={b === 'SP' ? fontSize * 0.6 : fontSize} />
        </Rect>
      ))}
    </Node>
  );
}

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={3} title="Finding the request" color={COL} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ----------------------------------------------------- the input buffer
  const sBuf = createRef<Node>();
  const cells = createRefArray<Rect>();
  const bufTop = createRef<Txt>();
  const bufCap = createRef<Txt>();
  const strlenBar = createRef<Line>();
  const strlenTxt = createRef<Txt>();
  const headBar = createRef<Line>();
  const headTxt = createRef<Txt>();
  const protos = createRef<Code>();
  const protoPanel = createRef<Rect>();
  const BUF_Y = -230;
  const left = (i: number) => cellX(i, BUF.length) - CELL / 2 + 3;
  const right = (i: number) => cellX(i, BUF.length) + CELL / 2 - 3;
  view.add(
    <Node ref={sBuf} opacity={0}>
      <Heading text="The input: bytes, not a string" color={COL} />
      <Txt ref={bufTop} text="char buf[8192] on the stack · filled by recv() · no '\0' written after the data" fill={MUTED} fontFamily={FONT_UI} fontSize={30} y={BUF_Y - 80} />
      <Bytes bytes={BUF} refs={cells} y={BUF_Y} cellOpacity={0} />
      <Line ref={strlenBar} points={[[left(0), BUF_Y + 52], [right(6), BUF_Y + 52]]} stroke={RED} lineWidth={5} end={0} />
      <Txt ref={strlenTxt} text="" fill={RED} fontFamily={FONT_CODE} fontSize={28} x={(left(0) + right(6)) / 2} y={BUF_Y + 88} />
      <Line ref={headBar} points={[[left(0), BUF_Y + 52], [right(HEAD_END), BUF_Y + 52]]} stroke={COL} lineWidth={5} end={0} />
      <Txt ref={headTxt} text="(buf, head_len)" fill={COL} fontFamily={FONT_CODE} fontSize={28} x={(left(0) + right(HEAD_END)) / 2} y={BUF_Y + 88} opacity={0} />
      <Txt ref={bufCap} text="" fill={COL} fontFamily={FONT_UI} fontSize={34} y={-30} />
      <CodePanel ref={protoPanel} file="src/http_request.h" code={[snippet(reqH, 'size_t http_request_head_length(', 'size_t http_request_head_length('), snippet(reqH, 'HttpStatus http_request_parse(', 'HttpStatus http_request_parse(')].join('\n')} color={COL} codeRef={protos} fontSize={28} y={230} opacity={0} />
    </Node>,
  );
  yield* say(T, 'buf',
    chain(title().opacity(0, 0.5), sBuf().opacity(1, 0.5)),
    chain(waitFor(0.6), sequence(0.05, ...cells.map(c => c.opacity(1, 0.2)))),
  );
  // A client-sent NUL inside the request line: strlen() stops there.
  yield* say(T, 'buf_nul',
    chain(waitFor(3.2), all(cells[7].stroke(RED, 0.3), (cells[7].children()[0] as Txt).text('\\0', 0.3), (cells[7].children()[0] as Txt).fill(RED, 0.3)),
      all(strlenBar().end(1, 0.4), strlenTxt().text('strlen(buf) == 7', 0.3))),
    chain(waitFor(9.8), bufCap().text('no NUL at all: strlen() and strstr() read past the end of buf', 0.4)),
  );
  yield* say(T, 'buf_pairs',
    all(cells[7].stroke(MUTED, 0.3), (cells[7].children()[0] as Txt).text('T', 0.3), (cells[7].children()[0] as Txt).fill(FG, 0.3), strlenBar().opacity(0, 0.3), strlenTxt().opacity(0, 0.3)),
    bufCap().text('every function takes (const char *, size_t) and reads only below len', 0.4),
    protoPanel().opacity(1, 0.5),
    chain(waitFor(1), select(protos, /const char \*\w+, size_t len/g)),
    chain(waitFor(5.5), all(headBar().end(1, 0.5), headTxt().opacity(1, 0.4), ...cells.slice(HEAD_END + 1).map(c => c.opacity(0.35, 0.4)))),
  );

  // ------------------------------------------------------------ the struct
  const sStruct = createRef<Node>();
  const st = createRef<Code>();
  const stCap = createRef<Txt>();
  view.add(
    <Node ref={sStruct} opacity={0}>
      <Heading text="The output: HttpRequest" color={COL} />
      <CodePanel file="src/http_request.h" code={snippet(reqH, 'enum {', '} HttpRequest;')} color={COL} codeRef={st} fontSize={32} y={-20} />
      <Label ref={stCap} text="" color={COL} fontSize={32} y={400} />
    </Node>,
  );
  yield* say(T, 'struct',
    chain(sBuf().opacity(0, 0.5), sStruct().opacity(1, 0.5)),
    chain(waitFor(2.2), select(st, /typedef struct \{[\s\S]*?\} HttpRequest;/g)),
  );
  yield* say(T, 'struct_enum',
    select(st, 'enum {'),
    chain(waitFor(2.0), select(st, /HTTP_METHOD_MAX = 7,.*/g), waitFor(4.9), select(st, /HTTP_PATH_MAX = 1024,.*/g), waitFor(4.4), select(st, /HTTP_VERSION_LENGTH = 8,.*/g)),
  );
  yield* say(T, 'struct_why_enum',
    select(st, /enum \{[\s\S]*?\};/g),
    stCap().text('enumeration constant = integer constant expression · a const variable is not one in C', 0.4),
  );
  yield* say(T, 'struct_plus1',
    select(st, /_(MAX|LENGTH) \+ 1\]/g),
    stCap().text('+ 1 for the terminating \'\\0\': the struct holds C strings, filled after validation', 0.4),
  );

  // ---------------------------------------------- http_request_head_length
  const sHead = createRef<Node>();
  const hd = createRef<Code>();
  const hdCap = createRef<Txt>();
  view.add(
    <Node ref={sHead} opacity={0}>
      <Heading text="Is the head complete?" color={COL} />
      <CodePanel file="src/http_request.c · http_request_head_length()" code={snippet(reqC, 'size_t http_request_head_length(')} color={COL} codeRef={hd} fontSize={30} y={-60} />
      <Label ref={hdCap} text="" color={COL} fontSize={32} y={330} />
    </Node>,
  );
  yield* say(T, 'head',
    chain(sStruct().opacity(0, 0.5), sHead().opacity(1, 0.5)),
    chain(waitFor(5.2), select(hd, /if \(buf\[i\].*/g), waitFor(1.5), select(hd, 'return i+4;'), waitFor(2.4), select(hd, 'return 0;')),
  );
  yield* say(T, 'head_cond',
    select(hd, 'i+3 < len'),
    chain(waitFor(4.6), hdCap().text('len is a size_t: len - 3 wraps to a huge value when len < 3', 0.4)),
  );
  yield* say(T, 'head_zero', select(hd, 'return 0;'), hdCap().text('a complete head is ≥ 4 bytes, so 0 can only mean "not yet"', 0.4));
  yield* say(T, 'head_rescan',
    select(hd, 'size_t i=0'),
    hdCap().text('called after every recv() · rescans from byte 0 · O(n²) worst case, n ≤ 8192', 0.4),
  );
  yield* say(T, 'head_lf',
    select(hd, /buf\[i(\+\d)?\] == '\\r'/g),
    chain(waitFor(6.5), hdCap().text('bare LF line endings never match → timeout and close, or HTTP 431 Request Header Fields Too Large', 0.4)),
  );

  // ------------------------------------------------------------ find_crlf
  const sCrlf = createRef<Node>();
  const cr = createRef<Code>();
  const crCap = createRef<Txt>();
  view.add(
    <Node ref={sCrlf} opacity={0}>
      <Heading text="Where the request line ends" color={COL} />
      <CodePanel file="src/http_request.c · find_crlf()" code={snippet(reqC, 'static const char *find_crlf(')} color={COL} codeRef={cr} fontSize={30} y={-60} />
      <Label ref={crCap} text="" color={COL} fontSize={32} y={330} />
    </Node>,
  );
  yield* say(T, 'crlf',
    chain(sHead().opacity(0, 0.5), sCrlf().opacity(1, 0.5)),
    chain(waitFor(3.0), select(cr, /if \(buf\[i\].*/g), waitFor(1.1), select(cr, /return buf \+ i;|return NULL;/g)),
  );
  yield* say(T, 'crlf_loop',
    crCap().text('memchr(): one byte · memmem(): not in ISO C or POSIX 2008', 0.4),
    chain(waitFor(10), select(cr, 'i+1 < len')),
  );

  // --------------------------------------------- http_request_parse, part 1
  const sParse = createRef<Node>();
  const ps = createRef<Code>();
  const psPanel = createRef<Rect>();
  const psFile = createRef<Txt>();
  const psCap = createRef<Txt>();
  const lineCells = createRefArray<Rect>();
  const ptrLabels = createRefArray<Txt>();
  const lineStrip = createRef<Node>();
  const LW = 56;
  const LINE_Y = -330;
  view.add(
    <Node ref={sParse} opacity={0}>
      <Heading text="Splitting the request line" color={COL} />
      <CodePanel ref={psPanel} file="src/http_request.c · http_request_parse()" fileRef={psFile} code={snippet(reqC, 'HttpStatus http_request_parse(', 'const char *version = sp2 + 1;')} color={COL} codeRef={ps} fontSize={26} y={20} />
      <Label ref={psCap} text="" color={COL} fontSize={30} y={500} />
      <Node ref={lineStrip} opacity={0}>
        <Bytes bytes={LINE} refs={lineCells} y={LINE_Y} w={LW} fontSize={26} />
        {PTRS.map(([name, i, above]) => (
          <Txt ref={ptrLabels} text={name} fill={COL} fontFamily={FONT_CODE} fontSize={22} x={cellX(i, LINE.length, LW)} y={LINE_Y + (above ? -50 : 50)} />
        ))}
      </Node>
    </Node>,
  );
  yield* say(T, 'parse',
    chain(sCrlf().opacity(0, 0.5), sParse().opacity(1, 0.5)),
    chain(waitFor(1.5), select(ps, /HttpStatus http_request_parse\(.*/g)),
  );
  yield* say(T, 'parse_line',
    select(ps, /const char \*line_end = .*/g),
    chain(waitFor(1.6), select(ps, /if \(line_end == NULL\) \{\n.*/g)),
  );
  yield* say(T, 'parse_rfc',
    select(ps, '/* Request line: METHOD SP TARGET SP VERSION */'),
    psCap().text('RFC 9112: request-line = method SP request-target SP HTTP-version · SP is exactly one 0x20 byte here', 0.4),
  );
  yield* say(T, 'parse_sp1',
    psCap().text('', 0.3),
    select(ps, /const char \*method = head;|const char \*sp1 = .*/g),
    chain(waitFor(1.2), select(ps, '(size_t)(line_end - method)'), waitFor(5.9), select(ps, /if \(sp1 == NULL\) \{\n.*/g)),
  );
  yield* say(T, 'parse_sp2',
    select(ps, /const char \*target = sp1 \+ 1;/g),
    chain(waitFor(2.2), select(ps, /const char \*sp2 = .*/g), waitFor(2.9), select(ps, /if \(sp2 == NULL\) \{\n.*/g)),
  );
  yield* say(T, 'parse_version', select(ps, 'const char *version = sp2 + 1;'));
  yield* say(T, 'parse_ptrdiff',
    psFile().text('src/http_request.c · http_request_parse() (continued)', 0.3),
    all(psPanel().y(150, 0.6), ps().fontSize(24, 0.6)),
    chain(morph(ps, snippet(reqC, '/* Request line', 'size_t version_len')), waitFor(0.4), select(ps, /\(\w+ - \w+\)/g)),
    chain(waitFor(0.8), lineStrip().opacity(1, 0.5)),
  );
  yield* say(T, 'parse_cast', select(ps, /\(size_t\)/g));

  // ------------------------------------------- what is (and isn't) parsed
  const sWire = createRef<Node>();
  const wire = createRef<Code>();
  const wCap = createRef<Txt>();
  const pairs = createRefArray<Rect>();
  view.add(
    <Node ref={sWire} opacity={0}>
      <Heading text="Only the request line is parsed" color={COL} />
      <CodePanel file="bytes received" code={REQUEST} color={COL} codeRef={wire} fontSize={34} plain y={-170} />
      <Label ref={wCap} text="" color={COL} fontSize={32} y={130} />
      <Rect layout gap={40} y={330}>
        <Box ref={pairs} label={'"GET"'} sub="method · len 3" color={COL} fontSize={30} opacity={0} />
        <Box ref={pairs} label={'"/docs/a%20b.html?x=1"'} sub="target · len 20" color={COL} fontSize={30} opacity={0} />
        <Box ref={pairs} label={'"HTTP/1.1"'} sub="version · len 8" color={COL} fontSize={30} opacity={0} />
      </Rect>
    </Node>,
  );
  yield* say(T, 'parse_headers',
    chain(sParse().opacity(0, 0.5), sWire().opacity(1, 0.5)),
    select(wire, /^GET .*$/gm),
    chain(waitFor(2.2), select(wire, /^\w[\w-]*: .*$/gm), wCap().text('header fields: never read, by design', 0.4),
      waitFor(3.2), select(wire, /^Host: .*$/gm), wCap().text('no Host check: RFC 9112 requires 400 Bad Request without one', 0.4)),
  );
  yield* say(T, 'parse_next',
    select(wire, /^GET .*$/gm),
    wCap().text('three (pointer, length) pairs into buf · nothing copied yet', 0.4),
    chain(waitFor(1), sequence(0.4, ...pairs.map(p => p.opacity(1, 0.4)))),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={4} title="Next: validating and decoding" color={COL} opacity={0} />);
  yield* say(T, 'outro', all(sWire().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
