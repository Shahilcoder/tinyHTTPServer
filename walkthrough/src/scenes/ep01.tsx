import {Code, Line, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, sequence, waitFor} from '@motion-canvas/core';
import cmake from '../../../CMakeLists.txt?raw';
import makefile from '../../../Makefile?raw';
import response from '../../../src/http_response.c?raw';
import server from '../../../src/server.c?raw';
import T from '../timings/ep01.json';
import {Arrow, Box, CodePanel, Heading, Label, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED, PANEL} from '../lib/theme';

// A request as it appears on the wire (not code from the repo).
const REQUEST = `GET /docs/a%20b.html?x=1 HTTP/1.1\\r\\n
Host: 127.0.0.1:8080\\r\\n
User-Agent: curl/8.7.1\\r\\n
Accept: */*\\r\\n
\\r\\n`;

// How the same bytes might arrive: recv() returns arbitrary prefixes.
const CHUNKS = ['GET /docs/a%2', '0b.html?x=1 HTTP/1.1\\r\\nHost: 12', '7.0.0.1:8080\\r\\n … \\r\\n\\r\\n'];

// [decision, consequence]
const SCOPE: [string, string][] = [
  ['GET and HEAD only', 'HEAD = GET minus the body · other methods → HTTP 405 Method Not Allowed'],
  ['Iterative: one connection at a time', 'no locking · a stalled client blocks the queue → 5 s SO_RCVTIMEO / SO_SNDTIMEO socket options'],
  ['Bound to 127.0.0.1 (loopback), hard-coded', 'unreachable from the network'],
  ['Connection: close', 'one request per TCP connection · no framing between requests'],
  ['8 KiB request head, on the stack', 'larger → HTTP 431 Request Header Fields Too Large · the buffer never grows'],
];

// [module, colour, which episode covers it]
const CHAIN: [string, string, string][] = [
  ['main', C.main, 'ep 10'],
  ['server', C.server, 'ep 9'],
  ['router', C.router, 'ep 8'],
  ['static_files', C.static, 'ep 6–7'],
  ['http_response', C.response, 'ep 5'],
  ['http_status', C.status, 'ep 2'],
];

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={1} title="The big picture" color={C.main} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ---------------------------------------------------------------- scope
  const sScope = createRef<Node>();
  const rows = createRefArray<Rect>();
  view.add(
    <Node ref={sScope} opacity={0}>
      <Heading text="Scope, and what each choice costs" color={C.main} />
      <Rect layout direction="column" gap={38} offset={[-1, 0]} x={-800} y={40}>
        {SCOPE.map(([what, why]) => (
          <Rect ref={rows} layout direction="column" gap={8} opacity={0}>
            <Txt text={what} fill={FG} fontFamily={FONT_UI} fontSize={46} fontWeight={600} />
            <Txt text={why} fill={MUTED} fontFamily={FONT_UI} fontSize={30} />
          </Rect>
        ))}
      </Rect>
    </Node>,
  );
  yield* say(T, 'scope', chain(title().opacity(0, 0.5), sScope().opacity(1, 0.5)));
  const SCOPE_IDS = ['scope_methods', 'scope_iterative', 'scope_loopback', 'scope_close', 'scope_cap'];
  for (let i = 0; i < SCOPE_IDS.length; i++) {
    yield* say(T, SCOPE_IDS[i], all(rows[i].opacity(1, 0.5), ...rows.slice(0, i).map(r => r.opacity(0.45, 0.5))));
  }

  // ----------------------------------------------------------- wire format
  const sWire = createRef<Node>();
  const req = createRef<Code>();
  const caption = createRef<Txt>();
  const chips = createRefArray<Rect>();
  view.add(
    <Node ref={sWire} opacity={0}>
      <Heading text="The request on the wire (RFC 9112)" color={C.request} />
      <CodePanel file="bytes received" code={REQUEST} color={C.request} codeRef={req} fontSize={38} plain y={-120} />
      <Rect layout gap={24} y={210}>
        {CHUNKS.map((c, i) => (
          <Rect ref={chips} layout direction="column" gap={6} padding={[14, 20]} radius={10} fill={PANEL} stroke={MUTED} lineWidth={2} opacity={0}>
            <Txt text={`recv() #${i + 1}`} fill={MUTED} fontFamily={FONT_UI} fontSize={22} />
            <Txt text={`"${c}"`} fill={FG} fontFamily={FONT_CODE} fontSize={24} />
          </Rect>
        ))}
      </Rect>
      <Txt ref={caption} text="" fill={C.request} fontFamily={FONT_UI} fontSize={36} y={380} />
    </Node>,
  );
  yield* say(T, 'wire',
    chain(sScope().opacity(0, 0.5), sWire().opacity(1, 0.5)),
    chain(waitFor(3.1), all(select(req, /^GET .*$/gm), caption().text('method SP request-target SP HTTP-version CRLF', 0.4))),
  );
  yield* say(T, 'wire_target', select(req, '/docs/a%20b.html?x=1'), caption().text('percent-encoding and a query string → episode 4', 0.4));
  yield* say(T, 'wire_headers', select(req, /^\w[\w-]*: .*$/gm), caption().text('header fields: ignored by tinyhttp (the request body is never read)', 0.4));
  yield* say(T, 'wire_crlf', select(req, '\\r\\n'), caption().text('every line ends in CRLF: carriage return (\\r) + line feed (\\n)', 0.4));
  yield* say(T, 'wire_end', select(req, /\\r\\n\n\\r\\n/g), caption().text('CRLF CRLF = end of the request head', 0.4));
  yield* say(T, 'wire_stream',
    caption().text('TCP is a byte stream: append, rescan for CRLF CRLF after every recv() call', 0.4),
    chain(waitFor(6), sequence(1.1, ...chips.map(c => c.opacity(1, 0.4)))),
  );

  // -------------------------------------------------------- response head
  const sResp = createRef<Node>();
  const head = createRef<Code>();
  view.add(
    <Node ref={sResp} opacity={0}>
      <Heading text="The response head" color={C.response} />
      <CodePanel file="src/http_response.c · http_send_head()" code={snippet(response, 'char head[512];', 'return -1;')} color={C.response} codeRef={head} fontSize={30} y={40} />
    </Node>,
  );
  yield* say(T, 'resp',
    chain(sWire().opacity(0, 0.5), sResp().opacity(1, 0.5)),
    chain(waitFor(5), select(head, 'HTTP/1.1 %d %s\\r\\n')),
  );
  yield* say(T, 'resp_length', select(head, 'Content-Length: %lld\\r\\n'));
  yield* say(T, 'resp_nosniff', select(head, 'X-Content-Type-Options: nosniff\\r\\n'));
  yield* say(T, 'resp_check', chain(waitFor(1), select(head, /if \(n < 0.*\n.*return -1;/g)));

  // ------------------------------------------------------------ lifecycle
  const sLife = createRef<Node>();
  const life = createRef<Code>();
  const lifeFile = createRef<Txt>();
  view.add(
    <Node ref={sLife} opacity={0}>
      <Heading text="One connection, start to finish" color={C.server} />
      <CodePanel file="src/server.c · server_run()" code={snippet(server, 'while (!*stop_requested) {', 'close(listen_fd);')} color={C.server} codeRef={life} fileRef={lifeFile} fontSize={28} y={40} />
    </Node>,
  );
  yield* say(T, 'life',
    chain(sResp().opacity(0, 0.5), sLife().opacity(1, 0.5)),
    chain(waitFor(1.7), select(life, 'while (!*stop_requested)'), waitFor(3.1), select(life, 'accept(listen_fd, NULL, NULL)')),
  );
  yield* say(T, 'life_eintr', select(life, /if \(errno != EINTR\)|continue;/g));
  yield* say(T, 'life_serve', select(life, /set_socket_timeouts\(client_fd\);|handle_client\(client_fd, config->doc_root\);|close\(client_fd\);/g));
  yield* say(T, 'life_read',
    lifeFile().text('src/server.c · handle_client()', 0.3),
    life().fontSize(24, 0.6),
    chain(morph(life, snippet(server, 'ReadResult read_result = read_request_head(', 'printf("%s %s -> %d')), waitFor(0.4), select(life, /read_request_head\(.*\);|READ_CLOSED|READ_TOO_LARGE|HTTP_HEADERS_TOO_LARGE/g)),
  );
  yield* say(T, 'life_parse', select(life, /http_request_parse\(.*\);|http_send_error\(client_fd, status, true\);/g));
  yield* say(T, 'life_dispatch',
    select(life, /router_dispatch\(.*\);/g),
    chain(waitFor(5.8), select(life, /\/\* Safe to print.*|printf\("%s %s.*/g)),
  );

  // ----------------------------------------------------- dependency chain
  const sDeps = createRef<Node>();
  const boxes = createRefArray<Rect>();
  const tags = createRefArray<Txt>();
  const links = createRefArray<Line>();
  const reqBox = createRef<Rect>();
  const reqLinks = createRefArray<Line>();
  const rule = createRef<Txt>();
  const ROW_Y = -60;
  view.add(
    <Node ref={sDeps} opacity={0}>
      <Heading text="Seven modules, one direction" color={C.main} />
      <Rect layout gap={64} y={ROW_Y}>
        {CHAIN.map(([name, color]) => <Box ref={boxes} label={name} color={color} fontSize={28} opacity={0} />)}
      </Rect>
    </Node>,
  );
  // Arrows and tags follow the laid-out boxes (box positions are relative to the row).
  const at = (i: number) => boxes[i].position().addY(ROW_Y);
  for (let i = 0; i < CHAIN.length - 1; i++) {
    sDeps().add(<Arrow ref={links} from={() => at(i).addX(boxes[i].width() / 2 + 6)} to={() => at(i + 1).addX(-boxes[i + 1].width() / 2 - 6)} end={0} lineWidth={4} arrowSize={12} />);
  }
  CHAIN.forEach(([, color, ep], i) => {
    sDeps().add(<Txt ref={tags} text={ep} fill={color} fontFamily={FONT_UI} fontSize={26} position={() => at(i).addY(-80)} opacity={0} />);
  });
  sDeps().add(<Box ref={reqBox} label="http_request" sub="pure: bytes in, struct out" color={C.request} fontSize={28} position={() => at(3).addY(230)} opacity={0} />);
  sDeps().add(<Label text="ep 3–4" color={C.request} fontSize={26} position={() => reqBox().position().addY(90)} opacity={() => reqBox().opacity()} />);
  sDeps().add(<Arrow ref={reqLinks} from={() => at(1).addY(45)} to={() => reqBox().position().addX(-reqBox().width() / 2 - 6)} end={0} lineWidth={4} arrowSize={12} />);
  sDeps().add(<Arrow ref={reqLinks} from={() => reqBox().position().addX(reqBox().width() / 2 + 6)} to={() => at(5).addY(45)} end={0} lineWidth={4} arrowSize={12} />);
  sDeps().add(<Label ref={rule} text="not in a header  ⇒  static (internal linkage)" color={MUTED} fontSize={36} y={420} opacity={0} />);

  yield* say(T, 'deps',
    chain(sLife().opacity(0, 0.5), sDeps().opacity(1, 0.3)),
    chain(waitFor(1.2), boxes[0].opacity(1, 0.4), waitFor(3.1), all(links[0].end(1, 0.4), boxes[1].opacity(1, 0.4)), waitFor(1), all(links[1].end(1, 0.4), boxes[2].opacity(1, 0.4))),
  );
  yield* say(T, 'deps_static', all(links[2].end(1, 0.4), boxes[3].opacity(1, 0.4)));
  yield* say(T, 'deps_response', sequence(3, all(links[3].end(1, 0.4), boxes[4].opacity(1, 0.4)), all(links[4].end(1, 0.4), boxes[5].opacity(1, 0.4))));
  yield* say(T, 'deps_request', reqBox().opacity(1, 0.4), chain(waitFor(0.3), all(...reqLinks.map(l => l.end(1, 0.6)))));
  yield* say(T, 'deps_rule', chain(waitFor(2.5), rule().opacity(1, 0.5)));
  yield* say(T, 'deps_order',
    rule().opacity(0, 0.3),
    sequence(0.4, ...[5, 4, 3, 2, 1, 0].map(i => all(tags[i].opacity(1, 0.4), chain(boxes[i].scale(1.12, 0.2), boxes[i].scale(1, 0.2))))),
  );

  // ---------------------------------------------------------------- build
  const sBuild = createRef<Node>();
  const build = createRef<Code>();
  const buildFile = createRef<Txt>();
  view.add(
    <Node ref={sBuild} opacity={0}>
      <Heading text="The build" color={C.build} />
      <CodePanel file="CMakeLists.txt" code={snippet(cmake, 'set(CMAKE_C_STANDARD 17)', 'set(CMAKE_C_EXTENSIONS OFF)')} color={C.build} codeRef={build} fileRef={buildFile} fontSize={32} plain />
    </Node>,
  );
  yield* say(T, 'cmake_std',
    chain(sDeps().opacity(0, 0.5), sBuild().opacity(1, 0.5)),
    chain(waitFor(1.5), select(build, /CMAKE_C_STANDARD 17|CMAKE_C_EXTENSIONS OFF/g)),
  );
  yield* say(T, 'cmake_posix',
    chain(morph(build, snippet(cmake, 'add_library(tinyhttp_flags INTERFACE)', '$<$<BOOL:')), waitFor(7), select(build, '_POSIX_C_SOURCE=200809L')),
  );
  yield* say(T, 'cmake_interface', select(build, /add_library\(tinyhttp_flags INTERFACE\)|\bINTERFACE\b/g));
  yield* say(T, 'warn_conv', select(build, /-Wconversion|-Wsign-conversion/g));
  yield* say(T, 'warn_proto', select(build, '-Wmissing-prototypes'));
  yield* say(T, 'warn_misc', select(build, /-Wformat=2|-Wshadow\b|-Wvla/g));
  yield* say(T, 'cmake_options',
    chain(morph(build, snippet(cmake, 'option(TINYHTTP_SANITIZE', 'option(TINYHTTP_CLANG_TIDY')), waitFor(0.4), select(build, /TINYHTTP_\w+/g)),
  );
  yield* say(T, 'cmake_targets',
    chain(morph(build, snippet(cmake, 'add_library(tinyhttp_core STATIC', 'target_link_libraries(tinyhttp PRIVATE')), waitFor(0.4), select(build, 'tinyhttp_core STATIC'),
      waitFor(2.4), select(build, 'PUBLIC tinyhttp_flags'),
      waitFor(5.2), select(build, /add_executable\(tinyhttp src\/main\.c\)|PRIVATE tinyhttp_core/g)),
  );
  yield* say(T, 'make',
    buildFile().text('Makefile', 0.3),
    chain(morph(build, makefile.trim()), waitFor(1.2), select(build, /^(build|run):.*(\n\t.*)*/gm)),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={2} title="Next: status codes" color={C.status} opacity={0} />);
  yield* say(T, 'outro', all(sBuild().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
