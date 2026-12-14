import {Code, Line, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, useThread, waitFor, type Reference, type ThreadGenerator} from '@motion-canvas/core';
import status from '../../../src/http_status.h?raw';
import request from '../../../src/http_request.c?raw';
import response from '../../../src/http_response.c?raw';
import router from '../../../src/router.c?raw';
import server from '../../../src/server.c?raw';
import statics from '../../../src/static_files.c?raw';
import narration from '../../narration/ep02.txt?raw';
import T from '../timings/ep02.json';
import {Arrow, Box, CodePanel, Heading, Terminal, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED} from '../lib/theme';

// ------------------------------------------------------------ helpers
// Narration text per segment, to place highlights where their words are spoken.
const parts = narration.split(/^\[(\w+)\]\n/m);
const SEG: Record<string, string> = {};
for (let i = 1; i < parts.length; i += 2) SEG[parts[i]] = parts[i + 1].trim().replace(/\n/g, ' ');

/** Wait until `phrase` is (approximately) spoken in segment `id`. Absolute, so it can follow a morph. */
function* until(id: keyof typeof T, phrase: string): ThreadGenerator {
  const text = SEG[id];
  const i = text?.indexOf(phrase) ?? -1;
  if (i < 0) throw new Error(`until: "${phrase}" not in narration segment ${id}`);
  const target = T[id].start + (i / text.length) * T[id].duration;
  yield* waitFor(Math.max(0, target - useThread().time()));
}

/** snippet() plus `extra` lines after the end anchor. */
function cut(src: string, start: string, end: string, extra = 0): string {
  const s = snippet(src, start, end);
  const rest = src.slice(src.indexOf(s) + s.length).split('\n');
  return [s, ...rest.slice(1, 1 + extra)].join('\n');
}

/** Dim every line of a panel. */
const dim = (r: Reference<Code>) => r().selection([], 0.5);

// The nine statuses, read from the header itself: [constant, code, reason phrase].
const PHRASES = Object.fromEntries([...status.matchAll(/case (HTTP_\w+):\s*return "([^"]+)";/g)].map(m => [m[1], m[2]]));
const CODES = [...status.matchAll(/(HTTP_\w+) = (\d+),/g)].map(m => [m[1], m[2], PHRASES[m[1]]] as const);

// [class, RFC 9110 name, used by tinyhttp]
const CLASSES: [string, string, boolean][] = [
  ['1xx', 'Informational', false],
  ['2xx', 'Successful', true],
  ['3xx', 'Redirection', false],
  ['4xx', 'Client Error', true],
  ['5xx', 'Server Error', true],
];
const CLASS_NOTE: Record<string, string> = {
  '1xx': 'never sent',
  '2xx': 'the request was handled',
  '3xx': 'never sent · "/dir" without a slash → 404, not 301',
  '4xx': 'the server attributes the failure to the request',
  '5xx': 'the request may be valid · the server failed',
};
const SPOKEN: Record<string, string> = {'2xx': 'Two x x', '4xx': 'Four x x', '5xx': 'Five x x'};
const classColor = (code: string) => (code[0] === '2' ? C.response : code[0] === '4' ? C.status : C.static);

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={2} title="Status codes" color={C.status} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // -------------------------------------------------------------- classes
  const sClass = createRef<Node>();
  const line = createRef<Code>();
  const rows = createRefArray<Rect>();
  const notes = createRefArray<Txt>();
  view.add(
    <Node ref={sClass} opacity={0}>
      <Heading text="The status line, and five status classes" color={C.status} />
      <CodePanel file="first line of every response" code={'HTTP/1.1 404 Not Found\\r\\n'} color={C.status} codeRef={line} fontSize={44} plain y={-250} />
      <Rect layout direction="column" gap={26} offset={[-1, 0]} x={-640} y={150}>
        {CLASSES.map(([cls, name]) => (
          <Rect ref={rows} layout gap={36} alignItems="center">
            <Txt text={cls} fill={FG} fontFamily={FONT_CODE} fontSize={44} fontWeight={700} width={110} />
            <Txt text={name} fill={FG} fontFamily={FONT_UI} fontSize={38} width={260} />
            <Txt ref={notes} text="" fill={MUTED} fontFamily={FONT_UI} fontSize={30} />
          </Rect>
        ))}
      </Rect>
    </Node>,
  );
  yield* say(T, 'classes',
    chain(title().opacity(0, 0.5), sClass().opacity(1, 0.5)),
    chain(until('classes', 'three digit'), select(line, '404'), until('classes', 'a reason phrase'), select(line, 'Not Found'),
      until('classes', 'The first digit'), select(line, /4(?=04)/g)),
  );
  const used = CLASSES.map(c => c[2]);
  yield* say(T, 'classes_used', ...CLASSES.map(([cls, , u], i) => all(
    rows[i].opacity(u ? 1 : 0.35, 0.5),
    chain(until('classes_used', u ? SPOKEN[cls] : 'This server'), notes[i].text(u ? CLASS_NOTE[cls] : '', 0.4)),
  )));
  yield* say(T, 'classes_unused', ...CLASSES.map(([cls], i) => used[i] ? waitFor(0) : all(rows[i].opacity(0.75, 0.4), notes[i].text(CLASS_NOTE[cls], 0.4))));

  // ---------------------------------------------------------- nine codes
  const sCodes = createRef<Node>();
  view.add(
    <Node ref={sCodes} opacity={0}>
      <Heading text="Every status tinyhttp sends" color={C.status} />
      <Rect layout direction="column" gap={14} offset={[-1, 0]} x={-640} y={40}>
        {CODES.map(([name, code, phrase]) => (
          <Rect layout gap={40} alignItems="center">
            <Txt text={code} fill={classColor(code)} fontFamily={FONT_CODE} fontSize={42} fontWeight={700} width={110} />
            <Txt text={phrase} fill={FG} fontFamily={FONT_UI} fontSize={38} width={620} />
            <Txt text={name} fill={MUTED} fontFamily={FONT_CODE} fontSize={28} />
          </Rect>
        ))}
      </Rect>
    </Node>,
  );
  yield* say(T, 'codes', chain(sClass().opacity(0, 0.5), sCodes().opacity(1, 0.5)));

  // ------------------------------------------------------------ the header
  const sHdr = createRef<Node>();
  const enumC = createRef<Code>();
  const fnC = createRef<Code>();
  const note = createRef<Txt>();
  const term = createRef<Rect>();
  view.add(
    <Node ref={sHdr} opacity={0}>
      <Heading text="src/http_status.h: the whole module" color={C.status} />
      <Rect layout gap={40} alignItems="start" y={50}>
        <Rect layout direction="column" gap={30} width={760}>
          <CodePanel file="src/http_status.h  (lines 1–15)" code={snippet(status, '#ifndef TINYHTTP_HTTP_STATUS_H', '} HttpStatus;')} color={C.status} codeRef={enumC} fontSize={22} />
          <Txt ref={note} text="" fill={C.status} fontFamily={FONT_UI} fontSize={28} textWrap width={760} />
          <Terminal ref={term} opacity={0}>
            <Txt text="warning: enumeration value" fill={FG} fontFamily={FONT_CODE} fontSize={22} />
            <Txt text="  'HTTP_TOO_MANY_REQUESTS' not handled" fill={FG} fontFamily={FONT_CODE} fontSize={22} />
            <Txt text="  in switch [-Wswitch]" fill={FG} fontFamily={FONT_CODE} fontSize={22} />
          </Terminal>
        </Rect>
        <CodePanel file="src/http_status.h  (lines 17–43)" code={snippet(status, 'static inline const char', '#endif')} color={C.status} codeRef={fnC} fontSize={22} />
      </Rect>
    </Node>,
  );
  yield* say(T, 'header', chain(sCodes().opacity(0, 0.5), sHdr().opacity(1, 0.5)));
  yield* say(T, 'guard',
    select(enumC, /^#(ifndef|define) .*$/gm),
    select(fnC, /^#endif .*$/gm),
    note().text('include guard: the second inclusion expands to nothing', 0.4),
  );
  yield* say(T, 'enum_values',
    dim(fnC),
    select(enumC, /HTTP_\w+ = \d+/g),
    note().text('value = wire code  ⇒  (int)status prints the code', 0.4),
    chain(until('enum_values', 'H T T P OK'), select(enumC, /HTTP_OK = 200|HTTP_NOT_FOUND = 404/g)),
  );
  yield* say(T, 'enum_alt',
    select(enumC, /= \d+/g),
    note().text('rejected: a dense 0–8 enum indexing a table of codes · two lists that must stay in the same order', 0.4),
  );
  yield* say(T, 'typedef',
    select(enumC, /typedef enum \{|\} HttpStatus;/g),
    note().text('typedef of an untagged enum: the type is spelled HttpStatus', 0.4),
    chain(until('typedef', 'The trailing comma'), all(select(enumC, /HTTP_VERSION_NOT_SUPPORTED = 505,/g), note().text('trailing comma after the last enumerator: legal since C99', 0.4))),
  );
  yield* say(T, 'reason',
    dim(enumC),
    select(fnC, /http_status_reason|return "[^"]+";/g),
    note().text('RFC 9112: a client SHOULD ignore the reason phrase', 0.4),
  );
  yield* say(T, 'static',
    select(fnC, /^static\b/gm),
    note().text('static → internal linkage: a private copy per translation unit, no multiple-definition link error', 0.4),
  );
  yield* say(T, 'inline',
    select(fnC, /\binline\b/g),
    note().text('inline: only a hint · no -Wunused-function where it is included but not called', 0.4),
  );
  yield* say(T, 'switch',
    select(fnC, /switch \(status\) \{[\s\S]*?\n {4}\}/g),
    note().text('no default: label · -Wall enables -Wswitch', 0.4),
    chain(until('switch', 'Add four twenty nine'), all(
      note().text('hypothetical: 429 added to the enum, no case added →', 0.4),
      term().opacity(1, 0.4),
    )),
  );
  yield* say(T, 'switch_default', note().text('a default: label would silence -Wswitch', 0.4));
  yield* say(T, 'unknown',
    term().opacity(0, 0.4),
    select(fnC, 'return "Unknown";'),
    note().text('an enum object can hold any value of its underlying integer type: 418 cast to HttpStatus compiles, matches no case → "Unknown"', 0.4),
  );

  // ----------------------------------------------------------------- flow
  const sFlow = createRef<Node>();
  const PRODUCERS: [string, string, string][] = [
    ['http_request_parse', '400 · 414 · 505', C.request],
    ['handle_client', '431', C.server],
    ['router_dispatch', '405 · 200', C.router],
    ['static_files', '403 · 404 · 414 · 500 · 200', C.static],
  ];
  const CONSUMERS: [string, string, string][] = [
    ['http_send_head', 'the status line', C.response],
    ['http_send_error', 'the error body', C.response],
    ['handle_client', 'the access log', C.server],
  ];
  const prod = createRefArray<Rect>();
  const cons = createRefArray<Rect>();
  const hub = createRef<Rect>();
  const inArrows = createRefArray<Line>();
  const outArrows = createRefArray<Line>();
  view.add(
    <Node ref={sFlow} opacity={0}>
      <Heading text="How a status flows through the server" color={C.status} />
      <Box ref={hub} label="HttpStatus" color={C.status} fontSize={34} y={40} opacity={0} />
      {PRODUCERS.map(([name, sub, color], i) => <Box ref={prod} label={name} sub={sub} color={color} fontSize={32} x={-560} y={-260 + i * 200} opacity={0} />)}
      {CONSUMERS.map(([name, sub, color], i) => <Box ref={cons} label={name} sub={sub} color={color} fontSize={32} x={560} y={-180 + i * 220} opacity={0} />)}
    </Node>,
  );
  prod.forEach(p => sFlow().add(<Arrow ref={inArrows} from={() => p.position().addX(p.width() / 2 + 8)} to={() => hub().position().addX(-hub().width() / 2 - 8)} end={0} lineWidth={4} arrowSize={12} />));
  cons.forEach(c => sFlow().add(<Arrow ref={outArrows} from={() => hub().position().addX(hub().width() / 2 + 8)} to={() => c.position().addX(-c.width() / 2 - 8)} end={0} lineWidth={4} arrowSize={12} />));
  yield* say(T, 'flow',
    chain(sHdr().opacity(0, 0.5), sFlow().opacity(1, 0.5), hub().opacity(1, 0.4)),
    chain(until('flow', 'four modules'), all(...prod.map(p => p.opacity(1, 0.4)), ...inArrows.map(a => a.end(1, 0.6)))),
    chain(until('flow', 'only the response module'), all(...cons.map(c => c.opacity(1, 0.4)), ...outArrows.map(a => a.end(1, 0.6)))),
  );

  // ------------------------------------------------------ where each is sent
  const sWhere = createRef<Node>();
  const code = createRef<Code>();
  const file = createRef<Txt>();
  view.add(
    <Node ref={sWhere} opacity={0}>
      <Heading text="Where each status is produced" color={C.status} />
      <CodePanel file="src/http_request.c · http_request_parse()" code={cut(request, 'const char *line_end = find_crlf', 'if (!is_valid_method', 2)} color={C.status} codeRef={code} fileRef={file} fontSize={22} y={45} />
    </Node>,
  );
  /** Relabel, resize and morph the panel, then run the highlights in order. */
  const show = (label: string, text: string, size: number, ...then: ThreadGenerator[]) =>
    all(file().text(label, 0.3), code().fontSize(size, 0.6), chain(morph(code, text), waitFor(0.4), ...then));

  yield* say(T, 'code_400',
    chain(sFlow().opacity(0, 0.5), sWhere().opacity(1, 0.5)),
    chain(until('code_400', 'no C R L F'), select(code, /if \(line_end == NULL\) \{\n.*/g),
      until('code_400', 'a missing space'), select(code, /if \(sp[12] == NULL\) \{\n.*/g),
      until('code_400', 'a method that'), select(code, /if \(!is_valid_method.*\n.*/g)),
  );
  yield* say(T, 'code_414',
    show('src/http_request.c · http_request_parse()', cut(request, 'if (target_len > HTTP_PATH_MAX)', '        return status;', 1), 26,
      select(code, /if \(target_len > HTTP_PATH_MAX\) \{\n.*/g),
      until('code_414', 'A version that'), select(code, /if \(version_len != .*\n.*/g),
      until('code_414', 'but any other eight'), select(code, /if \(strncmp\(version, "HTTP\/1\.0"[\s\S]*?HTTP_VERSION_NOT_SUPPORTED;/g),
      until('code_414', 'Decode path'), select(code, /HttpStatus status = decode_path.*|return status;/g)),
  );
  yield* say(T, 'code_431',
    show('src/server.c · handle_client()', snippet(server, 'ReadResult read_result = read_request_head(', 'printf("%s %s -> %d'), 24,
      select(code, /if \(read_result == READ_TOO_LARGE\) \{[\s\S]*?return;/g)),
  );
  yield* say(T, 'code_cast',
    chain(until('code_cast', 'passes it bare'), select(code, 'printf("- - -> %d\\n", HTTP_HEADERS_TOO_LARGE);'),
      until('code_cast', 'An object of'), select(code, /\(int\)status/g)),
  );
  yield* say(T, 'code_405',
    show('src/router.c · handle_health(), router_dispatch()', cut(router, 'static HttpStatus handle_health', 'return HTTP_METHOD_NOT_ALLOWED;', 1), 26,
      select(code, /if \(!is_get && !is_head\) \{[\s\S]*?return HTTP_METHOD_NOT_ALLOWED;/g),
      until('code_405', 'The health route'), select(code, /http_send_text\(client_fd, HTTP_OK.*|return HTTP_OK;/g)),
  );
  yield* say(T, 'code_errno',
    show('src/static_files.c · status_from_errno()', snippet(statics, 'static HttpStatus status_from_errno'), 28,
      select(code, /case ENOENT:\n.*case ENOTDIR:\n.*HTTP_NOT_FOUND;/g),
      until('code_errno', 'E ACCES'), select(code, /case EACCES:\n.*HTTP_FORBIDDEN;/g),
      until('code_errno', 'E NAME TOO LONG'), select(code, /case ENAMETOOLONG:\n.*HTTP_URI_TOO_LONG;/g),
      until('code_errno', 'Anything else'), select(code, /default:\n.*HTTP_INTERNAL_ERROR;/g),
      until('code_errno', 'This switch has'), select(code, /switch \(err\)|default:/g)),
  );
  yield* say(T, 'code_403',
    show('src/static_files.c · open_regular_file()', snippet(statics, 'static HttpStatus open_regular_file', 'int fd = open('), 22,
      select(code, /if \(!static_files_is_safe_path[\s\S]*?HTTP_FORBIDDEN;|if \(!is_within_root[\s\S]*?HTTP_FORBIDDEN;/g),
      until('code_403', 'four fourteen'), select(code, /int n = snprintf\(full_path[\s\S]*?HTTP_URI_TOO_LONG;/g)),
  );
  yield* say(T, 'code_500',
    show('src/static_files.c · open_regular_file()', cut(statics, 'struct stat st;', 'return S_ISDIR', 1), 28,
      select(code, /if \(fstat[\s\S]*?HTTP_INTERNAL_ERROR;/g),
      until('code_500', 'A directory'), select(code, /if \(!S_ISREG[\s\S]*?HTTP_FORBIDDEN;/g)),
  );
  yield* say(T, 'code_200',
    show('src/static_files.c · static_files_serve()', snippet(statics, 'HttpStatus static_files_serve'), 26,
      select(code, /if \(status != HTTP_OK\) \{[\s\S]*?return status;/g),
      until('code_200', 'otherwise two hundred'), select(code, /if \(http_send_head\(client_fd, HTTP_OK[\s\S]*?copy_fd.*/g),
      until('code_200', 'and returns the status'), select(code, /return (status|HTTP_OK);/g),
      until('code_200', 'Known limit'), select(code, /\(void\)copy_fd.*|return HTTP_OK;/g)),
  );
  yield* say(T, 'code_send',
    show('src/http_response.c · http_send_head()', snippet(response, 'int http_send_head'), 24,
      select(code, /HTTP\/1\.1 %d %s\\r\\n|\(int\)status, http_status_reason\(status\)/g),
      until('code_send', 'and adds the Allow'), select(code, /const char \*allow = .*|"%s"/g)),
  );
  yield* say(T, 'code_error',
    show('src/http_response.c · http_send_error()', snippet(response, 'int http_send_error'), 28,
      select(code, /int n = snprintf\(body.*|return http_send_text.*/g)),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={3} title="Next: finding the request" color={C.request} opacity={0} />);
  yield* say(T, 'outro', all(sWhere().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
