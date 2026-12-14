import {Code, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, sequence, waitFor} from '@motion-canvas/core';
import server from '../../../src/server.c?raw';
import NARRATION from '../../narration/ep09.txt?raw';
import T from '../timings/ep09.json';
import {Box, CodePanel, Heading, Label, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED, PANEL} from '../lib/theme';

// Segment text, for cueing a highlight when its words are spoken.
const SEG: Record<string, string> = {};
for (const [, id, text] of NARRATION.matchAll(/^\[(\w+)\]\n([\s\S]*?)(?=\n\[|$(?![\s\S]))/gm)) {
  SEG[id] = text.replace(/\s+/g, ' ').trim();
}
/** Seconds into segment `seg` at which `phrase` is spoken (estimated by character position). */
function at(seg: string, phrase: string): number {
  const text = SEG[seg];
  const i = text?.indexOf(phrase) ?? -1;
  if (i < 0) throw new Error(`at: "${phrase}" not in segment ${seg}`);
  return (i / text.length) * (T as Record<string, {duration: number}>)[seg].duration;
}
/** A snippet without its last line (end anchors are inclusive). */
const upTo = (start: string, end: string) => snippet(server, start, end).split('\n').slice(0, -1).join('\n').trimEnd();

const STEPS: [string, string][] = [
  ['socket()', 'new fd'],
  ['setsockopt()', 'SO_REUSEADDR'],
  ['bind()', '127.0.0.1:port'],
  ['listen()', 'backlog 16'],
  ['accept()', 'connected fd'],
];

const BUF_W = 560;

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={9} title="Sockets" color={C.server} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ------------------------------------------------------------ constants
  const sConst = createRef<Node>();
  const cst = createRef<Code>();
  const cstNote = createRef<Txt>();
  view.add(
    <Node ref={sConst} opacity={0}>
      <Heading text="Three constants" color={C.server} />
      <CodePanel file="src/server.c" code={snippet(server, 'enum { LISTEN_BACKLOG', 'typedef enum { READ_OK')} color={C.server} codeRef={cst} fontSize={30} y={-60} />
      <Label ref={cstNote} text="enumerators are integer constant expressions · a const int array size would be a VLA (flagged by -Wvla)" color={MUTED} fontSize={30} y={120} opacity={0} />
    </Node>,
  );
  yield* say(T, 'consts',
    chain(title().opacity(0, 0.5), sConst().opacity(1, 0.5)),
    chain(waitFor(at('consts', 'a listen backlog')), select(cst, 'LISTEN_BACKLOG = 16'),
      waitFor(at('consts', 'an eight kilobyte') - at('consts', 'a listen backlog') - 0.5), select(cst, 'REQUEST_HEAD_MAX = 8192'),
      waitFor(at('consts', 'a five second') - at('consts', 'an eight kilobyte') - 0.5), select(cst, 'SOCKET_TIMEOUT_SECONDS = 5'),
      waitFor(at('consts', "They're enumerators") - at('consts', 'a five second') - 0.5), all(select(cst, /^enum \{.*$/gm), cstNote().opacity(1, 0.4))),
  );

  // --------------------------------------------------- create_listen_socket
  const sSock = createRef<Node>();
  const steps = createRefArray<Rect>();
  const sock = createRef<Code>();
  const sockNote = createRef<Txt>();
  view.add(
    <Node ref={sSock} opacity={0}>
      <Heading text="Setting up the listening socket" color={C.server} />
      <Rect layout gap={18} alignItems="center" y={-335}>
        {STEPS.map(([name, sub], i) => [
          i > 0 ? <Txt text="→" fill={MUTED} fontFamily={FONT_UI} fontSize={40} /> : null,
          <Box ref={steps} label={name} sub={sub} color={C.server} fontSize={28} opacity={0.3} />,
        ])}
      </Rect>
      <CodePanel file="src/server.c · create_listen_socket()" code={upTo('static int create_listen_socket', 'struct sockaddr_in addr;')} color={C.server} codeRef={sock} fontSize={26} y={95} />
      <Label ref={sockNote} text="" color={C.server} fontSize={30} y={482} />
    </Node>,
  );
  const step = (i: number) => all(...steps.map((s, j) => s.opacity(j === i ? 1 : j < i ? 0.55 : 0.3, 0.4)));

  yield* say(T, 'sock_socket',
    chain(sConst().opacity(0, 0.5), sSock().opacity(1, 0.5)),
    step(0),
    chain(waitFor(at('sock_socket', 'The socket system call')), select(sock, 'socket(AF_INET, SOCK_STREAM, 0)'),
      sockNote().text('socket(AF_INET, SOCK_STREAM, 0) → new fd for an IPv4 TCP socket · −1 and errno on failure', 0.4),
      waitFor(at('sock_socket', 'On failure') - at('sock_socket', 'The socket system call') - 0.9), select(sock, 'perror("socket");')),
  );
  yield* say(T, 'sock_reuse',
    step(1),
    select(sock, /setsockopt\(fd, SOL_SOCKET, SO_REUSEADDR.*\{/g),
    sockNote().text('SO_REUSEADDR socket option: rebind while old connections sit in TIME_WAIT', 0.4),
    chain(waitFor(at('sock_reuse', 'Without the option')), sockNote().text('without it, a restart fails: bind() → EADDRINUSE', 0.4)),
  );
  yield* say(T, 'sock_addr',
    step(2),
    sockNote().text('struct sockaddr_in: the IPv4 address layout, zeroed first', 0.4),
    chain(morph(sock, upTo('struct sockaddr_in addr;', 'if (bind(')), waitFor(0.3), select(sock, /struct sockaddr_in addr;|memset\(.*\);/g),
      waitFor(Math.max(0, at('sock_addr', 'The port must') - 1.9)),
      all(select(sock, 'addr.sin_port = htons(port);'), sockNote().text('htons(): host to network (big-endian) byte order · 8080 unconverted, little-endian = port 36895', 0.4))),
  );
  yield* say(T, 'sock_pton',
    select(sock, /inet_pton\(AF_INET, "127\.0\.0\.1", &addr\.sin_addr\) != 1/g),
    sockNote().text('inet_pton() → 4 bytes in network byte order · returns 1 on success', 0.4),
    chain(waitFor(at('sock_pton', 'Loopback only')), all(select(sock, /\/\* Loopback only.*\*\//g), sockNote().text('127.0.0.1 = loopback only · INADDR_ANY would bind every interface', 0.4))),
  );
  yield* say(T, 'sock_bind',
    sockNote().text('bind(): generic const struct sockaddr * plus a length · sin_family says the real layout', 0.4),
    chain(morph(sock, snippet(server, 'if (bind(')), waitFor(0.3), select(sock, /bind\(fd, \(const struct sockaddr \*\)&addr, sizeof addr\)/g)),
  );
  yield* say(T, 'sock_listen',
    step(3),
    select(sock, 'listen(fd, LISTEN_BACKLOG)'),
    sockNote().text('backlog 16: connections completed by the kernel, not yet accepted (a hint, per POSIX)', 0.4),
    chain(waitFor(at('sock_listen', 'Every failure path')), all(select(sock, /close\(fd\);|return fd;/g), sockNote().text('every failure path: close(fd), return −1 · success: return the listening fd', 0.4))),
  );

  // ------------------------------------------------------------ accept loop
  const sRun = createRef<Node>();
  const run = createRef<Code>();
  const runFile = createRef<Txt>();
  const flow = createRefArray<Node>();
  const runNote = createRef<Txt>();
  view.add(
    <Node ref={sRun} opacity={0}>
      <Heading text="The accept loop" color={C.server} />
      <CodePanel file="src/server.c · server_run()" code={snippet(server, 'while (!*stop_requested) {', 'close(listen_fd);')} color={C.server} codeRef={run} fileRef={runFile} fontSize={26} x={-390} y={20} />
      <Rect layout direction="column" alignItems="center" gap={14} x={590} y={0}>
        <Box ref={flow} label="listen_fd" sub="listening socket · stays open" color={C.server} fontSize={28} opacity={0} />
        <Txt ref={flow} text="↓" fill={MUTED} fontFamily={FONT_UI} fontSize={40} opacity={0} />
        <Box ref={flow} label="accept queue" sub="≤ 16 completed connections" color={MUTED} fontSize={28} opacity={0} />
        <Txt ref={flow} text="↓  accept()" fill={MUTED} fontFamily={FONT_UI} fontSize={36} opacity={0} />
        <Box ref={flow} label="client_fd" sub="one connected client" color={C.server} fontSize={28} opacity={0} />
      </Rect>
      <Label ref={runNote} text="" color={C.server} fontSize={30} y={482} />
    </Node>,
  );
  yield* say(T, 'run_accept',
    chain(sSock().opacity(0, 0.5), sRun().opacity(1, 0.5)),
    chain(waitFor(at('run_accept', 'the accept system call')), select(run, 'accept(listen_fd, NULL, NULL)'), sequence(0.5, ...flow.map(f => f.opacity(1, 0.4)))),
    chain(waitFor(at('run_accept', 'The listening descriptor')), flow[0].scale(1.08, 0.25), flow[0].scale(1, 0.25)),
    chain(waitFor(at('run_accept', 'The two null')), runNote().text('NULL, NULL: the peer address is not requested', 0.4)),
  );
  yield* say(T, 'run_eintr',
    select(run, /if \(errno != EINTR\)|continue;/g),
    runNote().text('EINTR: a signal interrupted accept() → recheck the stop flag', 0.4),
    chain(waitFor(at('run_eintr', 'Other errors')), all(select(run, /perror\("accept"\);|continue;/g), runNote().text('other errors: perror, retry at once · no backoff, so a persistent EMFILE would spin', 0.4))),
  );
  yield* say(T, 'run_serve',
    select(run, /set_socket_timeouts\(client_fd\);|handle_client\(client_fd, config->doc_root\);|close\(client_fd\);/g),
    runNote().text('server_run owns client_fd: one close after handle_client, on every path', 0.4),
  );

  // ------------------------------------------------------------- timeouts
  const sTo = createRef<Node>();
  const to = createRef<Code>();
  const toNote = createRef<Txt>();
  view.add(
    <Node ref={sTo} opacity={0}>
      <Heading text="Socket timeouts" color={C.server} />
      <CodePanel file="src/server.c · set_socket_timeouts()" code={snippet(server, '/* With one client at a time')} color={C.server} codeRef={to} fontSize={28} y={-60} />
      <Label ref={toNote} text="" color={C.server} fontSize={32} y={330} />
    </Node>,
  );
  yield* say(T, 'to_why',
    chain(sRun().opacity(0, 0.5), sTo().opacity(1, 0.5)),
    select(to, /\/\* With one client[\s\S]*?\*\//g),
    toNote().text('no timeout: a silent client blocks recv() forever · every queued client waits', 0.4),
  );
  yield* say(T, 'to_code',
    select(to, /struct timeval timeout = .*;/g),
    toNote().text('struct timeval: 5 s, 0 µs', 0.4),
    chain(waitFor(at('to_code', 'as both') - 0.3), all(select(to, /SO_RCVTIMEO|SO_SNDTIMEO/g), toNote().text('SO_RCVTIMEO / SO_SNDTIMEO: recv() or write() idle for 5 s fails with EAGAIN', 0.4))),
  );
  yield* say(T, 'to_limit',
    select(to, /SO_RCVTIMEO/g),
    toNote().text('limit: bounds each call, not the request · 1 byte every 4 s never times out', 0.4),
    chain(waitFor(at('to_limit', 'And if set sock opt fails')), all(select(to, 'perror("setsockopt(timeout)");'), toNote().text('setsockopt() failure: logged with perror, client still served', 0.4))),
  );

  // ----------------------------------------------------------- handle_client
  const sHc = createRef<Node>();
  const hc = createRef<Code>();
  view.add(
    <Node ref={sHc} opacity={0}>
      <Heading text="handle_client()" color={C.server} />
      <CodePanel file="src/server.c · handle_client()" code={upTo('static void handle_client', 'HttpRequest req;')} color={C.server} codeRef={hc} fontSize={28} y={30} />
    </Node>,
  );
  yield* say(T, 'hc_flow',
    chain(sTo().opacity(0, 0.5), sHc().opacity(1, 0.5)),
    chain(waitFor(0.6), select(hc, 'char buf[REQUEST_HEAD_MAX];'),
      waitFor(at('hc_flow', 'passes size of buf') - 1.1), select(hc, 'sizeof buf'),
      waitFor(at('hc_flow', 'READ CLOSED returns') - at('hc_flow', 'passes size of buf') - 0.5), select(hc, /if \(read_result == READ_CLOSED\) \{\n\s*return;/g),
      waitFor(at('hc_flow', 'READ TOO LARGE sends') - at('hc_flow', 'READ CLOSED returns') - 0.5), select(hc, /if \(read_result == READ_TOO_LARGE\) \{|http_send_error\(client_fd, HTTP_HEADERS_TOO_LARGE, true\);/g)),
  );

  // ------------------------------------------------------- read_request_head
  const sRr = createRef<Node>();
  const rr = createRef<Code>();
  const fill = createRef<Rect>();
  const used = createRef<Txt>();
  const rrNote = createRef<Txt>();
  const BX = 615;
  view.add(
    <Node ref={sRr} opacity={0}>
      <Heading text="read_request_head()" color={C.server} />
      <CodePanel file="src/server.c · read_request_head()" code={snippet(server, 'static ReadResult read_request_head')} color={C.server} codeRef={rr} fontSize={22} x={-355} y={40} />
      <Txt text="char buf[REQUEST_HEAD_MAX]  (8192 bytes)" fill={FG} fontFamily={FONT_CODE} fontSize={24} x={BX} y={-130} />
      <Rect width={BUF_W} height={64} radius={6} fill={PANEL} stroke={MUTED} lineWidth={2} x={BX} y={-70} />
      <Rect ref={fill} width={0} height={60} radius={4} fill={C.server} opacity={0.85} offset={[-1, 0]} x={BX - BUF_W / 2 + 2} y={-70} />
      <Txt ref={used} text="used = 0" fill={MUTED} fontFamily={FONT_CODE} fontSize={24} x={BX} y={-10} />
      <Txt ref={rrNote} text="" fill={C.server} fontFamily={FONT_UI} fontSize={28} x={BX} y={70} width={560} textWrap textAlign="center" />
    </Node>,
  );
  yield* say(T, 'rr_recv',
    chain(sHc().opacity(0, 0.5), sRr().opacity(1, 0.5)),
    chain(waitFor(at('rr_recv', 'used counts')), select(rr, 'size_t used = 0;'),
      waitFor(at('rr_recv', 'Each recv') - at('rr_recv', 'used counts') - 0.5), select(rr, 'recv(fd, buf + used, cap - used, 0)'),
      rrNote().text('each recv() writes at buf + used, at most cap − used bytes', 0.4),
      all(fill().width(70, 0.5), used().text('used = 312', 0.3)),
      waitFor(0.8), all(fill().width(150, 0.5), used().text('used = 1460', 0.3))),
  );
  yield* say(T, 'rr_eintr',
    select(rr, /if \(n < 0 && errno == EINTR\) \{\n\s*continue;/g),
    rrNote().text('EINTR (no SA_RESTART in main): retry the recv()', 0.4),
  );
  yield* say(T, 'rr_closed',
    select(rr, /if \(n <= 0\) \{\n.*READ_CLOSED.*/g),
    rrNote().text('0 = orderly shutdown (peer sent FIN) · −1 = error or timeout → READ_CLOSED', 0.4),
  );
  yield* say(T, 'rr_scan',
    select(rr, /used \+= \(size_t\)n;|\*head_len = http_request_head_length\(buf, used\);|if \(\*head_len > 0\) \{\n\s*return READ_OK;/g),
    chain(all(fill().width(230, 0.5), used().text('used = 2210', 0.3)), rrNote().text('rescan the whole buffer for CRLF CRLF after every recv() · found → READ_OK', 0.4)),
    chain(waitFor(at('rr_scan', 'Rescanning from the start')), rrNote().text('quadratic in the worst case, bounded by 8 KiB', 0.4)),
  );
  yield* say(T, 'rr_full',
    select(rr, /while \(used < cap\)|return READ_TOO_LARGE;/g),
    all(fill().width(BUF_W - 4, 0.8), fill().fill(C.static, 0.8), used().text('used = cap = 8192', 0.4)),
    rrNote().text('full, no CRLF CRLF → READ_TOO_LARGE → HTTP status code 431, Request Header Fields Too Large', 0.4),
  );

  // --------------------------------------------------------- stopping
  const sStop = createRef<Node>();
  const stop = createRef<Code>();
  const stopNote = createRef<Txt>();
  view.add(
    <Node ref={sStop} opacity={0}>
      <Heading text="Stopping the loop" color={C.server} />
      <CodePanel file="src/server.c · server_run()" code={snippet(server, 'int server_run(', 'while (!*stop_requested) {')} color={C.server} codeRef={stop} fontSize={24} y={0} />
      <Label ref={stopNote} text="" color={C.server} fontSize={30} y={470} />
    </Node>,
  );
  yield* say(T, 'run_flag',
    chain(sRr().opacity(0, 0.5), sStop().opacity(1, 0.5)),
    chain(waitFor(at('run_flag', 'the loop reads')), select(stop, /const volatile sig_atomic_t \*stop_requested|while \(!\*stop_requested\)/g),
      stopNote().text('const: only read here · volatile: written by a signal handler, reloaded every iteration (episode 10)', 0.4)),
  );
  yield* say(T, 'run_race',
    select(stop, /\/\* A signal arriving[\s\S]*?\*\//g),
    stopNote().text('known limitation: a signal between the flag check and accept() is noticed after the next connection', 0.4),
    chain(waitFor(at('run_race', 'poll on the listening')), stopNote().text('fix: poll() on the listening socket + a self-pipe the handler writes to', 0.4)),
  );
  yield* say(T, 'run_close',
    stopNote().text('', 0.3),
    chain(morph(stop, snippet(server, 'while (!*stop_requested) {', 'return 0;')), waitFor(0.3), select(stop, /close\(client_fd\);|close\(listen_fd\);|return 0;/g)),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={10} title="Next: main and signals" color={C.main} opacity={0} />);
  yield* say(T, 'outro', all(sStop().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
