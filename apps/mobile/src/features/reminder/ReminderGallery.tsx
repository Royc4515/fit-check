import { useState } from "react";
import { DEFAULT_TIME, type ReminderTime } from "./plan";
import { ReminderRows, type ReminderIssue } from "./ReminderRows";

const noop = () => {};

function Sample({ start, observes, issue }: { start: ReminderTime | null; observes: boolean; issue: ReminderIssue | null }) {
  const [time, setTime] = useState(start);
  return <ReminderRows time={time} observes={observes} issue={issue} onChange={setTime} onTurnOn={() => setTime(DEFAULT_TIME)} onResolve={noop} />;
}

/** The daily reminder's states for /design-system: the real row exists only on a phone, so this is where it is looked at. */
export function ReminderGallery() {
  return (
    <>
      <Sample start={DEFAULT_TIME} observes issue={null} />
      <Sample start={null} observes={false} issue={null} />
      <Sample start={null} observes issue="denied" />
      <Sample start={DEFAULT_TIME} observes issue="noCalendar" />
    </>
  );
}
