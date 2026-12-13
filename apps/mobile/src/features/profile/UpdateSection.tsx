import { useTranslation } from "react-i18next";
import { Text, View } from "react-native";
import { Button, Meta, Segmented, StatusLine } from "../../components/ui";
import { applyUpdate, checkNow, currentBuild, setAutoUpdate, useUpdateState } from "../update/updateController";
import { shortId } from "../update/version";

/**
 * The id stays LTR inside Hebrew text (DESIGN.md section 2). Not the date: in Hebrew it is a Hebrew phrase
 * ("13 בדצמ׳ 2026, 9:30"), and forcing it LTR scrambled its order.
 */
const ltr = (s: string) => `⁦${s}⁩`;

/** The build date in the active language, or null when there is none or it does not parse. */
function buildDate(builtAt: string | null, locale: string): string | null {
  if (builtAt === null) return null;
  const date = new Date(builtAt);
  if (Number.isNaN(date.getTime())) return null;
  return new Intl.DateTimeFormat(locale === "en" ? "en-GB" : "he-IL", { dateStyle: "medium", timeStyle: "short" }).format(date);
}

/**
 * Profile rows for web app updates (Roy, 2026-12-13): the running version, "check now" with its answer (up to date,
 * or a newer version with "update"), and automatic updates on or off for this device. Web only: renders nothing on
 * native and in a build without an id (dev), where there is nothing to compare.
 * Failure modes: a failed check says so with a retry; it never reloads by itself from here.
 */
export function UpdateSection() {
  const { t, i18n } = useTranslation();
  const update = useUpdateState();
  const build = currentBuild();
  if (update.status === "off" || build === null) return null;

  const date = buildDate(build.builtAt, i18n.language);
  const version = date
    ? t("profile.update.version", { id: ltr(shortId(build.id)), date })
    : t("profile.update.versionNoDate", { id: ltr(shortId(build.id)) });
  const checking = update.status === "checking";
  const check = () => void checkNow();

  return (
    <>
      <View className="border-b border-hairline py-3" style={{ gap: 8 }}>
        <Text className="font-body text-body text-ink">{t("profile.update.title")}</Text>
        <Meta style={{ textTransform: "none" }}>{version}</Meta>
        {update.status === "available" ? (
          <StatusLine variant="info" message={t("profile.update.available")} action={{ label: t("profile.update.apply"), onPress: applyUpdate }} />
        ) : update.status === "current" ? (
          <StatusLine variant="ok" message={t("profile.update.current")} />
        ) : update.status === "failed" ? (
          <StatusLine variant="error" message={t("profile.update.failed")} action={{ label: t("common.retry"), onPress: check }} />
        ) : null}
        {update.status !== "available" && update.status !== "failed" ? (
          <View className="items-start">
            <Button variant="outline" label={checking ? t("profile.update.checking") : t("profile.update.check")} onPress={check} disabled={checking} />
          </View>
        ) : null}
      </View>
      <View className="border-b border-hairline py-3" style={{ gap: 8 }}>
        <Text className="font-body text-body text-ink">{t("profile.update.auto")}</Text>
        <Segmented<"on" | "off">
          accessibilityLabel={t("profile.update.auto")}
          segments={[
            { key: "on", label: t("profile.update.autoOn") },
            { key: "off", label: t("profile.update.autoOff") },
          ]}
          value={update.auto ? "on" : "off"}
          onChange={(next) => setAutoUpdate(next === "on")}
        />
        <Meta style={{ textTransform: "none" }}>{t("profile.update.autoMeta")}</Meta>
      </View>
    </>
  );
}
