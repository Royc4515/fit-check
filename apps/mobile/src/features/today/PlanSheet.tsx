import { useState } from "react";
import { useTranslation } from "react-i18next";
import { View } from "react-native";
import { Button, Chip, Meta, Sheet, StatusLine, TextField } from "../../components/ui";
import { readPlan, type PlanWhat, type PlanWhen } from "./readPlan";

const WHATS: readonly PlanWhat[] = ["regular", "meeting", "date", "interview", "event"];
const TEXT_MAX = 80;

type Props = {
  open: boolean;
  onClose: () => void;
  /** The tab on screen: the choice before anything is written or picked. */
  current: PlanWhen;
  /** False when tomorrow cannot be planned here (it is Shabbat or a holiday). */
  tomorrow: boolean;
  /** What is already set for each answer: shown as the choice until the user says or picks something else. */
  standing: Readonly<Record<PlanWhen, PlanWhat>>;
  /** Today's date and the local time, for a day or a morning named in the text. */
  date: string;
  clock: string;
  /** `what` is null when the user neither wrote nor picked one: what is stored must then stay as it is. */
  onChoose: (when: PlanWhen, what: PlanWhat | null) => void;
};

/**
 * "What are you getting ready for?" (DESIGN.md "למה אתה מתכונן"): a free line, and under it what was understood from it
 * as chips, which are also the way to answer without writing. The text is read on the device (readPlan) and goes
 * nowhere: it may name a person. Writing again takes back a chip only where the new text says something about it.
 */
export function PlanSheet({ open, onClose, ...rest }: Props) {
  const { t } = useTranslation();
  return (
    <Sheet open={open} onClose={onClose} title={t("today.plan.title")}>
      <PlanForm {...rest} />
    </Sheet>
  );
}

/** Mounted with the sheet, so every opening starts empty. */
function PlanForm({ current, tomorrow, standing, date, clock, onChoose }: Omit<Props, "open" | "onClose">) {
  const { t } = useTranslation();
  const [text, setText] = useState("");
  const [picked, setPicked] = useState<{ when: PlanWhen | null; what: PlanWhat | null }>({ when: null, what: null });
  const read = readPlan(text, date, clock);
  const readWhen = read.when === "tomorrow" && !tomorrow ? "later" : read.when;
  const tooFar = picked.when === null && readWhen === "later";
  const when = picked.when ?? (readWhen === "later" ? null : (readWhen ?? current));
  const said = picked.what ?? read.what;
  const what = said ?? standing[when ?? current];
  const whens: readonly PlanWhen[] = tomorrow ? ["now", "evening", "tomorrow"] : ["now", "evening"];
  const change = (next: string) => {
    const now = readPlan(next, date, clock);
    setText(next);
    setPicked((p) => ({ when: now.when === read.when ? p.when : null, what: now.what === read.what ? p.what : null }));
  };
  const submit = () => {
    if (when) onChoose(when, said);
  };
  return (
    <View style={{ gap: 24 }}>
      <TextField label={t("today.plan.field")} value={text} onChangeText={change} maxLength={TEXT_MAX} placeholder={t("today.plan.placeholder")} onSubmit={submit} />
      <View>
        <Meta tone="text-ink-soft">{t("today.plan.when")}</Meta>
        <View className="mt-2 flex-row flex-wrap" style={{ gap: 8 }}>
          {whens.map((w) => (
            <Chip key={w} label={t(`today.plan.whenOption.${w}`)} selected={when === w} onPress={() => setPicked((p) => ({ ...p, when: w }))} />
          ))}
        </View>
        {tooFar ? (
          <View className="mt-2">
            <StatusLine variant="info" message={t(tomorrow ? "today.plan.tooFar" : "today.plan.tooFarTonight")} />
          </View>
        ) : null}
      </View>
      <View>
        <Meta tone="text-ink-soft">{t("today.plan.what")}</Meta>
        <View className="mt-2 flex-row flex-wrap" style={{ gap: 8 }}>
          {WHATS.map((w) => (
            <Chip key={w} label={t(`today.plan.whatOption.${w}`)} selected={what === w} onPress={() => setPicked((p) => ({ ...p, what: w }))} />
          ))}
        </View>
      </View>
      <Button variant="ink" label={t("today.plan.submit")} onPress={submit} disabled={when === null} fullWidth />
    </View>
  );
}
