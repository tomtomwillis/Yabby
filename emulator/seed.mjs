/**
 * Fills the local emulators with test accounts and some YAS27 data. Wipes
 * whatever they held first, so it can be run again for a clean start.
 *
 *   npm run emulators        (one terminal)
 *   npm run emulators:seed   (another, once the emulators are up)
 *   npm run dev:emulators    (the site, pointed at them)
 *
 * Talks only to 127.0.0.1, under the demo- project the app uses in emulator
 * mode. Firestore writes carry "Bearer owner", which the emulator lets past the
 * rules — the seed sets up the world; the rules are what the app then tests.
 */

const PROJECT = 'demo-yabbyville';
const AUTH = 'http://127.0.0.1:9099';
const FIRESTORE = 'http://127.0.0.1:8080';
const DOCS = `${FIRESTORE}/v1/projects/${PROJECT}/databases/(default)/documents`;
const PASSWORD = 'yabbytest';

const ACCOUNTS = [
  { key: 'admin', email: 'admin@yabby.test', username: 'yabbyadmin', admin: true },
  { key: 'member', email: 'member@yabby.test', username: 'yabbymember' },
  { key: 'friend', email: 'friend@yabby.test', username: 'yabbyfriend' },
];

async function call(url, init = {}) {
  const response = await fetch(url, init);
  if (!response.ok) throw new Error(`${init.method ?? 'GET'} ${url} → ${response.status} ${await response.text()}`);
  return response.status === 204 ? null : response.json().catch(() => null);
}

/** A JS value as a Firestore REST value. Whole numbers are integers, which is
 *  what the rules' `is int` checks need. */
function encode(value) {
  if (value === null) return { nullValue: null };
  if (value instanceof Date) return { timestampValue: value.toISOString() };
  if (Array.isArray(value)) return { arrayValue: { values: value.map(encode) } };
  if (typeof value === 'boolean') return { booleanValue: value };
  if (typeof value === 'number') return Number.isInteger(value) ? { integerValue: String(value) } : { doubleValue: value };
  if (typeof value === 'string') return { stringValue: value };
  return { mapValue: { fields: Object.fromEntries(Object.entries(value).map(([k, v]) => [k, encode(v)])) } };
}

const write = (path, data) =>
  call(`${DOCS}/${path}`, {
    method: 'PATCH',
    headers: { 'Content-Type': 'application/json', Authorization: 'Bearer owner' },
    body: JSON.stringify({ fields: encode(data).mapValue.fields }),
  });

async function main() {
  try {
    await fetch(`${AUTH}/`);
  } catch {
    throw new Error('The emulators are not running. Start them with `npm run emulators` first.');
  }

  await call(`${AUTH}/emulator/v1/projects/${PROJECT}/accounts`, { method: 'DELETE' });
  await call(`${FIRESTORE}/emulator/v1/projects/${PROJECT}/databases/(default)/documents`, { method: 'DELETE' });

  const uid = {};
  const now = new Date();
  for (const account of ACCOUNTS) {
    const created = await call(`${AUTH}/identitytoolkit.googleapis.com/v1/accounts:signUp?key=demo-key`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ email: account.email, password: PASSWORD, returnSecureToken: true }),
    });
    uid[account.key] = created.localId;
    await write(`users/${created.localId}`, { username: account.username, avatar: '', bio: '', postCount: 0, joinedAt: now });
    await write(`usernames/${account.username.toLowerCase()}`, { uid: created.localId, username: account.username });
    if (account.admin) await write(`admins/${created.localId}`, { name: account.username });
  }

  const post = (author, extra) => ({
    userId: uid[author],
    username: ACCOUNTS.find((a) => a.key === author).username,
    avatar: '',
    timestamp: now,
    lastActivityAt: now,
    reactedBy: [],
    reactionCount: 0,
    ...extra,
  });

  await write('yas27Messages/seed-pitch', post('member', {
    text: '<b>Zine swap</b>\nStarts 11:30 · 45 min · Main room\nWith [@yabbyfriend](https://yabbyville.xyz/user/' + uid.friend + ')\n\nBring a zine, leave with a zine.',
    pitch: { title: 'Zine swap', start: '11:30', room: 'main', minutes: 45, hosts: [uid.friend] },
  }));
  await write('yas27Messages/seed-chat', post('friend', { text: 'Who else is coming up on the Friday?' }));
  await write('yas27/timetable', {
    events: [
      { id: 'seed-welcome', title: 'Welcome & coffee', start: '11:00', minutes: 30, room: 'main', hosts: [{ id: uid.admin, name: 'yabbyadmin' }] },
      { id: 'seed-quiz', title: 'Music quiz', start: '13:00', minutes: 75, room: 'function', hosts: [{ id: uid.member, name: 'yabbymember' }] },
    ],
    updatedAt: now,
  });

  console.log('Seeded. Sign in at http://localhost:5173/login with any of these (password "yabbytest"):');
  for (const account of ACCOUNTS) console.log(`  ${account.email}${account.admin ? '  (admin)' : ''}`);
  console.log('Emulator UI: http://127.0.0.1:4000');
}

main().catch((error) => {
  console.error(error.message);
  process.exit(1);
});
