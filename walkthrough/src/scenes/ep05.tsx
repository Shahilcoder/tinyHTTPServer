import {Code, Line, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, sequence, waitFor} from '@motion-canvas/core';
import header from '../../../src/http_response.h?raw';
import response from '../../../src/http_response.c?raw';
import server from '../../../src/server.c?raw';
import staticFiles from '../../../src/static_files.c?raw';
import T from '../timings/ep05.json';
import {CodePanel, Heading, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED, PANEL} from '../lib/theme';

const COL = C.response;

// Responses as they appear on the wire (not code from the repo).
const GET_HEALTH = `HTTP/1.1 200 OK\\r\\n
Content-Type: text/plain; charset=utf-8\\r\\n
Content-Length: 3\\r\\n
X-Content-Type-Options: nosniff\\r\\n
Connection: close\\r\\n
\\r\\n
ok\\n`;
const HEAD_HEALTH = GET_HEALTH.slice(0, GET_HEALTH.lastIndexOf('\n'));
const ERR_405 = `HTTP/1.1 405 Method Not Allowed\\r\\n
Content-Type: text/plain; charset=utf-8\\r\\n
Content-Length: 23\\r\\n
Allow: GET, HEAD\\r\\n
X-Content-Type-Options: nosniff\\r\\n
Connection: close\\r\\n
\\r\\n
405 Method Not Allowed\\n`;

// Partial-write diagram geometry: 16 byte cells centred at DX.
const N = 16;
const CELL = 44;
const STEP = 48;
const DX = 470;
const cellX = (i: number) => DX - (N * STEP) / 2 + STEP / 2 + i * STEP;

const LIMITS: [string, string][] = [
  ['SO_SNDTIMEO: 5 s per write() call', 'not per response: progress restarts the clock'],
  ['A slow reader keeps every call making progress', 'no error ever fires · the single-threaded server is held indefinitely'],
  ['Fix: an overall deadline in the write_all loop', 'not implemented: a known limit'],
];

// Cue offsets (seconds into a segment) where the narration reaches a phrase; see BRIEF.md.
const CUE = {
  fd_sig: 9.0, partial_call: 3.8, loop_again: 3.5, loop_uchar: 5.9, eintr_retry: 5.4, errors_list: 1.8,
  head_buf: 3.5, head_snp: 5.7, head_wa: 7.3, allow_s: 8.8, close_conn: 2.9, ret_check: 9.0,
  cast_first: 2.0, cast_cmp: 8.4, cast_arg: 12.9, text_len: 3.4, hs_len: 4.3, hs_body: 6.1, hs_fail: 13.2, st_copy: 4.1,
  err_fmt: 1.0, err_buf: 5.9, err_chk: 8.1, err_text: 10.0, ew_allow: 3.9, lim0: 0.9, lim1: 4.4, lim2: 12.3,
};

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={5} title="Writing responses" color={COL} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ------------------------------------------------------------ write_all
  const sWrite = createRef<Node>();
  const wa = createRef<Code>();
  const diag = createRef<Node>();
  const cells = createRefArray<Rect>();
  const ptr = createRef<Node>();
  const call = createRef<Txt>();
  const lenTxt = createRef<Txt>();
  const note = createRef<Txt>();
  view.add(
    <Node ref={sWrite} opacity={0}>
      <Heading text="write_all: a socket is a file descriptor" color={COL} />
      <CodePanel file="src/http_response.c · write_all()" code={snippet(response, 'int write_all(int fd')} color={COL} codeRef={wa} fontSize={30} x={-470} y={40} />
      <Node ref={diag} opacity={0}>
        <Txt text="bytes to send (buf, len = 16)" fill={MUTED} fontFamily={FONT_UI} fontSize={26} x={DX} y={-250} />
        {Array.from({length: N}, (_, i) => (
          <Rect ref={cells} width={CELL} height={CELL * 1.4} radius={6} x={cellX(i)} y={-170} fill={PANEL} stroke={MUTED} lineWidth={2} />
        ))}
        <Node ref={ptr} x={cellX(0)} y={-60}>
          <Line points={[[0, 20], [0, -40]]} stroke={COL} lineWidth={4} endArrow arrowSize={12} />
          <Txt text="p" fill={COL} fontFamily={FONT_CODE} fontSize={32} y={48} />
        </Node>
        <Txt ref={call} text="" fill={FG} fontFamily={FONT_CODE} fontSize={30} x={DX} y={90} />
        <Txt ref={lenTxt} text="len = 16" fill={COL} fontFamily={FONT_CODE} fontSize={30} x={DX} y={150} />
      </Node>
      <Txt ref={note} text="" fill={MUTED} fontFamily={FONT_UI} fontSize={28} x={DX} y={300} textAlign="center" lineHeight={44} />
    </Node>,
  );
  const fill = (from: number, to: number) => sequence(0.05, ...cells.slice(from, to).map(c => all(c.fill(COL, 0.25), c.stroke(COL, 0.25))));
  yield* say(T, 'fd',
    chain(title().opacity(0, 0.5), sWrite().opacity(1, 0.5)),
    chain(waitFor(CUE.fd_sig), select(wa, 'int write_all(int fd, const void *buf, size_t len)')),
  );
  yield* say(T, 'partial',
    select(wa, 'ssize_t n = write(fd, p, len);'),
    diag().opacity(1, 0.5),
    chain(waitFor(CUE.partial_call), call().text('write(fd, p, 16)  →  6', 0.3), fill(0, 6)),
  );
  yield* say(T, 'loop',
    chain(
      select(wa, /p \+= n;|len -= \(size_t\)n;/g),
      all(ptr().x(cellX(6), 0.6), lenTxt().text('len = 10', 0.3)),
      waitFor(CUE.loop_again - 1.1),
      all(select(wa, /while \(len > 0\)|ssize_t n = write\(fd, p, len\);/g), call().text('write(fd, p, 10)  →  10', 0.3), fill(6, N)),
      all(ptr().x(cellX(N - 1) + STEP, 0.6), lenTxt().text('len = 0  →  return 0', 0.3)),
      waitFor(CUE.loop_uchar - CUE.loop_again - 1.4), select(wa, 'const unsigned char *p = buf;'),
    ),
  );
  yield* say(T, 'eintr',
    all(...cells.slice(6).map(c => all(c.fill(PANEL, 0.3), c.stroke(MUTED, 0.3)))),
    ptr().x(cellX(6), 0.5), lenTxt().text('len = 10', 0.3),
    call().text('write(fd, p, 10)  →  -1, errno == EINTR', 0.3),
    select(wa, /if \(errno == EINTR\) \{|continue;/g),
    chain(waitFor(CUE.eintr_retry), note().text('nothing was sent: retry the same call', 0.4)),
  );
  yield* say(T, 'errors',
    select(wa, 'return -1;'),
    call().text('any other errno  →  return -1', 0.3),
    chain(waitFor(CUE.errors_list), note().text('EPIPE, ECONNRESET: the peer closed or reset\nEAGAIN: 5 s SO_SNDTIMEO expired, nothing sent', 0.4)),
  );
  yield* say(T, 'sigpipe',
    note().text('write to a closed peer raises SIGPIPE\ndefault action: terminate the process\nmain sets SIGPIPE to SIG_IGN  →  EPIPE instead\n(set up in episode 10)', 0.4),
  );

  // ---------------------------------------------------------- 0 / -1
  const sConv = createRef<Node>();
  const conv = createRef<Code>();
  const convFile = createRef<Txt>();
  view.add(
    <Node ref={sConv} opacity={0}>
      <Heading text="Return 0 or -1, and (void) at the call site" color={COL} />
      <CodePanel file="src/http_response.h" code={snippet(header, '/* All functions return 0', 'int http_send_error(')} color={COL} codeRef={conv} fileRef={convFile} fontSize={24} y={40} />
    </Node>,
  );
  yield* say(T, 'convention',
    chain(sWrite().opacity(0, 0.5), sConv().opacity(1, 0.5)),
    chain(waitFor(0.6), select(conv, '/* All functions return 0 on success, -1 on write failure (client gone). */')),
  );
  yield* say(T, 'void',
    convFile().text('src/server.c · handle_client()', 0.3),
    chain(morph(conv, snippet(server, 'if (read_result == READ_TOO_LARGE)', 'printf("- - -> %d\\n", (int)status);')), waitFor(0.4), select(conv, /\(void\)http_send_error/g)),
  );

  // ------------------------------------------------------- http_send_head
  const sHead = createRef<Node>();
  const hd = createRef<Code>();
  view.add(
    <Node ref={sHead} opacity={0}>
      <Heading text="http_send_head: one buffer, one snprintf, one write_all" color={COL} />
      <CodePanel file="src/http_response.c · http_send_head()" code={snippet(response, 'int http_send_head(', 'return write_all(fd, head, (size_t)n);')} color={COL} codeRef={hd} fontSize={26} y={50} />
    </Node>,
  );
  yield* say(T, 'head',
    chain(sConv().opacity(0, 0.5), sHead().opacity(1, 0.5)),
    chain(waitFor(CUE.head_buf), select(hd, 'char head[512];'), waitFor(Math.max(0, CUE.head_snp - CUE.head_buf - 0.5)), select(hd, 'int n = snprintf(head, sizeof head,'),
      waitFor(Math.max(0, CUE.head_wa - CUE.head_snp - 0.5)), select(hd, 'return write_all(fd, head, (size_t)n);')),
  );
  yield* say(T, 'allow',
    select(hd, /\/\* RFC 9110.*|const char \*allow = .*/g),
    chain(waitFor(CUE.allow_s), select(hd, /^\s+"%s"$|\ballow\);/gm)),
  );
  yield* say(T, 'lld', select(hd, /"Content-Length: %lld\\r\\n"|long long content_length|content_length,/g));
  yield* say(T, 'close',
    select(hd, '"X-Content-Type-Options: nosniff\\r\\n"'),
    chain(waitFor(CUE.close_conn), select(hd, '"Connection: close\\r\\n"')),
  );
  yield* say(T, 'snprintf_ret', chain(waitFor(CUE.ret_check), select(hd, /if \(n < 0 \|\| \(size_t\)n >= sizeof head\) \{\n\s+return -1;/g)));
  yield* say(T, 'snprintf_cast',
    select(hd, /int n = |sizeof head\)/g),
    chain(waitFor(CUE.cast_first), select(hd, 'n < 0'), waitFor(Math.max(0, CUE.cast_cmp - CUE.cast_first - 0.5)), select(hd, '(size_t)n >= sizeof head'),
      waitFor(Math.max(0, CUE.cast_arg - CUE.cast_cmp - 0.5)), select(hd, 'write_all(fd, head, (size_t)n)')),
  );

  // ----------------------------------------------------- send_text, HEAD
  const sText = createRef<Node>();
  const tx = createRef<Code>();
  const txFile = createRef<Txt>();
  const getW = createRef<Code>();
  const headW = createRef<Code>();
  const wires = createRef<Node>();
  view.add(
    <Node ref={sText} opacity={0}>
      <Heading text="http_send_text, and HEAD: same headers, no body" color={COL} />
      <CodePanel file="src/http_response.c · http_send_text()" code={snippet(response, 'int http_send_text(')} color={COL} codeRef={tx} fileRef={txFile} fontSize={26} y={-150} />
      <Node ref={wires} opacity={0} y={300}>
        <CodePanel file="GET /health  →  bytes sent" code={GET_HEALTH} color={MUTED} codeRef={getW} fontSize={22} plain x={-430} />
        <CodePanel file="HEAD /health  →  bytes sent" code={HEAD_HEALTH} color={MUTED} codeRef={headW} fontSize={22} plain x={430} y={-14} />
      </Node>
    </Node>,
  );
  yield* say(T, 'text',
    chain(sHead().opacity(0, 0.5), sText().opacity(1, 0.5)),
    chain(waitFor(CUE.text_len), select(tx, /size_t len = strlen\(body\);|\(long long\) len/g)),
  );
  yield* say(T, 'head_sem',
    wires().opacity(1, 0.5),
    chain(waitFor(CUE.hs_len), all(select(getW, 'Content-Length: 3'), select(headW, 'Content-Length: 3'))),
    chain(waitFor(CUE.hs_body), all(select(getW, /Content-Length: 3|ok\\n/g), select(tx, 'return send_body ? write_all(fd, body, len) : 0;'))),
    chain(waitFor(CUE.hs_fail), select(tx, /if \(http_send_head\(.*\n\s+return -1;/g)),
  );
  yield* say(T, 'head_static',
    wires().opacity(0, 0.4),
    txFile().text('src/static_files.c · static_files_serve()', 0.3),
    chain(morph(tx, snippet(staticFiles, '/* Send failures mean', 'close(file.fd);')), waitFor(0.4), select(tx, 'file.size'),
      waitFor(Math.max(0, CUE.st_copy - 1.7)), select(tx, /== 0 && send_body|\(void\)copy_fd\(client_fd, file\.fd\);/g)),
  );

  // ------------------------------------------------------ http_send_error
  const sErr = createRef<Node>();
  const er = createRef<Code>();
  const errW = createRef<Code>();
  const errWire = createRef<Rect>();
  view.add(
    <Node ref={sErr} opacity={0}>
      <Heading text="http_send_error" color={COL} />
      <CodePanel file="src/http_response.c · http_send_error()" code={snippet(response, 'int http_send_error(')} color={COL} codeRef={er} fontSize={26} y={-170} />
      <CodePanel ref={errWire} file="router: POST /health  →  bytes sent" code={ERR_405} color={MUTED} codeRef={errW} fontSize={22} plain y={300} opacity={0} />
    </Node>,
  );
  yield* say(T, 'error',
    chain(sText().opacity(0, 0.5), sErr().opacity(1, 0.5)),
    chain(waitFor(CUE.err_fmt), select(er, '"%d %s\\n"'), waitFor(Math.max(0, CUE.err_buf - CUE.err_fmt - 0.5)), select(er, 'char body[64];'),
      waitFor(Math.max(0, CUE.err_chk - CUE.err_buf - 0.5)), select(er, /if \(n < 0.*\n\s+return -1;/g),
      waitFor(Math.max(0, CUE.err_text - CUE.err_chk - 0.5)), select(er, 'return http_send_text(fd, status, body, send_body);')),
  );
  yield* say(T, 'error_wire',
    errWire().opacity(1, 0.5),
    chain(waitFor(0.6), select(errW, /Content-Length: 23|405 Method Not Allowed\\n$/g), waitFor(Math.max(0, CUE.ew_allow - 1.1)), select(errW, 'Allow: GET, HEAD\\r\\n')),
  );

  // ---------------------------------------------------------------- limit
  const sLim = createRef<Node>();
  const rows = createRefArray<Rect>();
  view.add(
    <Node ref={sLim} opacity={0}>
      <Heading text="A known limit" color={COL} />
      <Rect layout direction="column" gap={44} offset={[-1, 0]} x={-800} y={20}>
        {LIMITS.map(([what, why]) => (
          <Rect ref={rows} layout direction="column" gap={8} opacity={0}>
            <Txt text={what} fill={FG} fontFamily={FONT_UI} fontSize={46} fontWeight={600} />
            <Txt text={why} fill={MUTED} fontFamily={FONT_UI} fontSize={30} />
          </Rect>
        ))}
      </Rect>
    </Node>,
  );
  yield* say(T, 'limit',
    chain(sErr().opacity(0, 0.5), sLim().opacity(1, 0.5)),
    chain(waitFor(CUE.lim0), rows[0].opacity(1, 0.4), waitFor(Math.max(0, CUE.lim1 - CUE.lim0 - 0.4)), rows[1].opacity(1, 0.4),
      waitFor(Math.max(0, CUE.lim2 - CUE.lim1 - 0.4)), rows[2].opacity(1, 0.4)),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={6} title="Next: safe paths" color={C.static} opacity={0} />);
  yield* say(T, 'outro', all(sLim().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});

