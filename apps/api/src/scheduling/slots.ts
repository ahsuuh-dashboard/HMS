const slotMs = 15 * 60_000;
const dayMs = 86_400_000;
const weekdays = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"];
type Rule = { weekday: number; startMinute: number; endMinute: number };

export function slotsFor(startsAt: Date, duration: number) {
  return Array.from(
    { length: duration / 15 },
    (_, index) => new Date(startsAt.getTime() + index * slotMs),
  );
}

export function scheduleCheck(timeZone: string, rules: readonly Rule[]) {
  const formatter = new Intl.DateTimeFormat("en", {
    timeZone,
    weekday: "short",
    hour: "2-digit",
    minute: "2-digit",
    hourCycle: "h23",
  });
  return (date: Date) => {
    const parts = formatter.formatToParts(date);
    const weekday = weekdays.indexOf(
      parts.find(({ type }) => type === "weekday")?.value ?? "",
    );
    const minute =
      Number(parts.find(({ type }) => type === "hour")?.value) * 60 +
      Number(parts.find(({ type }) => type === "minute")?.value);
    return rules.some(
      (rule) =>
        rule.weekday === weekday &&
        rule.startMinute <= minute &&
        minute + 15 <= rule.endMinute,
    );
  };
}

export function utcDay(date: string) {
  const start = new Date(date + "T00:00:00.000Z");
  return { start, end: new Date(start.getTime() + dayMs) };
}
export function isSlotAligned(date: Date) {
  return date.getTime() % slotMs === 0;
}
