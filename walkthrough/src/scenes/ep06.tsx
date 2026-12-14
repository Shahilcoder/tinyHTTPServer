import {Code, Line, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, sequence, waitFor, type ThreadGenerator} from '@motion-canvas/core';
import response from '../../../src/http_response.c?raw';
import sf from '../../../src/static_files.c?raw';
import T from '../timings/ep06.json';
import {Arrow, Box, CodePanel, Heading, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED, PANEL} from '../lib/theme';

const PASS = '#6fcf97';

// Strip the common leading indentation of a snippet cut from inside a function.
const dedent = (t: string) => {
  const n = Math.min(...t.split('\n').filter(l => l.trim()).map(l => l.length - l.trimStart().length));
  return t.split('\n').map(l => l.slice(n)).join('\n');
};
const FAIL = '#eb5757';

// [what the browser does, why] for a wrong Content-Type under nosniff.
const WRONG: [string, string][] = [
  ['Stylesheet not served as text/css', 'refused: not applied'],
  ['Script without a JavaScript type', 'refused: not executed'],
  ['Anything served as text/html', 'rendered: its scripts run with the site\'s origin'],
];

// Inputs to static_files_mime_type() and what it returns (the repo's own test cases plus two).
const MIME_EX: [string, string, string][] = [
  ['/index.html', 'text/html', 'mime_strrchr'],
  ['/README', 'octet-stream', 'mime_strrchr'],
  ['/v1.2/README', 'octet-stream', 'mime_dirdot'],
  ['/css/site.v2.css', 'text/css', 'mime_multi'],
  ['/archive.tar.gz', 'octet-stream', 'mime_multi'],
  ['/LOGO.PNG', 'image/png', 'mime_case'],
];

// The attack, as text (not repo code).
const ATTACK = `GET /../../etc/passwd HTTP/1.1

doc_root      /srv/www
url_path      /../../etc/passwd
concatenated  /srv/www/../../etc/passwd

/srv/www  ─..→  /srv  ─..→  /  →  /etc/passwd`;

const ENCODED = `curl --path-as-is http://127.0.0.1:8080/../../etc/passwd
    sends the dot-dot segments unchanged

GET /%2e%2e/%2e%2e/etc/passwd HTTP/1.1
    decoded by the parser (episode 4) → /../../etc/passwd
    → is_safe_path sees the dots`;

const SLASH = `doc_root   /srv/www
url_path   -secret/key
joined     /srv/www-secret/key

→ a sibling directory,
  outside the root`;

const BACKSLASH = `url_path   /a\\..\\..\\b

POSIX      one segment:
           "a\\..\\..\\b"
Windows    a / .. / .. / b
           → traversal`;

// Substring search for ".." vs. the per-segment rule.
const COMPARE = `path                        substring ".."    segment rule
/../etc/passwd              rejected          rejected
/notes..txt                 rejected (wrong)  allowed
/a/./b                      allowed           rejected
/.env                       allowed  (wrong)  rejected
/.git/config                allowed  (wrong)  rejected
/.well-known/security.txt   allowed           rejected`;

// Paths walked segment by segment by the loop in static_files_is_safe_path.
const WALK: string[][] = [
  ['css', 'site.v2.css'],
  ['a', '..', '..', 'b'],
  ['.git', 'config'],
];

// Seconds into a segment where a phrase is spoken (from the narration and its timings).
const CUE = {why_type: 1.3, why_nosniff: 4.7, wrong_css: 3.0, wrong_js: 7.0, wrong_html: 9.9, table_struct: 0.9, table_charset: 6.1, linear_sizeof: 1.6, linear_cmp: 8.6, strrchr_ex: 10.4, dirdot_slash: 6.1, case_posix: 7.0, trav_snprintf: 6.4, ex_root: 5.8, ex_concat: 8.6, ex_kernel: 14.6, enc_pct: 6.9, code_caller: 3.2, slash_ex: 7.4, loop_for: 0.8, loop_byte: 6.0, walk_1: 0.8, walk_2: 8.1, walk_3: 15.1, seg_fp: 3.6, seg_fn: 8.2, dot_env: 5.2, dot_git: 7.8, dot_rule: 10.8, depth_sym: 4.2, depth_layer: 8.2};

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={6} title="Safe paths" color={C.static} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ------------------------------------------------------- Content-Type
  const sType = createRef<Node>();
  const head = createRef<Code>();
  const wrong = createRefArray<Rect>();
  view.add(
    <Node ref={sType} opacity={0}>
      <Heading text="Content-Type: the browser trusts it" color={C.static} />
      <CodePanel file="src/http_response.c · http_send_head()" code={snippet(response, 'char head[512];', 'return -1;')} color={C.response} codeRef={head} fontSize={28} y={-120} />
      <Rect layout direction="column" gap={18} offset={[-1, 0]} x={-760} y={330}>
        {WRONG.map(([what, why]) => (
          <Rect ref={wrong} layout gap={24} alignItems="center" opacity={0}>
            <Txt text={what} fill={FG} fontFamily={FONT_UI} fontSize={40} fontWeight={600} />
            <Txt text={`→ ${why}`} fill={MUTED} fontFamily={FONT_UI} fontSize={36} />
          </Rect>
        ))}
      </Rect>
    </Node>,
  );
  yield* say(T, 'mime_why',
    chain(title().opacity(0, 0.5), sType().opacity(1, 0.5)),
    chain(waitFor(CUE.why_type), select(head, 'Content-Type: %s\\r\\n'), waitFor(CUE.why_nosniff - CUE.why_type - 0.5), select(head, /Content-Type: %s\\r\\n|X-Content-Type-Options: nosniff\\r\\n/g)),
  );
  yield* say(T, 'mime_wrong',
    head().opacity(0.5, 0.5),
    chain(waitFor(CUE.wrong_css), wrong[0].opacity(1, 0.4), waitFor(CUE.wrong_js - CUE.wrong_css - 0.4), wrong[1].opacity(1, 0.4), waitFor(CUE.wrong_html - CUE.wrong_js - 0.4), wrong[2].opacity(1, 0.4)),
  );

  // ---------------------------------------------------------- MIME table
  const sMime = createRef<Node>();
  const mime = createRef<Code>();
  const mimeFile = createRef<Txt>();
  const exRows = createRefArray<Rect>();
  const exRes = createRefArray<Txt>();
  const note = createRef<Txt>();
  view.add(
    <Node ref={sMime} opacity={0}>
      <Heading text="Choosing the Content-Type" color={C.static} />
      <CodePanel file="src/static_files.c · MIME_TYPES" code={snippet(sf, 'static const struct {', '};')} color={C.static} codeRef={mime} fileRef={mimeFile} fontSize={30} offset={[-1, 0]} x={-880} y={20} />
      <Rect layout direction="column" gap={22} offset={[-1, 0]} x={560} y={-20}>
        {MIME_EX.map(([path, res]) => (
          <Rect ref={exRows} layout direction="column" gap={4} opacity={0}>
            <Txt text={`"${path}"`} fill={FG} fontFamily={FONT_CODE} fontSize={32} />
            <Txt ref={exRes} text={`→ ${res}`} fill={MUTED} fontFamily={FONT_CODE} fontSize={30} />
          </Rect>
        ))}
      </Rect>
      <Txt ref={note} text="" fill={C.static} fontFamily={FONT_UI} fontSize={32} y={470} />
    </Node>,
  );
  yield* say(T, 'mime_table',
    chain(sType().opacity(0, 0.5), sMime().opacity(1, 0.5)),
    chain(waitFor(CUE.table_struct), select(mime, /static const struct \{\n.*\n.*\n\} MIME_TYPES\[\] = \{/g), waitFor(CUE.table_charset - CUE.table_struct - 0.5), select(mime, 'charset=utf-8')),
  );
  yield* say(T, 'mime_linear',
    mimeFile().text('src/static_files.c · static_files_mime_type()', 0.3),
    mime().fontSize(26, 0.6),
    chain(morph(mime, snippet(sf, 'const char *static_files_mime_type')), waitFor(0.4), select(mime, /for \(size_t i.*\{/g),
      waitFor(Math.max(0, CUE.linear_sizeof - 1.7)), select(mime, 'sizeof MIME_TYPES / sizeof MIME_TYPES[0]'),
      waitFor(Math.max(0, CUE.linear_cmp - CUE.linear_sizeof - 0.5)), select(mime, /for \(size_t i.*\{|if \(strcasecmp.*\{/g)),
  );
  const showEx = (id: string) => sequence(0.5, ...MIME_EX.flatMap(([, , seg], i) => (seg === id ? [exRows[i].opacity(1, 0.4)] : [])));
  yield* say(T, 'mime_strrchr',
    select(mime, "strrchr(path, '.')"),
    chain(waitFor(CUE.strrchr_ex), showEx('mime_strrchr')),
  );
  yield* say(T, 'mime_dirdot',
    showEx('mime_dirdot'),
    chain(waitFor(CUE.dirdot_slash), select(mime, /strrchr\(path, '\/'\)|\(slash == NULL \|\| dot > slash\)/g)),
  );
  yield* say(T, 'mime_multi', showEx('mime_multi'), select(mime, "strrchr(path, '.')"));
  yield* say(T, 'mime_case',
    showEx('mime_case'),
    select(mime, 'strcasecmp(dot, MIME_TYPES[i].extension)'),
    chain(waitFor(CUE.case_posix), note().text('strcasecmp: POSIX, declared in <strings.h>, not ISO C', 0.4)),
  );
  yield* say(T, 'mime_default',
    note().text('', 0.3),
    select(mime, 'return "application/octet-stream";'),
    all(...MIME_EX.map(([, res], i) => (res === 'octet-stream' ? exRes[i].fill(C.static, 0.4) : exRes[i].opacity(0.6, 0.4)))),
  );

  // ----------------------------------------------------------- traversal
  const sTrav = createRef<Node>();
  const build = createRef<Code>();
  const atk = createRef<Code>();
  const atkFile = createRef<Txt>();
  view.add(
    <Node ref={sTrav} opacity={0}>
      <Heading text="Path traversal" color={C.static} />
      <CodePanel file="src/static_files.c · open_regular_file() (episode 7)" code={snippet(sf, 'const char *index =', 'int n = snprintf(full_path')} color={C.static} codeRef={build} fontSize={24} y={-310} />
      <CodePanel file="the attack" code={ATTACK} color={MUTED} codeRef={atk} fileRef={atkFile} fontSize={38} plain y={150} opacity={0} />
    </Node>,
  );
  yield* say(T, 'trav',
    chain(sMime().opacity(0, 0.5), sTrav().opacity(1, 0.5)),
    chain(waitFor(CUE.trav_snprintf), select(build, /snprintf\(full_path.*;/g)),
  );
  const atkPanel = atk().parent() as Rect;
  yield* say(T, 'trav_example',
    atkPanel.opacity(1, 0.5),
    chain(waitFor(0.3), select(atk, 'GET /../../etc/passwd HTTP/1.1'),
      waitFor(Math.max(0, CUE.ex_root - 0.8)), select(atk, /doc_root.*|url_path.*/g),
      waitFor(Math.max(0, CUE.ex_concat - CUE.ex_root - 0.5)), select(atk, /concatenated.*/g),
      waitFor(Math.max(0, CUE.ex_kernel - CUE.ex_concat - 0.5)), select(atk, /^\/srv\/www .*$/gm)),
  );
  yield* say(T, 'trav_encoded',
    atkFile().text('getting the dots to the server', 0.3),
    build().opacity(0.4, 0.4),
    chain(morph(atk, ENCODED), waitFor(0.4), select(atk, /curl.*\n.*/g),
      waitFor(Math.max(0, CUE.enc_pct - 1.7)), select(atk, /GET \/%2e.*\n.*\n.*/g)),
  );

  // ------------------------------------------------------ is_safe_path
  const sSafe = createRef<Node>();
  const safe = createRef<Code>();
  const caller = createRef<Code>();
  const side = createRef<Code>();
  const sideFile = createRef<Txt>();
  view.add(
    <Node ref={sSafe} opacity={0}>
      <Heading text="static_files_is_safe_path()" color={C.static} />
      <CodePanel file="src/static_files.c" code={snippet(sf, 'bool static_files_is_safe_path')} color={C.static} codeRef={safe} fontSize={26} offset={[-1, 0]} x={-880} y={20} />
      <CodePanel file="the caller · open_regular_file()" code={dedent(snippet(sf, 'if (!static_files_is_safe_path(url_path))', '    }'))} color={C.static} codeRef={caller} fontSize={24} offset={[-1, 0]} x={-880} y={410} opacity={0} />
      <CodePanel file="without the leading '/'" code={SLASH} color={MUTED} codeRef={side} fileRef={sideFile} fontSize={28} plain offset={[-1, 0]} x={350} y={40} opacity={0} />
    </Node>,
  );
  const callerPanel = caller().parent() as Rect;
  const sidePanel = side().parent() as Rect;
  yield* say(T, 'safe_code',
    chain(sTrav().opacity(0, 0.5), sSafe().opacity(1, 0.5)),
    chain(waitFor(CUE.code_caller), callerPanel.opacity(1, 0.4), select(caller, 'return HTTP_FORBIDDEN;')),
  );
  yield* say(T, 'safe_slash',
    callerPanel.opacity(0, 0.4),
    select(safe, "url_path[0] != '/'"),
    chain(waitFor(CUE.slash_ex), sidePanel.opacity(1, 0.4)),
  );
  yield* say(T, 'safe_backslash',
    select(safe, "strchr(url_path, '\\\\') != NULL"),
    chain(sideFile().text('a backslash path', 0.3), morph(side, BACKSLASH)),
  );
  yield* say(T, 'safe_loop',
    sidePanel.opacity(0, 0.4),
    chain(waitFor(CUE.loop_for), select(safe, /for \(const char \*p.*\{/g),
      waitFor(Math.max(0, CUE.loop_byte - CUE.loop_for - 0.5)), select(safe, /if \(p\[1\] == '\.'\) \{\n.*return false;/g)),
  );

  // ------------------------------------------------------ walk the segments
  const sWalk = createRef<Node>();
  const loop = createRef<Code>();
  const firsts = createRefArray<Txt>();
  const chips = createRefArray<Rect>();
  const verdicts = createRefArray<Txt>();
  const chipIdx: number[][] = [];
  let k = 0;
  for (const segs of WALK) {
    chipIdx.push(segs.map(() => k++));
  }
  view.add(
    <Node ref={sWalk} opacity={0}>
      <Heading text="One check per segment" color={C.static} />
      <CodePanel file="src/static_files.c · static_files_is_safe_path()" code={snippet(sf, 'for (const char *p = url_path', 'return true;')} color={C.static} codeRef={loop} fontSize={30} y={-230} />
      <Rect layout direction="column" gap={36} offset={[-1, 0]} x={-760} y={250}>
        {WALK.map(segs => (
          <Rect layout gap={14} alignItems="center">
            {segs.map(seg => (
              <Rect ref={chips} layout padding={[12, 18]} radius={10} fill={PANEL} stroke={MUTED} lineWidth={3}>
                <Txt text="/" fill={MUTED} fontFamily={FONT_CODE} fontSize={46} />
                <Txt ref={firsts} text={seg[0]} fill={FG} fontFamily={FONT_CODE} fontSize={46} fontWeight={700} />
                <Txt text={seg.slice(1)} fill={FG} fontFamily={FONT_CODE} fontSize={46} />
              </Rect>
            ))}
            <Txt ref={verdicts} text="" fontFamily={FONT_UI} fontSize={42} fontWeight={700} marginLeft={30} />
          </Rect>
        ))}
      </Rect>
    </Node>,
  );
  // Evaluate row r: light each segment's first byte green or red; stop at the first dot.
  function* walkRow(r: number): ThreadGenerator {
    const segs = WALK[r];
    for (let s = 0; s < segs.length; s++) {
      const i = chipIdx[r][s];
      const bad = segs[s][0] === '.';
      yield* all(chips[i].stroke(bad ? FAIL : PASS, 0.3), firsts[i].fill(bad ? FAIL : PASS, 0.3));
      if (bad) {
        verdicts[r].fill(FAIL);
        yield* all(
          verdicts[r].text('false: rejected', 0.3),
          ...chipIdx[r].slice(s + 1).map(j => chips[j].opacity(0.35, 0.3)),
        );
        return;
      }
      yield* waitFor(0.25);
    }
    verdicts[r].fill(PASS);
    yield* verdicts[r].text('true: passes', 0.3);
  }
  yield* say(T, 'safe_walk',
    chain(sSafe().opacity(0, 0.5), sWalk().opacity(1, 0.5)),
    chain(waitFor(0.6), select(loop, /if \(p\[1\] == '\.'\) \{/g)),
    chain(waitFor(CUE.walk_1), walkRow(0), waitFor(Math.max(0, CUE.walk_2 - CUE.walk_1 - 1.4)), walkRow(1), waitFor(Math.max(0, CUE.walk_3 - CUE.walk_2 - 1.5)), walkRow(2)),
  );

  // ---------------------------------------------- per segment vs substring
  const sCmp = createRef<Node>();
  const cmp = createRef<Code>();
  view.add(
    <Node ref={sCmp} opacity={0}>
      <Heading text="Per segment, not a substring search" color={C.static} />
      <CodePanel file="substring search vs. the segment rule" code={COMPARE} color={C.static} codeRef={cmp} fontSize={36} plain y={20} />
    </Node>,
  );
  yield* say(T, 'safe_segment',
    chain(sWalk().opacity(0, 0.5), sCmp().opacity(1, 0.5)),
    chain(waitFor(CUE.seg_fp), select(cmp, /^\/notes.*$/gm), waitFor(Math.max(0, CUE.seg_fn - CUE.seg_fp - 0.5)), select(cmp, /^\/(a\/\.\/b|\.env|\.git).*$/gm)),
  );
  yield* say(T, 'safe_dotfiles',
    select(cmp, /^\/a\/\.\/b.*$/gm),
    chain(waitFor(CUE.dot_env), select(cmp, /^\/\.env.*$/gm), waitFor(Math.max(0, CUE.dot_git - CUE.dot_env - 0.5)), select(cmp, /^\/\.git.*$/gm),
      waitFor(Math.max(0, CUE.dot_rule - CUE.dot_git - 0.5)), select(cmp, /^\/(\.\.\/etc|a\/\.\/b|\.env|\.git).*$/gm)),
  );
  yield* say(T, 'safe_limit', select(cmp, /^\/\.well-known.*$/gm));

  // --------------------------------------------------- defence in depth
  const sDepth = createRef<Node>();
  const layers = createRefArray<Rect>();
  const links = createRefArray<Line>();
  const sym = createRef<Txt>();
  view.add(
    <Node ref={sDepth} opacity={0}>
      <Heading text="Two layers" color={C.static} />
      <Rect layout gap={90} alignItems="center" y={-60}>
        <Box ref={layers} label="static_files_is_safe_path()" sub="syntax only · this episode" color={C.static} fontSize={36} />
        <Box ref={layers} label="realpath() + is_within_root()" sub="resolved path · episode 7" color={C.static} fontSize={36} opacity={0} />
        <Box ref={layers} label="open()" sub="episode 7" color={MUTED} fontSize={36} opacity={0} />
      </Rect>
      <Txt ref={sym} text="symlink /srv/www/docs → /etc:  GET /docs/passwd  passes layer 1, stopped by layer 2" fill={MUTED} fontFamily={FONT_UI} fontSize={38} y={200} opacity={0} />
    </Node>,
  );
  const lpos = (i: number) => layers[i].position().addY(-60);
  for (let i = 0; i < 2; i++) {
    sDepth().add(<Arrow ref={links} from={() => lpos(i).addX(layers[i].width() / 2 + 8)} to={() => lpos(i + 1).addX(-layers[i + 1].width() / 2 - 8)} end={0} lineWidth={4} arrowSize={12} />);
  }
  yield* say(T, 'safe_depth',
    chain(sCmp().opacity(0, 0.5), sDepth().opacity(1, 0.5)),
    chain(waitFor(CUE.depth_sym), sym().opacity(1, 0.5),
      waitFor(Math.max(0, CUE.depth_layer - CUE.depth_sym - 0.5)), all(links[0].end(1, 0.4), layers[1].opacity(1, 0.4)), all(links[1].end(1, 0.4), layers[2].opacity(1, 0.4))),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={7} title="Next: opening files safely" color={C.static} opacity={0} />);
  yield* say(T, 'outro', all(sDepth().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
