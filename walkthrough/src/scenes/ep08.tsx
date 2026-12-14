import {Code, makeScene2D, Node, Rect, Txt} from '@motion-canvas/2d';
import {all, chain, createRef, waitFor} from '@motion-canvas/core';
import response from '../../../src/http_response.c?raw';
import router from '../../../src/router.c?raw';
import server from '../../../src/server.c?raw';
import T from '../timings/ep08.json';
import {CodePanel, Heading, TitleCard} from '../lib/components';
import {say} from '../lib/say';
import {morph, select} from '../lib/code';
import {snippet} from '../lib/snippet';
import {BG, FONT_UI, MODULE_COLORS as C, MUTED} from '../lib/theme';

// General function-pointer syntax, illustrated (not code from the repo).
const FP_DECAY = `int add(int a, int b);

int (*op)(int, int)  = add;
int (*op2)(int, int) = &add;   /* the same pointer */`;

const FP_DECL = `int (*op)(int, int);   /* pointer to function returning int */
int *f(void);          /* function returning int *          */`;

const FP_CALL = `int (*op)(int, int) = add;

int a = op(2, 3);
int b = (*op)(2, 3);   /* equivalent */`;

const FP_TYPEDEF = `typedef int (*BinOp)(int, int);   /* pointer type  */
BinOp op = add;

typedef int BinFn(int, int);      /* function type */
BinFn *op2 = add;`;

const FP_TYPES = `int neg(int a);

BinOp op  = neg;           /* constraint violation: diagnosed */
BinOp op2 = (BinOp)neg;    /* compiles */
op2(2, 3);                 /* undefined behavior */`;

const FP_NULL = `BinOp op = NULL;

if (op != NULL) {
    op(2, 3);
}`;

export default makeScene2D(function* (view) {
  view.fill(BG);

  // ---------------------------------------------------------------- intro
  const title = createRef<Rect>();
  view.add(<TitleCard ref={title} ep={8} title="The router" color={C.router} opacity={0} />);
  yield* say(T, 'intro', title().opacity(1, 1));

  // ------------------------------------------------------ function pointers
  const sFp = createRef<Node>();
  const fp = createRef<Code>();
  const fpCap = createRef<Txt>();
  const real = createRef<Rect>();
  const realCode = createRef<Code>();
  view.add(
    <Node ref={sFp} opacity={0}>
      <Heading text="Function pointers" color={C.router} />
      <CodePanel file="illustration (not repo code)" code={FP_DECAY} color={MUTED} codeRef={fp} fontSize={36} y={-70} />
      <CodePanel ref={real} file="src/router.c" code={snippet(router, 'typedef HttpStatus (*RouteHandler)', 'typedef HttpStatus (*RouteHandler)')} color={C.router} codeRef={realCode} fontSize={30} y={270} opacity={0} />
      <Txt ref={fpCap} text="" fill={C.router} fontFamily={FONT_UI} fontSize={36} y={400} />
    </Node>,
  );
  yield* say(T, 'fp_decay',
    chain(title().opacity(0, 0.5), sFp().opacity(1, 0.5)),
    chain(waitFor(0.6), select(fp, /= add;/g), fpCap().text('a function name in an expression → a pointer to that function', 0.4)),
    chain(waitFor(8.0), select(fp, '&add')),
  );
  yield* say(T, 'fp_decl',
    fpCap().text('', 0.3),
    chain(morph(fp, FP_DECL), waitFor(0.4), select(fp, '(*op)(int, int)'),
      waitFor(4.3), select(fp, '(*op)'),
      waitFor(3.7), all(select(fp, 'int *f(void);'), fpCap().text('call ( ) binds tighter than *  →  int *f(void) returns int *', 0.4))),
  );
  yield* say(T, 'fp_call',
    fpCap().text('', 0.3),
    chain(morph(fp, FP_CALL), waitFor(0.4), select(fp, 'op(2, 3);'),
      waitFor(1.5), select(fp, '(*op)(2, 3);'),
      waitFor(6.6), fpCap().text('the call operator always takes a pointer to function', 0.4)),
  );
  yield* say(T, 'fp_typedef',
    fpCap().text('', 0.3),
    chain(morph(fp, FP_TYPEDEF), waitFor(0.4), select(fp, /^typedef int \(\*BinOp\).*$|^BinOp op = add;$/gm),
      waitFor(7.6), all(real().opacity(1, 0.4), select(realCode, '(*RouteHandler)')),
      waitFor(1.5), select(fp, /^typedef int BinFn.*$|^BinFn \*op2 = add;$/gm)),
  );
  yield* say(T, 'fp_types',
    real().opacity(0, 0.3),
    chain(morph(fp, FP_TYPES), waitFor(0.4), fpCap().text('the type includes the return type and every parameter type', 0.4),
      waitFor(3.3), select(fp, /^BinOp op  = neg;.*$/gm),
      waitFor(5.3), select(fp, /^BinOp op2 = \(BinOp\)neg;.*$|^op2\(2, 3\);.*$/gm)),
  );
  yield* say(T, 'fp_null',
    chain(morph(fp, FP_NULL), waitFor(0.4), select(fp, 'BinOp op = NULL;'),
      fpCap().text('calling a null function pointer: undefined behavior (in practice SIGSEGV)', 0.4),
      waitFor(4.4), select(fp, /if \(op != NULL\) \{[\s\S]*?\n\}/g)),
  );

  // ------------------------------------------------------------ route table
  const sTable = createRef<Node>();
  const table = createRef<Code>();
  const tableCap = createRef<Txt>();
  view.add(
    <Node ref={sTable} opacity={0}>
      <Heading text="The route table" color={C.router} />
      <CodePanel file="src/router.c" code={snippet(router, 'typedef HttpStatus (*RouteHandler)', '};')} color={C.router} codeRef={table} fontSize={28} y={0} />
      <Txt ref={tableCap} text="" fill={C.router} fontFamily={FONT_UI} fontSize={34} y={430} />
    </Node>,
  );
  yield* say(T, 'route_types',
    chain(sFp().opacity(0, 0.5), sTable().opacity(1, 0.5)),
    chain(waitFor(1), select(table, /^typedef HttpStatus.*$/gm),
      waitFor(7), select(table, /typedef struct \{[\s\S]*?\} Route;/g),
      waitFor(2), tableCap().text('no method field: the method rules are the same for every path', 0.4)),
  );
  yield* say(T, 'route_health',
    tableCap().text('', 0.3),
    select(table, 'http_send_text(client_fd, HTTP_OK, "ok\\n", send_body)'),
    chain(waitFor(7.4), select(table, '(void)'),
      waitFor(5.6), select(table, 'static HttpStatus handle_health')),
  );
  yield* say(T, 'route_table',
    select(table, /static const Route ROUTES\[\] = \{[\s\S]*?\};/g),
    chain(waitFor(3.4), select(table, /(?<=, )handle_health/g),
      waitFor(2.3), select(table, /^\/\* Add new endpoints.*$|^    \{"\/health", handle_health\},$/gm)),
  );
  yield* say(T, 'route_const',
    select(table, /\bconst Route\b/g),
    chain(waitFor(1.2), tableCap().text('assignment → compile error · read-only at run time → a stray write faults', 0.4)),
  );

  // --------------------------------------------------------- router_dispatch
  const sDisp = createRef<Node>();
  const disp = createRef<Code>();
  const dispFile = createRef<Txt>();
  const aside = createRef<Rect>();
  const asideCode = createRef<Code>();
  const asideFile = createRef<Txt>();
  view.add(
    <Node ref={sDisp} opacity={0}>
      <Heading text="Dispatching a request" color={C.router} />
      <CodePanel file="src/router.c · router_dispatch()" code={snippet(router, 'HttpStatus router_dispatch(int')} color={C.router} codeRef={disp} fileRef={dispFile} fontSize={26} y={-40} />
      <CodePanel ref={aside} file="src/http_response.c · http_send_head()" code={snippet(response, '/* RFC 9110: a 405', 'const char *allow')} color={C.response} codeRef={asideCode} fileRef={asideFile} fontSize={22} y={420} opacity={0} />
    </Node>,
  );
  yield* say(T, 'dispatch_method',
    chain(sTable().opacity(0, 0.5), sDisp().opacity(1, 0.5)),
    chain(waitFor(1), select(disp, /^    bool is_(get|head) = .*$/gm),
      waitFor(11), select(disp, /if \(!is_get && !is_head\) \{[\s\S]*?\n    \}/g)),
  );
  yield* say(T, 'dispatch_allow',
    aside().opacity(1, 0.4),
    chain(waitFor(2.4), select(asideCode, 'Allow: GET, HEAD\\r\\n'),
      waitFor(6.0), select(disp, 'HTTP_METHOD_NOT_ALLOWED, true')),
  );
  yield* say(T, 'dispatch_scan',
    aside().opacity(0, 0.3),
    chain(waitFor(1.5), select(disp, 'sizeof ROUTES / sizeof ROUTES[0]'),
      waitFor(9.0), select(disp, 'strcmp(req->path, ROUTES[i].path) == 0')),
  );
  yield* say(T, 'dispatch_linear', select(disp, /for \(size_t i[\s\S]*?\n    \}/g));
  yield* say(T, 'dispatch_call',
    select(disp, 'ROUTES[i].handler(client_fd, is_get)'),
    chain(waitFor(4.4), select(disp, /(?<=handler\(client_fd, )is_get/g),
      waitFor(1.0), select(disp, /^    bool is_get = .*$|(?<=handler\(client_fd, )is_get/gm)),
  );
  yield* say(T, 'dispatch_fallback', select(disp, /return static_files_serve\(.*\);/g));
  yield* say(T, 'dispatch_status',
    select(disp, /return [^;]*;/g),
    chain(waitFor(1.9),
      asideFile().text('src/server.c · handle_client()', 0.3),
      all(morph(asideCode, snippet(server, 'status = router_dispatch(', 'printf("%s %s -> %d')), aside().opacity(1, 0.4)),
      waitFor(0.4), select(asideCode, /printf\(.*\);/g),
      waitFor(0.2),
      dispFile().text('src/router.c · handle_health()', 0.3),
      morph(disp, snippet(router, 'static HttpStatus handle_health')),
      waitFor(0.4), select(disp, /\(void\)http_send_text|return HTTP_OK;/g)),
  );

  // ---------------------------------------------------------------- outro
  const outro = createRef<Rect>();
  view.add(<TitleCard ref={outro} ep={9} title="Next: sockets" color={C.server} opacity={0} />);
  yield* say(T, 'outro', all(sDisp().opacity(0, 0.6), outro().opacity(1, 0.8)));
  yield* waitFor(1);
});
