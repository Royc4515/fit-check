import path from "node:path";
import ts from "typescript";
import { describe, expect, it } from "vitest";

/**
 * Every function of ours that an animation calls on the UI thread must be a worklet itself. The website has one thread
 * and never notices a missing "worklet" line; a phone closes the app. TypeScript, ESLint and the browser checks all
 * passed while the first Android build closed on its first screen (2026-12-23), so this reads the code for it.
 *
 * Reach: calls by name, followed through imports with the type checker. A function passed around as a value, or called
 * as a property, is not followed.
 */
const ROOT = path.resolve(__dirname, "..");

/** Calls whose function arguments Reanimated's Babel plugin turns into worklets. */
const WORKLET_HOOKS = /^(useAnimatedStyle|useDerivedValue|useAnimatedReaction|useAnimatedProps|useAnimatedScrollHandler|useFrameCallback|runOnUI|scheduleOnUI|with(Timing|Spring|Decay|Delay|Sequence))$/;
/** The chained gesture API's callbacks. */
const GESTURE_CALLBACK = /^on(Start|Update|End|Begin|Finalize|Change|Activate|Deactivate|Touches(Down|Move|Up))$/;
/** Their first argument runs back on the JS thread, so only the others are read on the UI thread. */
const TO_JS = /^(runOnJS|scheduleOnRN)$/;

type Fn = ts.ArrowFunction | ts.FunctionExpression | ts.FunctionDeclaration | ts.MethodDeclaration;
const isFn = (n: ts.Node | undefined): n is Fn =>
  n !== undefined && (ts.isArrowFunction(n) || ts.isFunctionExpression(n) || ts.isFunctionDeclaration(n) || ts.isMethodDeclaration(n));

const saysWorklet = (f: Fn): boolean => {
  const first = f.body && ts.isBlock(f.body) ? f.body.statements[0] : undefined;
  return first !== undefined && ts.isExpressionStatement(first) && ts.isStringLiteral(first.expression) && first.expression.text === "worklet";
};

const calledName = (call: ts.CallExpression): string =>
  ts.isIdentifier(call.expression) ? call.expression.text : ts.isPropertyAccessExpression(call.expression) ? call.expression.name.text : "";

/** The worklets of the given files, and the calls in them to our own functions that are not worklets. */
function check(program: ts.Program, ours: (file: ts.SourceFile) => boolean): { worklets: number; missing: string[] } {
  const checker = program.getTypeChecker();
  const worklets = new Set<Fn>();
  const collect = (n: ts.Node): void => {
    if (isFn(n) && saysWorklet(n)) worklets.add(n);
    if (ts.isCallExpression(n)) {
      const name = calledName(n);
      if (WORKLET_HOOKS.test(name) || (ts.isPropertyAccessExpression(n.expression) && GESTURE_CALLBACK.test(name))) {
        for (const arg of n.arguments) {
          if (isFn(arg)) worklets.add(arg);
          if (!ts.isObjectLiteralExpression(arg)) continue;
          for (const p of arg.properties) {
            if (isFn(p)) worklets.add(p);
            if (ts.isPropertyAssignment(p) && isFn(p.initializer)) worklets.add(p.initializer);
          }
        }
      }
    }
    ts.forEachChild(n, collect);
  };
  const files = program.getSourceFiles().filter(ours);
  files.forEach(collect);

  const missing = new Set<string>();
  const scan = (n: ts.Node, worklet: Fn): void => {
    if (ts.isCallExpression(n)) {
      if (TO_JS.test(calledName(n))) {
        n.arguments.slice(1).forEach((a) => scan(a, worklet));
        return;
      }
      if (ts.isIdentifier(n.expression)) {
        let symbol = checker.getSymbolAtLocation(n.expression);
        if (symbol && symbol.flags & ts.SymbolFlags.Alias) symbol = checker.getAliasedSymbol(symbol);
        const declared = symbol?.declarations?.[0];
        if (declared && ours(declared.getSourceFile())) {
          const target = isFn(declared) ? declared : ts.isVariableDeclaration(declared) ? declared.initializer : undefined;
          const local = declared.getSourceFile() === worklet.getSourceFile() && declared.pos >= worklet.pos && declared.end <= worklet.end;
          // A value that is not a plain function (Easing.bezierFn's result) is the library's worklet, not ours to mark.
          if (!local && isFn(target) && !worklets.has(target)) {
            const file = n.getSourceFile();
            missing.add(`${path.relative(ROOT, file.fileName)}:${file.getLineAndCharacterOfPosition(n.getStart()).line + 1} calls ${n.expression.text}`);
          }
        }
      }
    }
    ts.forEachChild(n, (c) => scan(c, worklet));
  };
  worklets.forEach((w) => w.body && scan(w.body, w));
  return { worklets: worklets.size, missing: [...missing].sort() };
}

function program(files: string[], options: ts.CompilerOptions): ts.Program {
  return ts.createProgram(files, { ...options, noEmit: true });
}

describe("functions called on the UI thread", () => {
  it("are all worklets", () => {
    const { config } = ts.readConfigFile(path.join(ROOT, "tsconfig.json"), ts.sys.readFile);
    const parsed = ts.parseJsonConfigFileContent(config, ts.sys, ROOT);
    const files = parsed.fileNames.filter((f) => !/\.test\.tsx?$/.test(f));
    const found = check(program(files, parsed.options), (f) => f.fileName.startsWith(`${ROOT}/src/`) && !f.isDeclarationFile);
    // Guards the check itself: a renamed API would leave nothing to look at and pass.
    expect(found.worklets).toBeGreaterThan(40);
    expect(found.missing).toEqual([]);
  }, 60_000);

  it("are reported when the line is missing", () => {
    const file = path.join(ROOT, "scripts/__fixtures__/missing-worklet.ts");
    const found = check(program([file], { target: ts.ScriptTarget.ES2022 }), (f) => f.fileName === file);
    expect(found.missing).toEqual(["scripts/__fixtures__/missing-worklet.ts:12 calls plain"]);
  });
});
