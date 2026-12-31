// The routines as an iCalendar file (RFC 5545), made in the browser (routines.js, Download). Only names and times go in, never the
// request. What a repeating event can't say is left out, and the caller gets its name. No DOM.
import { lerHorario, rodaNoDia, somarDias } from './routines-day.mjs';
import { deslocamento } from './timezone.mjs';

const WEEKDAYS = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'];
const DAY = 864e5, MINUTE = 6e4;
// shortcut: daylight saving is written out for these years; after them only an app that knows the zone by its name follows it.
const ZONE_YEARS = 10;

const encoder = new TextEncoder();
// At most 75 bytes per line; the rest goes on in the next one, after a space.
function fold(line) {
  let out = '', size = 0;
  for (const c of line) {
    const n = encoder.encode(c).length;
    if (size + n > 75) { out += '\r\n '; size = 1; }
    out += c; size += n;
  }
  return out;
}
const escapeText = (text) => String(text).replace(/\s+/g, ' ').trim().replace(/[\\;,]/g, '\\$&');
const compact = (ms) => new Date(ms).toISOString().slice(0, 19).replace(/[-:]/g, '');
const pad = (n) => String(n).padStart(2, '0');
const offsetText = (ms) => { const m = Math.abs(ms) / MINUTE; return `${ms < 0 ? '-' : '+'}${pad(Math.floor(m / 60))}${pad(m % 60)}`; };

const observance = (kind, start, from, to) => [`BEGIN:${kind}`, `DTSTART:${start}`, `TZOFFSETFROM:${offsetText(from)}`, `TZOFFSETTO:${offsetText(to)}`, `END:${kind}`];
// The zone's clock changes from `now` on, found by reading the offset day by day.
export function zoneLines(zone, now) {
  const first = deslocamento(now, zone), lines = observance('STANDARD', '19700101T000000', first, first);
  for (let t = now, before = first; t < now + ZONE_YEARS * 366 * DAY; t += DAY) {
    const after = deslocamento(t + DAY, zone);
    if (after === before) continue;
    let low = Math.floor(t / MINUTE), high = Math.floor((t + DAY) / MINUTE);
    while (high - low > 1) { const middle = Math.floor((low + high) / 2); if (deslocamento(middle * MINUTE, zone) === before) low = middle; else high = middle; }
    lines.push(...observance(after > before ? 'DAYLIGHT' : 'STANDARD', compact(high * MINUTE + before), before, after));
    before = after;
  }
  return ['BEGIN:VTIMEZONE', `TZID:${zone}`, ...lines, 'END:VTIMEZONE'];
}

// How the routine repeats: '' for a one-time reminder, null when a repeating event can't say it.
function repetition(r, h) {
  if (!r.horario || h.intervalo) return null;
  if (h.data) return '';
  const [, , monthDay, month, weekday] = r.horario.split(' ');
  // Day of the month and weekday together mean "on either", and that is two rules.
  if (month !== '*' || (monthDay !== '*' && weekday !== '*')) return null;
  if (monthDay !== '*') return `RRULE:FREQ=MONTHLY;BYMONTHDAY=${h.diasDoMes.join(',')}`;
  return h.dias.size === 7 ? 'RRULE:FREQ=DAILY' : `RRULE:FREQ=WEEKLY;BYDAY=${[...h.dias].map((d) => WEEKDAYS[d]).join(',')}`;
}

// One event for each time of the day, from the next time it runs. The same routine keeps its UID, so importing again can update it.
function eventsOf(r, { zone, now, hoje, agoraMin }) {
  const h = lerHorario(r), rule = repetition(r, h);
  if (rule === null) return [];
  return h.horas.flatMap((x, i) => {
    let day = null;
    for (let n = x.min > agoraMin ? 0 : 1; n <= 366 && !day; n += 1) if (rodaNoDia(r, somarDias(hoje, n), h)) day = somarDias(hoje, n);
    if (!day) return [];
    return [[
      'BEGIN:VEVENT', `UID:${escapeText(r.id)}-${i}@revy-agents`, `DTSTAMP:${compact(now)}Z`,
      `DTSTART;TZID=${zone}:${day.replaceAll('-', '')}T${x.texto.replace(':', '')}00`, ...(rule ? [rule] : []),
      // A routine takes nobody's time: the hour stays free.
      `SUMMARY:${escapeText(r.nome)}`, 'TRANSP:TRANSPARENT', 'END:VEVENT',
    ]];
  });
}

/** `text` is the file, or null when no routine fits in it; `leftOut`, the names of the ones that are on and stayed out.
 * `hoje` and `agoraMin` are the day and minute of `now` in `zone`. */
export function routinesToIcs(routines, { zone, now, hoje, agoraMin }) {
  const events = [], leftOut = [];
  for (const r of routines.filter((x) => x.ligada)) {
    const own = eventsOf(r, { zone, now, hoje, agoraMin });
    if (own.length) events.push(...own); else leftOut.push(r.nome);
  }
  if (!events.length) return { text: null, leftOut };
  const lines = ['BEGIN:VCALENDAR', 'VERSION:2.0', 'PRODID:-//Revy Agents//Routines//EN', 'CALSCALE:GREGORIAN', ...zoneLines(zone, now), ...events.flat(), 'END:VCALENDAR'];
  return { text: `${lines.map(fold).join('\r\n')}\r\n`, leftOut };
}
