/**
 * app.json plus the one value that changes per build. `APP_BUILD_NUMBER` comes from the release workflow
 * (.github/workflows/app.yml); a local build has none and stays at 1.
 *
 * Failure mode: a value that is not a positive whole number stops the build instead of producing an app that no phone
 * would accept as an update.
 */
module.exports = ({ config }) => {
  const raw = process.env.APP_BUILD_NUMBER ?? "1";
  if (!/^[1-9]\d*$/.test(raw)) throw new Error(`APP_BUILD_NUMBER must be a positive whole number, got "${raw}"`);
  return {
    ...config,
    // don't touch / Android refuses to install an APK over one with a higher versionCode, so this only ever grows.
    android: { ...config.android, versionCode: Number(raw) },
    ios: { ...config.ios, buildNumber: raw },
  };
};
