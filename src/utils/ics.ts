export interface InterviewIcsInput {
  id: string;
  jobTitle: string;
  round: string;
  scheduledDate: string; // YYYY-MM-DD
  scheduledTime: string; // e.g. "11:00 AM IST" or "14:30"
  durationMinutes?: number;
  mode?: string;
  meetingLink?: string;
  attendeeSummary?: string;
}

function escapeIcsText(value: string): string {
  return value
    .replace(/\\/g, '\\\\')
    .replace(/\r?\n/g, '\\n')
    .replace(/,/g, '\\,')
    .replace(/;/g, '\\;');
}

function parseStartUtc(dateStr: string, timeStr: string): Date {
  const [y, m, d] = dateStr.split('-').map((n) => parseInt(n, 10));
  const year = Number.isFinite(y) ? y : new Date().getUTCFullYear();
  const month = Number.isFinite(m) ? m - 1 : 0;
  const day = Number.isFinite(d) ? d : 1;

  let hour = 10;
  let minute = 0;
  const match12 = /(\d{1,2}):(\d{2})\s*(AM|PM)/i.exec(timeStr);
  const match24 = /(\d{1,2}):(\d{2})/.exec(timeStr);
  if (match12) {
    hour = parseInt(match12[1], 10) % 12;
    if (match12[3].toUpperCase() === 'PM') hour += 12;
    minute = parseInt(match12[2], 10);
  } else if (match24) {
    hour = parseInt(match24[1], 10);
    minute = parseInt(match24[2], 10);
  }

  // Interpret explicit IST labels as UTC+05:30; otherwise treat as UTC
  const isIst = /\bIST\b/i.test(timeStr);
  const utcMs = Date.UTC(year, month, day, hour, minute, 0) - (isIst ? 5.5 * 3600_000 : 0);
  return new Date(utcMs);
}

function formatIcsDateUtc(dt: Date): string {
  const p = (n: number) => String(n).padStart(2, '0');
  return `${dt.getUTCFullYear()}${p(dt.getUTCMonth() + 1)}${p(dt.getUTCDate())}T${p(dt.getUTCHours())}${p(dt.getUTCMinutes())}${p(dt.getUTCSeconds())}Z`;
}

/** Builds an RFC 5545 compliant .ics calendar invite string for a scheduled interview. */
export function buildInterviewIcs(input: InterviewIcsInput): string {
  const start = parseStartUtc(input.scheduledDate, input.scheduledTime);
  const durationMin = Math.max(15, Math.min(240, input.durationMinutes || 60));
  const end = new Date(start.getTime() + durationMin * 60_000);
  const now = new Date();
  const safeUid = `${input.id.replace(/[^a-zA-Z0-9_-]/g, '')}@nakshatara.ai`;

  const descriptionParts = [
    `Interview Round: ${input.round}`,
    `Role: ${input.jobTitle}`,
    input.mode ? `Mode: ${input.mode}` : null,
    input.attendeeSummary ? `Participants: ${input.attendeeSummary}` : null,
    input.meetingLink ? `Meeting Link: ${input.meetingLink}` : null,
    'Scheduled via NAKSHATARA AI Recruitment Platform.',
  ].filter(Boolean) as string[];

  const lines = [
    'BEGIN:VCALENDAR',
    'VERSION:2.0',
    'PRODID:-//NAKSHATARA AI//Interview Scheduler//EN',
    'CALSCALE:GREGORIAN',
    'METHOD:PUBLISH',
    'BEGIN:VEVENT',
    `UID:${safeUid}`,
    `DTSTAMP:${formatIcsDateUtc(now)}`,
    `DTSTART:${formatIcsDateUtc(start)}`,
    `DTEND:${formatIcsDateUtc(end)}`,
    `SUMMARY:${escapeIcsText(`Interview: ${input.jobTitle} (${input.round})`)}`,
    `DESCRIPTION:${escapeIcsText(descriptionParts.join('\n'))}`,
    input.meetingLink ? `LOCATION:${escapeIcsText(input.meetingLink)}` : `LOCATION:${escapeIcsText(input.mode || 'Video Call')}`,
    'STATUS:CONFIRMED',
    'END:VEVENT',
    'END:VCALENDAR',
  ];

  return `${lines.join('\r\n')}\r\n`;
}

export function downloadInterviewIcs(input: InterviewIcsInput): void {
  const ics = buildInterviewIcs(input);
  const blob = new Blob([ics], { type: 'text/calendar;charset=utf-8' });
  const url = URL.createObjectURL(blob);
  const safeName = `interview-${input.jobTitle.toLowerCase().replace(/[^a-z0-9]+/g, '-').slice(0, 32)}-${input.scheduledDate}.ics`;
  const a = document.createElement('a');
  a.href = url;
  a.download = safeName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  window.setTimeout(() => URL.revokeObjectURL(url), 1200);
}
