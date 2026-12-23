const { withMainActivity } = require("expo/config-plugins");

const MARK = "FLAG_ACTIVITY_LAUNCHED_FROM_HISTORY";
const ANCHOR = /^([ \t]*)super\.onCreate\(null\)/m;

/**
 * Adds to Android's MainActivity.onCreate a check that a share is new. Android keeps the intent that started a task: after
 * it stops the app to free memory, opening it again hands over the same share, and the photos already added would come
 * back (a second garment and a second paid AI call). A restored or recent-apps start therefore begins as a plain start.
 *
 * @param source MainActivity.kt as Expo generates it
 * @returns the source with the check in front of super.onCreate, where expo-sharing reads the intent
 * @throws when the template has changed and there is nowhere to put it: a silent miss would bring the bug back
 */
function addFreshShareCheck(source) {
  if (source.includes(MARK)) return source;
  if (!ANCHOR.test(source)) throw new Error("withFreshShares: no super.onCreate(null) in MainActivity");
  return source.replace(
    ANCHOR,
    (line, pad) =>
      [
        "// A share that Android replays for an old task is not a new share (plugins/withFreshShares.js).",
        `val replayed = savedInstanceState != null || (intent.flags and android.content.Intent.${MARK}) != 0`,
        "if (replayed && (intent.action == android.content.Intent.ACTION_SEND || intent.action == android.content.Intent.ACTION_SEND_MULTIPLE)) {",
        "  intent = android.content.Intent(this, MainActivity::class.java).setAction(android.content.Intent.ACTION_MAIN)",
        "}",
      ]
        .map((text) => `${pad}${text}\n`)
        .join("") + line,
  );
}

module.exports = (config) =>
  withMainActivity(config, (mod) => {
    mod.modResults.contents = addFreshShareCheck(mod.modResults.contents);
    return mod;
  });
module.exports.addFreshShareCheck = addFreshShareCheck;
