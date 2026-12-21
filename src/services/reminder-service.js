const DAY_MS = 86_400_000;

function pad(value) {
  return String(value).padStart(2, "0");
}

export function dailyIcsDate(now) {
  const tomorrow = new Date(Math.max(0, Math.floor(now)) + DAY_MS);
  return `${tomorrow.getUTCFullYear()}${pad(tomorrow.getUTCMonth() + 1)}${pad(tomorrow.getUTCDate())}`;
}

export function buildIcs({ seedKey = "0000", now = 0 } = {}) {
  const lines = [
    "BEGIN:VCALENDAR",
    "VERSION:2.0",
    "PRODID:-//Tap Dance//Daily Run//EN",
    "BEGIN:VEVENT",
    `UID:tap-dance-${dailyIcsDate(now)}-${seedKey}@tapdance.local`,
    `DTSTART;VALUE=DATE:${dailyIcsDate(now)}`,
    `SUMMARY:Tap Dance - Run ${seedKey}`,
    "DESCRIPTION:Tap the pulse. Bank before three.",
    "RRULE:FREQ=DAILY",
    "END:VEVENT",
    "END:VCALENDAR",
  ];
  return `${lines.join("\r\n")}\r\n`;
}

export function downloadReminderFile({ seedKey, now = Date.now() } = {}) {
  if (typeof document === "undefined" || typeof URL.createObjectURL !== "function") return false;
  try {
    const blob = new Blob([buildIcs({ seedKey, now })], { type: "text/calendar;charset=utf-8" });
    const url = URL.createObjectURL(blob);
    const link = document.createElement("a");
    link.href = url;
    link.download = `tap-dance-${seedKey}.ics`;
    link.hidden = true;
    document.body.append(link);
    link.click();
    link.remove();
    window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    return true;
  } catch {
    return false;
  }
}
