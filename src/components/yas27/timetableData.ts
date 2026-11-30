import { doc } from 'firebase/firestore';
import { db } from '../../firebaseConfig';
import { trackedGetDoc } from '../../utils/firestoreMetrics';
import { setDocShadowed, SERVER_TIME } from '../../api/shadow';
import type { PitchRoom } from '../../api/areas/boards';

/*
 * The symposium's day, 11:00–16:00, in two rooms. The timetable is one
 * document, yas27/timetable, so the page reads the whole day in one get.
 * Only admins write it (firestore.rules); pitches live on the board.
 */

export const DAY_START = 11 * 60;
export const DAY_END = 16 * 60;
export const QUARTER = 15;
export const QUARTERS = (DAY_END - DAY_START) / QUARTER;
export const MAX_MINUTES = 120;

export const ROOMS: { id: PitchRoom; label: string }[] = [
  { id: 'main', label: 'Main room' },
  { id: 'function', label: 'Function room' },
];

/** Where an event on the day is: one room, or both for something the whole
 *  symposium comes to. */
export type EventRoom = PitchRoom | 'both';

export const roomLabel = (room: EventRoom | 'any') =>
  room === 'any' ? "Don't mind" : room === 'both' ? 'Both rooms' : ROOMS.find((r) => r.id === room)?.label ?? room;

/** Whether two placements share a room. */
const sharesRoom = (a: EventRoom, b: EventRoom) => a === 'both' || b === 'both' || a === b;

export interface TimetableHost {
  id: string;
  name: string;
}

export interface TimetableEvent {
  id: string;
  title: string;
  /** 'HH:MM', on the quarter hour. */
  start: string;
  minutes: number;
  room: EventRoom;
  /** Names kept with the ids, so drawing the day costs no profile reads. */
  hosts: TimetableHost[];
  /** What the event is, shown in its popup. Plain text. */
  description?: string;
  docUrl?: string;
  /** The pitch it came from, when it came from one. */
  postId?: string;
}

export const MAX_DESCRIPTION_WORDS = 400;
export const MAX_DESCRIPTION_CHARS = 4000;

export const countWords = (text: string) => text.trim().split(/\s+/).filter(Boolean).length;

/** A pitch post's description: its text minus the header the pitch form
 *  writes above it and the document link below it, as plain text. The admin
 *  sees the result in the form and can correct it before saving. */
export function pitchDescription(text: string): string {
  const parts = text.split('\n\n');
  parts.shift();
  if (parts.length && parts[parts.length - 1].startsWith('More detail:')) parts.pop();
  return parts
    .join('\n\n')
    .replace(/\[([^\]]*)\]\([^)]*\)/g, '$1')
    .replace(/<[^>]*>/g, '')
    .trim();
}

/** 'HH:MM' to minutes past midnight. */
export const toMinutes = (time: string) => {
  const [h, m] = time.split(':').map(Number);
  return h * 60 + m;
};

export const toTime = (minutes: number) =>
  `${String(Math.floor(minutes / 60)).padStart(2, '0')}:${String(minutes % 60).padStart(2, '0')}`;

/** Every start a pitch may ask for, a quarter hour apart. */
export const START_TIMES = Array.from({ length: QUARTERS }, (_, i) => toTime(DAY_START + i * QUARTER));

export const LENGTHS = Array.from({ length: MAX_MINUTES / QUARTER }, (_, i) => (i + 1) * QUARTER);

export const lengthLabel = (minutes: number) => {
  const h = Math.floor(minutes / 60);
  const m = minutes % 60;
  if (!h) return `${m} min`;
  return m ? `${h} hr ${m} min` : `${h} hr`;
};

export const timeRange = (event: Pick<TimetableEvent, 'start' | 'minutes'>) =>
  `${event.start}–${toTime(toMinutes(event.start) + event.minutes)}`;

/** The event in `room` covering the quarter hour starting at `minute`. */
export function eventAt(events: TimetableEvent[], room: PitchRoom, minute: number): TimetableEvent | undefined {
  return events.find((e) => {
    const start = toMinutes(e.start);
    return sharesRoom(e.room, room) && minute >= start && minute < start + e.minutes;
  });
}

/** Whether an event of `minutes` starting at `start` fits in `room` before
 *  the doors close and without overlapping anything already placed, leaving
 *  out `ignoreId` — the event being moved. */
export function fits(events: TimetableEvent[], room: EventRoom, start: string, minutes: number, ignoreId?: string): boolean {
  const from = toMinutes(start);
  const to = from + minutes;
  if (from < DAY_START || to > DAY_END) return false;
  return !events.some((e) => {
    if (!sharesRoom(e.room, room) || e.id === ignoreId) return false;
    const eFrom = toMinutes(e.start);
    return from < eFrom + e.minutes && eFrom < to;
  });
}

/** The earliest slot that fits, trying the requested start and room first
 *  and every one of them where the request was 'any'. */
export function firstFit(
  events: TimetableEvent[],
  start: string,
  room: EventRoom | 'any',
  minutes: number,
): { start: string; room: EventRoom } | null {
  const rooms: EventRoom[] = room === 'any' ? ROOMS.map((r) => r.id) : [room];
  const starts = start === 'any' ? START_TIMES : [start];
  for (const s of starts) {
    for (const r of rooms) if (fits(events, r, s, minutes)) return { start: s, room: r };
  }
  return null;
}

const timetableRef = () => doc(db, 'yas27', 'timetable');

function parseEvents(raw: unknown): TimetableEvent[] {
  if (!Array.isArray(raw)) return [];
  return raw.filter(
    (e): e is TimetableEvent =>
      !!e && typeof e.id === 'string' && typeof e.title === 'string' && typeof e.start === 'string'
      && typeof e.minutes === 'number' && (e.room === 'main' || e.room === 'function' || e.room === 'both'),
  ).map((e) => ({
    ...e,
    hosts: Array.isArray(e.hosts) ? e.hosts : [],
    description: typeof e.description === 'string' ? e.description : undefined,
    docUrl: typeof e.docUrl === 'string' ? e.docUrl : undefined,
  }));
}

export async function loadTimetable(): Promise<TimetableEvent[]> {
  const snap = await trackedGetDoc(timetableRef());
  return snap.exists() ? parseEvents(snap.data().events) : [];
}

/** Admin only. Writes the whole day: the caller reads it fresh first, so two
 *  admins editing at once lose at most the slower one's change. */
export async function saveTimetable(events: TimetableEvent[]): Promise<void> {
  const clean = events.map((e) => {
    const out: Record<string, unknown> = {
      id: e.id,
      title: e.title,
      start: e.start,
      minutes: e.minutes,
      room: e.room,
      hosts: e.hosts.map((h) => ({ id: h.id, name: h.name })),
    };
    if (e.description) out.description = e.description;
    if (e.docUrl) out.docUrl = e.docUrl;
    if (e.postId) out.postId = e.postId;
    return out;
  });
  await setDocShadowed(timetableRef(), { events: clean, updatedAt: SERVER_TIME });
}
