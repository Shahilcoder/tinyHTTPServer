import {Code, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, waitFor} from '@motion-canvas/core';
import cmake from '../../../CMakeLists.txt?raw';
import mainSrc from '../../../src/main.c?raw';
import response from '../../../src/http_response.c?raw';
import server from '../../../src/server.c?raw';
import narration from '../../narration/ep10.txt?raw';
import T from '../timings/ep10.json';
import DEMO from '../demo/ep10.json';
import {CodePanel, Heading, Label, Terminal, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED} from '../lib/theme';

// Seconds into segment `id` at which `phrase` is spoken (characters before it / characters in the segment).
const TEXT: Record<string, string> = Object.fromEntries(
  [...narration.matchAll(/^\[(\w+)\]\n([\s\S]*?)(?=\n\[|$(?![\s\S]))/gm)].map(m => [m[1], m[2].replace(/\n/g, ' ')]),
);
function at(id: string, phrase: string, minus = 0): number {
  const text = TEXT[id];
  const i = text?.indexOf(phrase) ?? -1;
  if (i < 0) throw new Error(`at: "${phrase}" not in segment ${id}`);
  return Math.max(0, (i / text.length) * T[id as keyof typeof T].duration - minus);
}

const MAIN_TOP = snippet(mainSrc, 'int main(int argc', 'const char *root_arg');
const MAIN_REST = snippet(mainSrc, 'const char *root_arg', 'return exit_code;');
const PARSE_PORT = snippet(mainSrc, '/* strtol with full error checking');
const INSTALL = snippet(mainSrc, 'static int install_signal_handlers');
const HANDLER = snippet(mainSrc, '/* Only touched by the signal handler');
const LOOP = snippet(server, 'while (!*stop_requested) {', 'return 0;');

const NEXT = ['Tests', 'The shutdown race', 'Keep-alive', 'Concurrency'];
const TESTS_CMAKE = snippet(cmake, '# ---- Core library', 'src/server.c)') + '\n\n' + snippet(cmake, '# ---- Tests', '# endforeach()');
// [file tab, code, what to highlight] for the race, keep-alive and concurrency items.
const NEXT_CODE: [string, string, RegExp][] = [
  ['src/server.c · server_run()', snippet(server, '/* A signal arriving', 'int client_fd = accept'), /\/\* A signal arriving[\s\S]*?gap\. \*\//g],
  ['src/http_response.c · http_send_head()', snippet(response, 'int n = snprintf(head', '"\\r\\n",'), /"Connection: close\\r\\n"/g],
  ['src/http_response.c · write_all()', snippet(response, 'int write_all(int fd'), /if \(errno == EINTR\) \{\n.*\n.*\n.*return -1;/g],
];

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={10} title="main and signals" color={C.main} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // --------------------------------------------- arguments and doc root
  const sArgs = createRef<Node>();
  const code = createRef<Code>();
  const file = createRef<Txt>();
  const cap = createRef<Txt>();
  view.add(
    <Node ref={sArgs} opacity={0}>
      <Heading text="main(): arguments and the document root" color={C.main} />
      <CodePanel file="src/main.c · main()" code={MAIN_TOP} color={C.main} codeRef={code} fileRef={file} fontSize={28} y={-20} />
      <Txt ref={cap} text="" fill={C.main} fontFamily={FONT_UI} fontSize={34} y={440} />
    </Node>,
  );
  yield* say(T, 'main_args',
    chain(title().opacity(0, 0.5), sArgs().opacity(1, 0.5)),
    chain(waitFor(at('main_args', 'at most two')), select(code, 'argc > 3'),
      waitFor(at('main_args', 'with defaults', at('main_args', 'at most two') + 0.5)), select(code, /DEFAULT_PORT|DEFAULT_DOC_ROOT/g),
      waitFor(at('main_args', 'More than two', at('main_args', 'with defaults') + 0.5)), select(code, /if \(argc > 3\) \{\n.*\n.*return EXIT_FAILURE;/g)),
  );
  yield* say(T, 'main_port', select(code, /!parse_port\(argv\[1\], &port\)/g));

  yield* say(T, 'port_atoi',
    file().text('src/main.c · parse_port()', 0.3),
    chain(morph(code, PARSE_PORT), waitFor(0.3), select(code, 'long value = strtol(text, &end, 10);')),
    cap().text('atoi(): no error reporting · value out of int range → undefined behaviour', 0.4),
  );
  yield* say(T, 'port_errno',
    select(code, /errno = 0;|errno != 0/g),
    cap().text('strtol: errno = ERANGE on overflow · errno never cleared on success', 0.4),
  );
  yield* say(T, 'port_end',
    select(code, /end == text|\*end != '\\0'/g),
    cap().text('end == text → no digits  ·  *end != \'\\0\' → trailing garbage ("8080x")', 0.4),
  );
  yield* say(T, 'port_range',
    select(code, 'value < 1 || value > UINT16_MAX'),
    cap().text('1 … 65535 · port 0 means "any free port" to bind()', 0.4),
  );
  yield* say(T, 'port_cast',
    select(code, '*port = (uint16_t)value;'),
    cap().text('explicit cast: -Wconversion flags an implicit long → uint16_t', 0.4),
  );

  yield* say(T, 'root_realpath',
    file().text('src/main.c · main()', 0.3),
    cap().text('canonical root: absolute, symlinks and .. resolved → is_within_root() prefix (episode 7)', 0.4),
    code().fontSize(24, 0.6),
    chain(morph(code, MAIN_REST), waitFor(0.3), select(code, 'realpath(root_arg, NULL)')),
  );
  yield* say(T, 'root_heap',
    select(code, /NULL\); \/\* heap: freed below \*\//g),
    cap().text('NULL → result allocated with malloc (POSIX.1-2008) · no PATH_MAX buffer', 0.4),
    chain(waitFor(at('root_heap', 'one free')), select(code, /NULL\); \/\* heap: freed below \*\/|free\(doc_root\);/g)),
  );
  yield* say(T, 'root_dir',
    select(code, /stat\(doc_root, &st\) != 0 \|\| !S_ISDIR\(st\.st_mode\)/g),
    cap().text('exists ≠ directory: checked once, at startup', 0.4),
  );

  // -------------------------------------------------------------- signals
  const sSig = createRef<Node>();
  const sig = createRef<Code>();
  const sigFile = createRef<Txt>();
  const sigCap = createRef<Txt>();
  view.add(
    <Node ref={sSig} opacity={0}>
      <Heading text="Signals: stopping cleanly" color={C.main} />
      <CodePanel file="src/main.c · install_signal_handlers()" code={INSTALL} color={C.main} codeRef={sig} fileRef={sigFile} fontSize={26} y={-20} />
      <Txt ref={sigCap} text="" fill={C.main} fontFamily={FONT_UI} fontSize={34} y={460} />
    </Node>,
  );
  yield* say(T, 'sig_why',
    chain(sArgs().opacity(0, 0.5), sSig().opacity(1, 0.5)),
    chain(waitFor(at('sig_why', 'Control C')), select(sig, /SIGINT|SIGTERM/g)),
    sigCap().text('Ctrl-C → SIGINT · kill → SIGTERM · default action: terminate', 0.4),
  );
  yield* say(T, 'sig_sigaction',
    select(sig, /struct sigaction stop;|sigaction\(SIG(INT|TERM), &stop, NULL\)/g),
    sigCap().text('signal(): reset-after-delivery is implementation-defined (ISO C) · syscall restart differs (System V vs BSD)', 0.4),
  );
  yield* say(T, 'sig_struct',
    select(sig, /memset\(&stop, 0, sizeof stop\);|stop\.sa_handler = on_stop_signal;|sigemptyset\(&stop\.sa_mask\);/g),
    sigCap().text('sa_mask: extra signals blocked while the handler runs', 0.4),
  );
  yield* say(T, 'sig_restart',
    select(sig, /stop\.sa_flags = 0;.*/g),
    sigCap().text('SA_RESTART would resume accept() → loop blocked until the next client', 0.4),
  );
  yield* say(T, 'sig_loop',
    sigFile().text('src/server.c · server_run()', 0.3),
    sigCap().text('accept() → -1 with errno EINTR → recheck the flag (episode 9)', 0.4),
    chain(morph(sig, LOOP), waitFor(0.3), select(sig, /if \(errno != EINTR\)|continue;/g),
      waitFor(at('sig_loop', 'rechecks', 1.6)), select(sig, 'while (!*stop_requested)'),
      waitFor(at('sig_loop', 'closes the', at('sig_loop', 'rechecks') + 0.5)), select(sig, /close\(listen_fd\);|return 0;/g)),
  );
  yield* say(T, 'sig_handler',
    sigFile().text('src/main.c · on_stop_signal()', 0.3),
    sigCap().text('a handler may only call async-signal-safe functions (CERT SIG30-C)', 0.4),
    chain(morph(sig, HANDLER), waitFor(0.3), select(sig, 'g_stop_requested = 1;'),
      waitFor(at('sig_handler', 'Only async', 1.6)), select(sig, '/* async-signal-safe: no printf, no malloc (CERT SIG30-C) */')),
  );
  yield* say(T, 'sig_volatile',
    select(sig, 'static volatile sig_atomic_t g_stop_requested'),
    sigCap().text('volatile: a real load on every check · sig_atomic_t: indivisible read and write', 0.4),
    chain(waitFor(at('sig_volatile', 'volatile:')), select(sig, /\bvolatile\b/g),
      waitFor(at('sig_volatile', 'sig atomic t:', at('sig_volatile', 'volatile:') + 0.5)), select(sig, /\bsig_atomic_t\b/g),
      waitFor(at('sig_volatile', "It's the type", at('sig_volatile', 'sig atomic t:') + 0.5)), select(sig, /\/\* Only touched[\s\S]*?SIG31-C\)\. \*\//g)),
  );
  yield* say(T, 'sig_pipe',
    sigFile().text('src/main.c · install_signal_handlers()', 0.3),
    sigCap().text('SIGPIPE ignored → write() fails with EPIPE → write_all() returns -1 (episode 5)', 0.4),
    chain(morph(sig, INSTALL), waitFor(0.3), select(sig, /struct sigaction ignore;|ignore\.sa_handler = SIG_IGN;|\/\* SIGPIPE ignored.*|sigaction\(SIGPIPE, &ignore, NULL\)/g)),
  );

  // -------------------------------------------------------------- cleanup
  const sClean = createRef<Node>();
  const clean = createRef<Code>();
  view.add(
    <Node ref={sClean} opacity={0}>
      <Heading text="One exit path" color={C.main} />
      <CodePanel file="src/main.c · main()" code={MAIN_REST} color={C.main} codeRef={clean} fontSize={28} y={30} />
    </Node>,
  );
  yield* say(T, 'cleanup',
    chain(sSig().opacity(0, 0.5), sClean().opacity(1, 0.5)),
    chain(waitFor(at('cleanup', 'exit code')), select(clean, 'int exit_code = EXIT_FAILURE;'),
      waitFor(at('cleanup', 'only a zero', at('cleanup', 'exit code') + 0.5)), select(clean, /server_run\(&config, &g_stop_requested\) == 0|exit_code = EXIT_SUCCESS;/g)),
  );
  yield* say(T, 'cleanup_single',
    select(clean, /stat\(doc_root, &st\) != 0 \|\| !S_ISDIR\(st\.st_mode\)|install_signal_handlers\(\) != 0|server_run\(&config, &g_stop_requested\) == 0/g),
    chain(waitFor(at('cleanup_single', 'to a single free')), select(clean, /free\(doc_root\);|return exit_code;/g)),
  );

  // ----------------------------------------------------------------- demo
  const sDemo = createRef<Node>();
  const cmd = createRef<Txt>();
  const out = createRef<Code>();
  view.add(
    <Node ref={sDemo} opacity={0}>
      <Heading text="Live: real requests, real responses" color={C.main} />
      <Label text="build/tinyhttp 8099 public  ·  output captured by tools/capture_demo.sh" color={MUTED} fontSize={26} y={-380} />
      <Terminal width={1720} height={780} y={70}>
        <Txt ref={cmd} text="$ " fill={C.response} fontFamily={FONT_CODE} fontSize={30} />
        <Code ref={out} code="" highlighter={null} fill={FG} fontFamily={FONT_CODE} fontSize={26} marginTop={14} />
      </Terminal>
    </Node>,
  );
  // Type the command, then print its captured output; extra patterns highlight what the narration names.
  function* run(i: number, ...marks: RegExp[]) {
    yield* cmd().text('$ ', 0);
    yield* out().code('', 0);
    yield* cmd().text(`$ ${DEMO[i].cmd}`, 1);
    yield* waitFor(0.3);
    yield* out().code(DEMO[i].output.trimEnd(), 0.3);
    yield* select(out, /^HTTP\/1\.1 .*$/gm);
    for (const m of marks) {
      yield* waitFor(1.2);
      yield* select(out, m);
    }
  }
  yield* say(T, 'demo', chain(sClean().opacity(0, 0.5), sDemo().opacity(1, 0.5)));
  yield* say(T, 'demo_root', run(0, /^Content-Length: .*$/gm, /^X-Content-Type-Options: .*$|^Connection: .*$/gm));
  yield* say(T, 'demo_health', run(1, /^ok$/gm));
  yield* say(T, 'demo_404', run(2));
  yield* say(T, 'demo_403', run(3));
  yield* say(T, 'demo_400', run(4));
  yield* say(T, 'demo_405', run(5, /^Allow: .*$/gm));

  // ------------------------------------------------------------ next steps
  const sNext = createRef<Node>();
  const items = createRefArray<Txt>();
  const nextCode = createRef<Code>();
  const nextFile = createRef<Txt>();
  const cmakePanel = createRef<Rect>();
  const cmakeCode = createRef<Code>();
  const cPanel = createRef<Rect>();
  view.add(
    <Node ref={sNext} opacity={0}>
      <Heading text="What to build next" color={C.main} />
      <Rect layout direction="column" gap={44} offset={[-1, 0]} x={-860} y={0}>
        {NEXT.map((t, i) => <Txt ref={items} text={`${i + 1}. ${t}`} fill={FG} fontFamily={FONT_UI} fontSize={44} fontWeight={600} opacity={0.35} />)}
      </Rect>
      <CodePanel ref={cmakePanel} offset={[-1, 0]} x={-330} y={20} opacity={0} file="CMakeLists.txt" code={TESTS_CMAKE} color={C.build} codeRef={cmakeCode} fontSize={22} plain />
      <CodePanel ref={cPanel} offset={[-1, 0]} x={-330} y={20} opacity={0} file={NEXT_CODE[0][0]} code={NEXT_CODE[0][1]} color={C.main} codeRef={nextCode} fileRef={nextFile} fontSize={26} />
    </Node>,
  );
  const focus = (i: number) => all(...items.map((t, j) => t.opacity(j === i ? 1 : 0.35, 0.4)));
  yield* say(T, 'next', chain(sDemo().opacity(0, 0.5), sNext().opacity(1, 0.5)));
  yield* say(T, 'next_tests', focus(0), cmakePanel().opacity(1, 0.5),
    chain(waitFor(at('next_tests', 'is commented out', 0.5)), select(cmakeCode, /^# (enable_testing|foreach|  |endforeach).*$/gm),
      waitFor(at('next_tests', 'But everything', at('next_tests', 'is commented out'))), select(cmakeCode, /# ---- Core library.*|add_library\(tinyhttp_core STATIC/g)),
  );
  yield* say(T, 'next_race', focus(1), chain(cmakePanel().opacity(0, 0.4), cPanel().opacity(1, 0.4), select(nextCode, NEXT_CODE[0][2])));
  for (let i = 1; i < NEXT_CODE.length; i++) {
    yield* say(T, ['next_keepalive', 'next_concurrency'][i - 1], focus(i + 1), nextFile().text(NEXT_CODE[i][0], 0.3),
      chain(morph(nextCode, NEXT_CODE[i][1]), waitFor(0.3), select(nextCode, NEXT_CODE[i][2])));
  }

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={10} title="Thanks for watching" color={C.main} opacity={0} />);
  yield* say(T, 'outro', all(sNext().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
