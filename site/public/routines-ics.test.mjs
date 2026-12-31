// The routines' calendar file, compared with the days and times the engine runs them (ops/approval/crons.mjs).
import test from 'node:test';
import assert from 'node:assert/strict';
import { execucoesDoDia } from '../../ops/approval/crons.mjs';
import { routinesToIcs, zoneLines } from './routines-ics.mjs';
import { diaSP, minutoSP, somarDias } from './routines-day.mjs';

const ZONE = 'America/Sao_Paulo';
const NOW = Date.parse('2026-12-07T15:00:00Z'); // Monday, 12:00 in São Paulo
const CTX = { zone: ZONE, now: NOW, hoje: '2026-12-07', agoraMin: 12 * 60 };
const routine = (nome, horario, extra = {}) => ({ id: nome.toLowerCase(), nome, horario, ligada: true, deUmaVez: false, ...extra });
const unfold = (text) => text.replaceAll('\r\n ', '').split('\r\n');
const events = (text) => unfold(text).join('\n').split('BEGIN:VEVENT\n').slice(1).map((e) => Object.fromEntries(e.split('\n').filter((l) => l.includes(':')).map((l) => [l.split(/[:;]/)[0], l.slice(l.indexOf(':') + 1)])));

// The times of a repeating event on a day, by the rules the file uses.
function runsOn({ DTSTART, RRULE = 'COUNT=1' }, day) {
  const start = `${DTSTART.slice(0, 4)}-${DTSTART.slice(4, 6)}-${DTSTART.slice(6, 8)}`, rule = Object.fromEntries(RRULE.split(';').map((p) => p.split('=')));
  const weekday = ['SU', 'MO', 'TU', 'WE', 'TH', 'FR', 'SA'][new Date(`${day}T12:00Z`).getUTCDay()];
  const on = { DAILY: () => true, WEEKLY: () => rule.BYDAY.split(',').includes(weekday), MONTHLY: () => rule.BYMONTHDAY.split(',').includes(String(Number(day.slice(8)))) }[rule.FREQ];
  return on ? day >= start && on() : day === start;
}

test('the events fall on the days and times the engine runs the routine', () => {
  for (const [horario, extra] of [['0 9 * * *'], ['30 14 * * 1-5'], ['0 12 * * 1'], ['5 8 * * 0'], ['5 8 * * 7'], ['0 9 * * 1,3,5'], ['0 9 * * 5-7'], ['30 8,13 * * *'], ['0 */3 * * *'], ['0 8 1,31 * *'], ['0 8 */10 * *'],
    ['30 14 9 12 *', { deUmaVez: true }], ['0 9 * * 0-6']]) {
    const { text, leftOut } = routinesToIcs([routine('Uma', horario, extra)], CTX);
    assert.deepEqual(leftOut, [], horario);
    const list = events(text);
    for (let n = 0; n < 60; n += 1) {
      const day = somarDias(CTX.hoje, n), file = list.filter((e) => runsOn(e, day)).map((e) => Number(e.DTSTART.slice(9, 11)) * 60 + Number(e.DTSTART.slice(11, 13)));
      const engine = execucoesDoDia(horario, Date.parse(`${day}T15:00:00Z`)).filter((t) => Date.parse(t) > NOW);
      assert.ok(engine.every((t) => diaSP(t) === day));
      assert.deepEqual(file.sort((a, b) => a - b), engine.map(minutoSP), `${horario} on ${day}`);
    }
  }
});

test('what a repeating event cannot say stays out, by name; a routine that is off is not named', () => {
  const { text, leftOut } = routinesToIcs([
    routine('Resumo', '0 9 * * *'), routine('Fila', '*/30 * * * *'), routine('Dia ou semana', '0 8 10 * 1'), routine('Só em março', '0 8 * 3 *'), routine('Quebrada', null), routine('Nunca', '0 8 30 2 *', { deUmaVez: true }),
    routine('Almoço', '0 12 * * *', { ligada: false }),
  ], CTX);
  assert.deepEqual(leftOut, ['Fila', 'Dia ou semana', 'Só em março', 'Quebrada', 'Nunca']);
  assert.deepEqual(events(text).map((e) => e.SUMMARY), ['Resumo']);
  assert.deepEqual(routinesToIcs([routine('Fila', '*/30 * * * *')], CTX), { text: null, leftOut: ['Fila'] });
  assert.deepEqual(routinesToIcs([], CTX), { text: null, leftOut: [] });
});

test('only the name goes in, escaped, in lines of at most 75 bytes', () => {
  const nome = `Contas; luz, água \\ gás\nATTENDEE:x ${'ação 🎉 '.repeat(20)}`.trim();
  const { text } = routinesToIcs([routine(nome, '0 9 * * *', { id: 'k1-ab', pedido: 'the secret request', canal: ['dono'], pessoa: 'ana' })], CTX);
  for (const line of text.split('\r\n')) assert.ok(Buffer.byteLength(line) <= 75 && !/[\r\n\uFFFD]/.test(line), line);
  assert.equal(text.includes('secret'), false);
  assert.equal(unfold(text).some((l) => l.startsWith('ATTENDEE')), false);
  assert.equal(events(text)[0].SUMMARY.replace(/\\([\\;,])/g, '$1'), nome.replace(/\s+/g, ' '));
});

test('the same routine keeps its UID when its time changes, and two times have two', () => {
  const uids = (horario) => events(routinesToIcs([routine('Uma', horario)], CTX).text).map((e) => e.UID);
  assert.deepEqual(uids('0 9 * * *'), uids('30 17 * * 1-5'));
  assert.equal(new Set(uids('0 9,18 * * *')).size, 2);
});

test('the time zone: with and without clock changes', () => {
  assert.deepEqual(zoneLines(ZONE, NOW), ['BEGIN:VTIMEZONE', `TZID:${ZONE}`, 'BEGIN:STANDARD', 'DTSTART:19700101T000000', 'TZOFFSETFROM:-0300', 'TZOFFSETTO:-0300', 'END:STANDARD', 'END:VTIMEZONE']);
  const york = zoneLines('America/New_York', NOW).join('\n');
  assert.ok(york.includes('BEGIN:DAYLIGHT\nDTSTART:20270314T020000\nTZOFFSETFROM:-0500\nTZOFFSETTO:-0400\nEND:DAYLIGHT\nBEGIN:STANDARD\nDTSTART:20271107T020000\nTZOFFSETFROM:-0400\nTZOFFSETTO:-0500\nEND:STANDARD'), york);
  assert.equal(york.match(/BEGIN:DAYLIGHT/g).length, 10);
  assert.ok(zoneLines('Asia/Kathmandu', NOW).includes('TZOFFSETTO:+0545'));
});
