import {Code, Line, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, createRefArray, waitFor} from '@motion-canvas/core';
import src from '../../../src/static_files.c?raw';
import narration from '../../narration/ep07.txt?raw';
import T from '../timings/ep07.json';
import {Arrow, Box, CodePanel, Heading, Label, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FG, FONT_CODE, FONT_UI, MODULE_COLORS as C, MUTED} from '../lib/theme';

const BAD = '#eb5757';
const GOOD = '#6fcf97';

// Seconds into segment `id` at which `phrase` is spoken (character-proportional estimate).
const SEGS: Record<string, string> = {};
for (const m of narration.matchAll(/^\[(\w+)\]\n([\s\S]*?)(?=\n\[|$(?![\s\S]))/gm)) SEGS[m[1]] = m[2].replace(/\n/g, ' ').trim();
function cue(id: string, phrase: string): number {
  const text = SEGS[id];
  const i = text?.indexOf(phrase) ?? -1;
  if (i < 0) throw new Error(`cue: "${phrase}" not in segment ${id}`);
  return Math.round((i / text.length) * (T as Record<string, {duration: number}>)[id].duration * 10) / 10;
}

// `count` lines of the repo file, starting at the line containing `anchor`.
function lines(source: string, anchor: string, count: number): string {
  const src = source.split('\n');
  const start = src.findIndex(l => l.includes(anchor));
  if (start < 0) throw new Error(`lines: anchor not found: "${anchor}"`);
  return src.slice(start, start + count).join('\n');
}

// One monospace row of the prefix diagram: label, matched prefix, the next character, the rest.
function PathRow({label, prefix, next, rest, nextRef, verdictRef, ...props}: {
  label: string; prefix: string; next: string; rest: string;
  nextRef?: ReturnType<typeof createRef<Txt>>; verdictRef?: ReturnType<typeof createRef<Txt>>;
} & Record<string, unknown>) {
  return (
    <Rect layout alignItems="center" gap={0} {...props}>
      <Txt text={label} fill={MUTED} fontFamily={FONT_UI} fontSize={30} width={200} />
      <Txt text={prefix} fill={FG} fontFamily={FONT_CODE} fontSize={40} />
      <Txt ref={nextRef} text={next} fill={FG} fontFamily={FONT_CODE} fontSize={40} />
      <Txt text={rest} fill={MUTED} fontFamily={FONT_CODE} fontSize={40} />
      <Txt ref={verdictRef} text="" fill={MUTED} fontFamily={FONT_UI} fontSize={30} marginLeft={50} />
    </Rect>
  );
}

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={7} title="Opening files safely" color={C.static} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ------------------------------------------------------------- symlinks
  const sLink = createRef<Node>();
  const lnkReq = createRef<Txt>();
  const lnkPass = createRef<Txt>();
  const lnkArrow = createRef<Line>();
  const lnkEtc = createRef<Rect>();
  const lnkOut = createRef<Txt>();
  view.add(
    <Node ref={sLink} opacity={0}>
      <Heading text="A safe string can name an unsafe file" color={C.static} />
      <Txt ref={lnkReq} text="GET /docs/passwd" fill={FG} fontFamily={FONT_CODE} fontSize={44} y={-300} opacity={0} />
      <Txt ref={lnkPass} text="no segment starts with '.' → passes static_files_is_safe_path()" fill={GOOD} fontFamily={FONT_UI} fontSize={32} y={-230} opacity={0} />
      <Rect x={-380} y={90} width={760} height={420} radius={18} stroke={C.static} lineWidth={3} lineDash={[14, 10]} />
      <Label text="/srv/www  (document root)" color={C.static} fontSize={30} x={-380} y={-90} />
      <Box label="index.html" color={MUTED} fontSize={30} x={-560} y={140} />
      <Box label="docs → /etc" sub="symbolic link" color={C.static} fontSize={30} x={-200} y={140} />
      <Box ref={lnkEtc} label="/etc/passwd" sub="outside the root" color={BAD} fontSize={30} x={560} y={140} opacity={0} />
      <Arrow ref={lnkArrow} from={[-35, 140]} to={[410, 140]} color={BAD} end={0} />
      <Txt ref={lnkOut} text="only resolving the path against the file system reveals this" fill={BAD} fontFamily={FONT_UI} fontSize={32} y={400} opacity={0} />
    </Node>,
  );
  yield* say(T, 'symlink',
    chain(title().opacity(0, 0.5), sLink().opacity(1, 0.5)),
    chain(waitFor(cue('symlink', 'If the document')), lnkReq().opacity(1, 0.4),
      waitFor(cue('symlink', 'has no dot') - cue('symlink', 'If the document') - 0.4), lnkPass().opacity(1, 0.4),
      waitFor(cue('symlink', 'yet it names') - cue('symlink', 'has no dot') - 0.4), all(lnkArrow().end(1, 0.5), lnkEtc().opacity(1, 0.5), lnkOut().opacity(1, 0.5))),
  );

  // ------------------------------------------- open_regular_file: resolve
  const sOpen = createRef<Node>();
  const open = createRef<Code>();
  const enumRef = createRef<Code>();
  const enumPanel = createRef<Rect>();
  const rpCap = createRef<Txt>();
  view.add(
    <Node ref={sOpen} opacity={0}>
      <Heading text="open_regular_file(): build, resolve, free" color={C.static} />
      <CodePanel file="src/static_files.c · open_regular_file()" code={lines(src, 'static HttpStatus open_regular_file(', 21)} color={C.static} codeRef={open} fontSize={24} y={-30} />
      <CodePanel ref={enumPanel} file="src/static_files.c" code={snippet(src, 'enum { FS_PATH_MAX', 'enum { FS_PATH_MAX')} color={MUTED} codeRef={enumRef} fontSize={24} y={445} padding={[14, 28]} gap={8} opacity={0} />
      <Txt ref={rpCap} text="" fill={C.static} fontFamily={FONT_CODE} fontSize={32} y={455} />
    </Node>,
  );
  yield* say(T, 'build_path',
    chain(sLink().opacity(0, 0.5), sOpen().opacity(1, 0.5)),
    chain(waitFor(cue('build_path', 'reruns')), select(open, /if \(!static_files_is_safe_path.*\n.*return HTTP_FORBIDDEN;/g),
      waitFor(cue('build_path', 'A path ending') - cue('build_path', 'reruns') - 0.5), select(open, /const char \*index = .*/g),
      waitFor(cue('build_path', 'The pieces') - cue('build_path', 'A path ending') - 0.5),
      all(select(open, /char full_path\[FS_PATH_MAX\];|int n = snprintf.*/g), enumPanel().opacity(1, 0.4), select(enumRef, 'FS_PATH_MAX = 4096')),
      waitFor(cue('build_path', 'Truncation') - cue('build_path', 'The pieces') - 0.5), select(open, /if \(n < 0 .*\n.*return HTTP_URI_TOO_LONG;/g)),
  );
  yield* say(T, 'realpath',
    select(open, 'realpath(full_path, NULL)'),
    enumPanel().opacity(0, 0.3),
    chain(waitFor(cue('realpath', 'our example')), rpCap().text('realpath("/srv/www/docs/passwd", NULL)  →  "/etc/passwd"', 0.4),
      waitFor(cue('realpath', 'It fails') - cue('realpath', 'our example') - 0.4), select(open, /if \(resolved == NULL\) \{\n.*return status_from_errno\(errno\);/g)),
  );
  yield* say(T, 'realpath_heap',
    select(open, 'realpath(full_path, NULL); /* heap: must be freed */'),
    rpCap().text('NULL buffer  ⇒  malloc()ed result  ⇒  free() on every return path', 0.4),
  );
  yield* say(T, 'free_paths',
    rpCap().text('', 0.3),
    chain(morph(open, lines(src, 'char *resolved = realpath(', 15)), waitFor(0.3), select(open, /if \(resolved == NULL\) \{\n.*return status_from_errno\(errno\);/g),
      waitFor(Math.max(0, cue('free_paths', 'If the containment') - 1.9)), select(open, /free\(resolved\);\n\s*return HTTP_FORBIDDEN;/g),
      waitFor(cue('free_paths', 'Otherwise') - cue('free_paths', 'If the containment') - 0.5), select(open, /int fd = open\(.*\n.*\n\s*free\(resolved\);\n\s*if \(fd < 0\)/g)),
  );
  yield* say(T, 'errno_save', select(open, /int open_errno = errno;\n\s*free\(resolved\);|return status_from_errno\(open_errno\);/g));

  // ------------------------------------------------------- is_within_root
  const sRoot = createRef<Node>();
  const root = createRef<Code>();
  const rows = createRefArray<Rect>();
  const nextBad = createRef<Txt>();
  const nextGood = createRef<Txt>();
  const verdictBad = createRef<Txt>();
  const verdictGood = createRef<Txt>();
  view.add(
    <Node ref={sRoot} opacity={0}>
      <Heading text="is_within_root(): a path-component boundary" color={C.static} />
      <CodePanel file="src/static_files.c · is_within_root()" code={snippet(src, '/* Defence in depth')} color={C.static} codeRef={root} fontSize={26} y={-150} />
      <Rect layout direction="column" gap={26} offset={[-1, 0]} x={-800} y={340}>
        <PathRow ref={rows} label="doc_root" prefix="/srv/www" next="" rest="" opacity={0} />
        <PathRow ref={rows} label="resolved" prefix="/srv/www" next="-" rest="secret/key" nextRef={nextBad} verdictRef={verdictBad} opacity={0} />
        <PathRow ref={rows} label="resolved" prefix="/srv/www" next="/" rest="index.html" nextRef={nextGood} verdictRef={verdictGood} opacity={0} />
      </Rect>
    </Node>,
  );
  yield* say(T, 'within',
    chain(sOpen().opacity(0, 0.5), sRoot().opacity(1, 0.5)),
    select(root, 'static bool is_within_root(const char *doc_root, const char *resolved)'),
    chain(waitFor(cue('within', 'Both sides')), rows[0].opacity(1, 0.4)),
  );
  yield* say(T, 'prefix_bug',
    select(root, /if \(strncmp.*\n.*return false;\n\s*\}/g),
    chain(waitFor(cue('prefix_bug', 'the resolved path')), rows[1].opacity(1, 0.4),
      waitFor(cue('prefix_bug', 'and would be') - cue('prefix_bug', 'the resolved path') - 0.4), all(verdictBad().fill(BAD, 0), verdictBad().text('strncmp() alone: match → accepted ✗', 0.4))),
  );
  yield* say(T, 'prefix_fix',
    select(root, "return resolved[root_len] == '/' || resolved[root_len] == '\\0';"),
    chain(waitFor(cue('prefix_fix', 'It must be')), all(rows[2].opacity(1, 0.4), nextGood().fill(GOOD, 0.4), verdictGood().fill(GOOD, 0), verdictGood().text("resolved[8] == '/'  →  true", 0.4)),
      waitFor(cue('prefix_fix', 'A dash') - cue('prefix_fix', 'It must be') - 0.4), all(nextBad().fill(BAD, 0.4), verdictBad().text("resolved[8] == '-'  →  false  →  403 Forbidden", 0.4))),
  );

  // ---------------------------------------------------- status_from_errno
  const sErr = createRef<Node>();
  const err = createRef<Code>();
  const maps = createRefArray<Txt>();
  const MAPS: [string, string][] = [
    ['ENOENT, ENOTDIR  →  HTTP 404 Not Found', 'ENOENT'],
    ['EACCES  →  HTTP 403 Forbidden', 'EACCES'],
    ['ENAMETOOLONG  →  HTTP 414 URI Too Long', 'ENAMETOOLONG'],
    ['anything else (e.g. ELOOP)  →  HTTP 500 Internal Server Error', 'default'],
  ];
  view.add(
    <Node ref={sErr} opacity={0}>
      <Heading text="status_from_errno(): errno → HTTP status" color={C.static} />
      <CodePanel file="src/static_files.c · status_from_errno()" code={snippet(src, 'static HttpStatus status_from_errno(')} color={C.static} codeRef={err} fontSize={30} x={-470} y={30} />
      <Rect layout direction="column" gap={44} offset={[-1, 0]} x={20} y={30}>
        {MAPS.map(([t]) => <Txt ref={maps} text={t} fill={FG} fontFamily={FONT_UI} fontSize={30} opacity={0} />)}
      </Rect>
    </Node>,
  );
  yield* say(T, 'errno_map',
    chain(sRoot().opacity(0, 0.5), sErr().opacity(1, 0.5)),
    chain(waitFor(cue('errno_map', 'E NO ENT')), all(select(err, /case ENOENT:\n.*case ENOTDIR:\n.*return HTTP_NOT_FOUND;/g), maps[0].opacity(1, 0.4)),
      waitFor(cue('errno_map', 'E ACCESS') - cue('errno_map', 'E NO ENT') - 0.5), all(select(err, /case EACCES:\n.*/g), maps[1].opacity(1, 0.4)),
      waitFor(cue('errno_map', 'E NAME TOO') - cue('errno_map', 'E ACCESS') - 0.5), all(select(err, /case ENAMETOOLONG:\n.*/g), maps[2].opacity(1, 0.4)),
      waitFor(cue('errno_map', 'Anything else') - cue('errno_map', 'E NAME TOO') - 0.5), all(select(err, /default:\n.*/g), maps[3].opacity(1, 0.4))),
  );

  // ------------------------------------------------------------- TOCTOU
  const sRace = createRef<Node>();
  const steps = createRefArray<Rect>();
  const raceLine = createRef<Line>();
  const raceCap = createRef<Txt>();
  view.add(
    <Node ref={sRace} opacity={0}>
      <Heading text="TOCTOU: time of check to time of use" color={C.static} />
      <Label text="a path-based check (not this code): two separate name lookups" color={MUTED} fontSize={32} y={-280} />
      <Arrow ref={raceLine} from={[-820, 0]} to={[820, 0]} end={0} />
      <Label text="time" color={MUTED} fontSize={26} x={800} y={-34} />
      <Box ref={steps} label="stat(path)" sub="check: a regular file ✓" color={C.static} fontSize={32} x={-560} y={-110} opacity={0} />
      <Box ref={steps} label="name replaced" sub="by a symlink or a FIFO" color={BAD} fontSize={32} x={0} y={120} opacity={0} />
      <Box ref={steps} label="open(path)" sub="use: a different file ✗" color={C.static} fontSize={32} x={560} y={-110} opacity={0} />
      <Txt ref={raceCap} text="the check describes one file; the read touches another" fill={BAD} fontFamily={FONT_UI} fontSize={34} y={330} opacity={0} />
    </Node>,
  );
  yield* say(T, 'toctou',
    chain(sErr().opacity(0, 0.5), sRace().opacity(1, 0.5), raceLine().end(1, 0.6)),
    chain(waitFor(cue('toctou', 'calls stat')), steps[0].opacity(1, 0.4),
      waitFor(cue('toctou', 'then opens') - cue('toctou', 'calls stat') - 0.4), steps[2].opacity(1, 0.4),
      waitFor(cue('toctou', 'In between') - cue('toctou', 'then opens') - 0.4), steps[1].opacity(1, 0.4),
      waitFor(cue('toctou', 'and the check') - cue('toctou', 'In between') - 0.4), raceCap().opacity(1, 0.4)),
  );

  // --------------------------------------------- open, then fstat the fd
  const sFd = createRef<Node>();
  const fd = createRef<Code>();
  view.add(
    <Node ref={sFd} opacity={0}>
      <Heading text="Open first, then fstat() the descriptor" color={C.static} />
      <CodePanel file="src/static_files.c · open_regular_file()" code={snippet(src, 'int fd = open(resolved', 'return HTTP_OK;')} color={C.static} codeRef={fd} fontSize={24} y={40} />
    </Node>,
  );
  yield* say(T, 'toctou_fix',
    chain(sRace().opacity(0, 0.5), sFd().opacity(1, 0.5)),
    chain(waitFor(cue('toctou_fix', 'opens first')), select(fd, 'open(resolved, O_RDONLY | O_CLOEXEC)'),
      waitFor(cue('toctou_fix', 'then calls') - cue('toctou_fix', 'opens first') - 0.5), select(fd, /\/\* fstat the descriptor.*\n.*\*\/|fstat\(fd, &st\)/g),
      waitFor(cue('toctou_fix', 'Close on exec') - cue('toctou_fix', 'then calls') - 0.5), select(fd, 'O_CLOEXEC')),
  );
  yield* say(T, 's_isreg',
    select(fd, '!S_ISREG(st.st_mode)'),
    chain(waitFor(cue('s_isreg', 'A directory')), select(fd, /\/\* ponytail:.*|S_ISDIR\(st\.st_mode\) \? HTTP_NOT_FOUND/g),
      waitFor(cue('s_isreg', 'Anything else') - cue('s_isreg', 'A directory') - 0.5), select(fd, ': HTTP_FORBIDDEN;'),
      waitFor(cue('s_isreg', 'Each early') - cue('s_isreg', 'Anything else') - 0.5), select(fd, /^\s*close\(fd\);/gm)),
  );
  yield* say(T, 'size', select(fd, /file->size = \(long long\)st\.st_size;|fstat\(fd, &st\)/g));

  // --------------------------------------------------------------- limits
  const sLim = createRef<Node>();
  const lims = createRefArray<Rect>();
  const limFoot = createRef<Txt>();
  const LIMITS: [string, string][] = [
    ['Containment is still checked by path', 'between realpath() and open(), a directory component can be swapped for a symlink\nfix (not in this code): openat() with O_NOFOLLOW per component, or Linux openat2() with RESOLVE_BENEATH'],
    ['open() runs before the S_ISREG check', 'opening a FIFO blocks until a writer appears → the iterative server stalls'],
  ];
  view.add(
    <Node ref={sLim} opacity={0}>
      <Heading text="Known limits" color={C.static} />
      <Rect layout direction="column" gap={60} offset={[-1, 0]} x={-800} y={-20}>
        {LIMITS.map(([what, why]) => (
          <Rect ref={lims} layout direction="column" gap={12} opacity={0}>
            <Txt text={what} fill={FG} fontFamily={FONT_UI} fontSize={46} fontWeight={600} />
            <Txt text={why} fill={MUTED} fontFamily={FONT_UI} fontSize={30} lineHeight={46} />
          </Rect>
        ))}
      </Rect>
      <Txt ref={limFoot} text="both require write access inside the document root" fill={C.static} fontFamily={FONT_UI} fontSize={34} y={380} opacity={0} />
    </Node>,
  );
  yield* say(T, 'limits',
    chain(sFd().opacity(0, 0.5), sLim().opacity(1, 0.5)),
    chain(waitFor(cue('limits', 'The containment')), lims[0].opacity(1, 0.4),
      waitFor(cue('limits', 'And open runs') - cue('limits', 'The containment') - 0.4), lims[1].opacity(1, 0.4),
      waitFor(cue('limits', 'Both need') - cue('limits', 'And open runs') - 0.4), limFoot().opacity(1, 0.4)),
  );

  // ---------------------------------------------------------------- copy_fd
  const sCopy = createRef<Node>();
  const copy = createRef<Code>();
  const cEnum = createRef<Code>();
  view.add(
    <Node ref={sCopy} opacity={0}>
      <Heading text="copy_fd(): constant memory streaming" color={C.static} />
      <CodePanel file="src/static_files.c · copy_fd()" code={snippet(src, 'static int copy_fd(')} color={C.static} codeRef={copy} fontSize={26} x={-450} y={40} />
      <CodePanel file="src/static_files.c" code={snippet(src, 'enum { FS_PATH_MAX', 'enum { FS_PATH_MAX')} color={MUTED} codeRef={cEnum} fontSize={22} x={480} y={-250} />
    </Node>,
  );
  yield* say(T, 'copy',
    chain(sLim().opacity(0, 0.5), sCopy().opacity(1, 0.5)),
    select(copy, 'char buf[COPY_BUFFER_SIZE];'), select(cEnum, 'COPY_BUFFER_SIZE = 16384'),
    chain(waitFor(cue('copy', 'read up to')), select(copy, /ssize_t n = read\(in_fd, buf, sizeof buf\);|write_all\(out_fd, buf, \(size_t\)n\)/g),
      waitFor(cue('copy', 'A short read') - cue('copy', 'read up to') - 0.5), select(copy, '(size_t)n')),
  );
  yield* say(T, 'copy_err',
    select(copy, /if \(n == 0\) \{\n.*return 0;/g),
    chain(waitFor(cue('copy_err', 'Minus one with')), select(copy, /if \(errno == EINTR\) \{\n.*continue;/g),
      waitFor(cue('copy_err', 'Any other') - cue('copy_err', 'Minus one with') - 0.5), select(copy, /^\s*return -1;/gm),
      waitFor(cue('copy_err', 'It copies until') - cue('copy_err', 'Any other') - 0.5), select(copy, /for \(;;\)|if \(n == 0\)/g)),
  );

  // ------------------------------------------------------- static_files_serve
  const sServe = createRef<Node>();
  const serve = createRef<Code>();
  view.add(
    <Node ref={sServe} opacity={0}>
      <Heading text="static_files_serve(): GET and HEAD" color={C.static} />
      <CodePanel file="src/static_files.c · static_files_serve()" code={snippet(src, 'HttpStatus static_files_serve(')} color={C.static} codeRef={serve} fontSize={26} y={40} />
    </Node>,
  );
  yield* say(T, 'serve',
    chain(sCopy().opacity(0, 0.5), sServe().opacity(1, 0.5)),
    chain(waitFor(cue('serve', 'If opening')), select(serve, 'open_regular_file(doc_root, url_path, &file)'),
      waitFor(cue('serve', 'it sends') - cue('serve', 'If opening') - 0.5), select(serve, '(void)http_send_error(client_fd, status, send_body);'),
      waitFor(cue('serve', 'and returns') - cue('serve', 'it sends') - 0.5), select(serve, 'return status;')),
  );
  yield* say(T, 'serve_head',
    select(serve, 'http_send_head(client_fd, HTTP_OK, file.mime_type, file.size)'),
    chain(waitFor(cue('serve_head', 'Only if')), select(serve, '== 0 && send_body'),
      waitFor(cue('serve_head', 'So HEAD') - cue('serve_head', 'Only if') - 0.5), select(serve, /file\.size|send_body\) \{\n.*copy_fd.*/g),
      waitFor(cue('serve_head', "The copy's") - cue('serve_head', 'So HEAD') - 0.5), select(serve, /\/\* Send failures.*|\(void\)copy_fd\(client_fd, file\.fd\);/g),
      waitFor(cue('serve_head', 'Then the descriptor') - cue('serve_head', "The copy's") - 0.5), select(serve, /close\(file\.fd\);\n\s*return HTTP_OK;/g)),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={8} title="Next: the router" color={C.router} opacity={0} />);
  yield* say(T, 'outro', all(sServe().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
