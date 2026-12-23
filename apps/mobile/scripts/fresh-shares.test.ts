import { createRequire } from "node:module";
import { describe, expect, it } from "vitest";

const { addFreshShareCheck } = createRequire(__filename)("../plugins/withFreshShares.js") as { addFreshShareCheck: (source: string) => string };
const activity = "  override fun onCreate(savedInstanceState: Bundle?) {\n    setTheme(R.style.AppTheme);\n    super.onCreate(null)\n  }\n";

describe("withFreshShares", () => {
  it("drops a replayed share before the activity starts, where expo-sharing reads it", () => {
    const out = addFreshShareCheck(activity);
    expect(out.indexOf("ACTION_MAIN")).toBeGreaterThan(-1);
    expect(out.indexOf("ACTION_MAIN")).toBeLessThan(out.indexOf("super.onCreate(null)"));
  });
  it("adds it once", () => expect(addFreshShareCheck(addFreshShareCheck(activity))).toBe(addFreshShareCheck(activity)));
  it("stops the build when the template changed", () => expect(() => addFreshShareCheck("class MainActivity")).toThrow(/super\.onCreate/));
});
