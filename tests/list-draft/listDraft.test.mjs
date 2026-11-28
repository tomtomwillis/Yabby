/**
 * The list draft: the editor's reducer, the checks a draft must pass before a
 * save, and the request body a save sends. The server (routes/areas/lists.js)
 * is the enforcer; these are the client's fast errors and its request shape.
 *
 *   node --test tests/list-draft/listDraft.test.mjs
 */

import test from 'node:test';
import assert from 'node:assert';

import {
  initialDraft,
  isBadLink,
  isListLink,
  listDraft,
  problems,
  toListLink,
  toSaveRequest,
} from '../../src/components/listDraft.ts';

const run = (draft, ...actions) => actions.reduce(listDraft, draft);
const album = (albumId = 'al1', userText = '') => ({ type: 'album', albumId, albumTitle: `T ${albumId}`, albumArtist: 'A', userText });
const custom = (title, extra = {}) => ({ type: 'custom', title, userText: '', ...extra });
const add = (item) => ({ type: 'addItem', item });
const titles = (draft) => draft.items.map((item) => item.title ?? item.albumId);
const orders = (draft) => draft.items.map((item) => item.order);
const withItems = (...items) => run(initialDraft({ title: 'L' }), ...items.map(add));

// ---------------------------------------------------------------------------
// Links
// ---------------------------------------------------------------------------

test('isListLink is the rules\' isWebLink: http(s), something after, one line', () => {
  for (const good of ['https://a.example', 'http://a', 'https://a.example/x?y#z']) assert.equal(isListLink(good), true, good);
  for (const bad of ['https://', 'HTTPS://a.example', 'javascript:alert(1)', 'a.example', 'https://a\nb', ' https://a.example']) {
    assert.equal(isListLink(bad), false, JSON.stringify(bad));
  }
});

test('toListLink keeps a web link, puts https:// on a bare address, and gives \'\' otherwise', () => {
  assert.equal(toListLink('https://a.example/x'), 'https://a.example/x');
  assert.equal(toListLink('  https://a.example/x  '), 'https://a.example/x');
  assert.equal(toListLink('www.youtube.com/watch?v=65s6_9-Gh30'), 'https://www.youtube.com/watch?v=65s6_9-Gh30');
  for (const bad of ['', '   ', undefined, 'javascript:alert(1)', 'localhost', 'a.example x', 'not a link', 'ftp://a.example']) {
    assert.equal(toListLink(bad), '', JSON.stringify(bad));
  }
});

test('isBadLink: only a link that is there and is not a web address', () => {
  assert.equal(isBadLink(''), false);
  assert.equal(isBadLink('   '), false);
  assert.equal(isBadLink(undefined), false);
  assert.equal(isBadLink('a.example'), false);
  assert.equal(isBadLink('javascript:alert(1)'), true);
  assert.equal(isBadLink('not a link'), true);
});

// ---------------------------------------------------------------------------
// Flags: collaborative means public
// ---------------------------------------------------------------------------

test('a new draft is empty and public', () => {
  assert.deepEqual(initialDraft(), { title: '', isPublic: true, isCollaborative: false, items: [] });
});

test('a draft opened from a list takes its title and flags', () => {
  assert.deepEqual(initialDraft({ title: 'Mine', isPublic: false, isCollaborative: false }), { title: 'Mine', isPublic: false, isCollaborative: false, items: [] });
});

test('collaborative means public: when opened, set, and while public is unticked', () => {
  assert.equal(initialDraft({ isPublic: false, isCollaborative: true }).isPublic, true);

  const privateOne = initialDraft({ isPublic: false });
  const made = listDraft(privateOne, { type: 'setCollaborative', isCollaborative: true });
  assert.deepEqual([made.isPublic, made.isCollaborative], [true, true]);

  const stillPublic = listDraft(made, { type: 'setPublic', isPublic: false });
  assert.equal(stillPublic.isPublic, true);

  const loaded = run(initialDraft(), { type: 'load', list: { isPublic: false, isCollaborative: true }, items: [] });
  assert.equal(loaded.isPublic, true);
});

test('unticking collaborative leaves the list public, and then public may be unticked', () => {
  const collab = initialDraft({ isCollaborative: true });
  const open = listDraft(collab, { type: 'setCollaborative', isCollaborative: false });
  assert.deepEqual([open.isPublic, open.isCollaborative], [true, false]);
  assert.equal(listDraft(open, { type: 'setPublic', isPublic: false }).isPublic, false);
});

test('setTitle keeps the title as typed', () => {
  assert.equal(listDraft(initialDraft(), { type: 'setTitle', title: '  Best of ' }).title, '  Best of ');
});

// ---------------------------------------------------------------------------
// Load
// ---------------------------------------------------------------------------

test('load takes the saved title, flags and items, numbered in the order given', () => {
  const draft = run(initialDraft({ title: 'old' }), {
    type: 'load',
    list: { title: 'saved', isPublic: false, isCollaborative: false },
    items: [{ ...custom('a'), id: 'i1', order: 4 }, { ...album('al2'), id: 'i2', order: 9 }],
  });
  assert.equal(draft.title, 'saved');
  assert.equal(draft.isPublic, false);
  assert.deepEqual(titles(draft), ['a', 'al2']);
  assert.deepEqual(orders(draft), [0, 1]);
  assert.deepEqual(draft.items.map((item) => item.id), ['i1', 'i2']);
});

test('load without flags keeps what the draft had', () => {
  const draft = run(initialDraft({ title: 'kept', isPublic: false }), { type: 'load', list: {}, items: [] });
  assert.deepEqual([draft.title, draft.isPublic], ['kept', false]);
});

// ---------------------------------------------------------------------------
// Items
// ---------------------------------------------------------------------------

test('addItem appends with the next order', () => {
  const draft = withItems(album('al1', 'note'), custom('b'));
  assert.deepEqual(titles(draft), ['al1', 'b']);
  assert.deepEqual(orders(draft), [0, 1]);
  assert.equal(draft.items[0].userText, 'note');
});

test('a custom entry: title trimmed, an empty image or link left out, a bare link made https', () => {
  const [plain] = withItems(custom('  thing  ', { imageUrl: '  ', linkUrl: '' })).items;
  assert.equal(plain.title, 'thing');
  assert.equal('imageUrl' in plain, false);
  assert.equal('linkUrl' in plain, false);

  const [full] = withItems(custom('x', { imageUrl: ' https://x.example/a.jpg ', linkUrl: 'a.example/p' })).items;
  assert.equal(full.imageUrl, 'https://x.example/a.jpg');
  assert.equal(full.linkUrl, 'https://a.example/p');
});

test('a link that is not a web address is kept as typed, so problems() can name it', () => {
  const [bad] = withItems(custom('x', { linkUrl: ' javascript:alert(1) ' })).items;
  assert.equal(bad.linkUrl, 'javascript:alert(1)');
});

test('editItem on a custom entry sets its note, image and link; empty ones are removed', () => {
  const start = withItems(custom('x', { imageUrl: 'https://x.example/a.jpg', linkUrl: 'https://a.example' }));
  const edited = listDraft(start, { type: 'editItem', index: 0, edit: { userText: '  new note ', imageUrl: ' https://x.example/b.jpg', linkUrl: 'b.example' } });
  assert.deepEqual(
    [edited.items[0].userText, edited.items[0].imageUrl, edited.items[0].linkUrl],
    ['new note', 'https://x.example/b.jpg', 'https://b.example'],
  );
  const cleared = listDraft(edited, { type: 'editItem', index: 0, edit: { userText: '', imageUrl: '', linkUrl: '  ' } });
  assert.equal(cleared.items[0].imageUrl, undefined);
  assert.equal(cleared.items[0].linkUrl, undefined);
  assert.equal(start.items[0].userText, '', 'the old draft is not changed');
});

test('editItem on an album changes only its note', () => {
  const start = withItems(album('al1'));
  const edited = listDraft(start, { type: 'editItem', index: 0, edit: { userText: ' hi ', imageUrl: 'https://x.example/a.jpg', linkUrl: 'https://a.example' } });
  assert.deepEqual(edited.items[0], { ...start.items[0], userText: 'hi' });
});

test('editItem out of range changes nothing', () => {
  const start = withItems(album());
  assert.equal(listDraft(start, { type: 'editItem', index: 3, edit: { userText: 'x' } }), start);
});

test('removeItem drops the entry and renumbers the rest', () => {
  const draft = listDraft(withItems(custom('a'), custom('b'), custom('c')), { type: 'removeItem', index: 1 });
  assert.deepEqual(titles(draft), ['a', 'c']);
  assert.deepEqual(orders(draft), [0, 1]);
  const start = withItems(custom('a'));
  assert.equal(listDraft(start, { type: 'removeItem', index: 5 }), start);
});

test('moveItem puts the entry at the drop position and renumbers', () => {
  const start = withItems(custom('a'), custom('b'), custom('c'), custom('d'));
  const down = listDraft(start, { type: 'moveItem', from: 0, to: 2 });
  assert.deepEqual(titles(down), ['b', 'c', 'a', 'd']);
  assert.deepEqual(orders(down), [0, 1, 2, 3]);
  assert.deepEqual(titles(listDraft(start, { type: 'moveItem', from: 3, to: 0 })), ['d', 'a', 'b', 'c']);
});

test('moveItem to the same place or out of range changes nothing', () => {
  const start = withItems(custom('a'), custom('b'));
  for (const [from, to] of [[1, 1], [-1, 0], [0, 2], [5, 0]]) {
    assert.equal(listDraft(start, { type: 'moveItem', from, to }), start, `${from} → ${to}`);
  }
});

test('clear empties the title and entries and keeps the flags', () => {
  const start = run(withItems(custom('a')), { type: 'setPublic', isPublic: false });
  const cleared = listDraft(start, { type: 'clear' });
  assert.deepEqual(cleared, { title: '', isPublic: false, isCollaborative: false, items: [] });
});

// ---------------------------------------------------------------------------
// problems
// ---------------------------------------------------------------------------

test('a titled draft with an entry has no problems', () => {
  assert.deepEqual(problems(withItems(custom('a', { linkUrl: 'a.example' }))), []);
});

test('problems: no title (spaces count as none) and no entries, in that order', () => {
  assert.deepEqual(problems(initialDraft({ title: '   ' })), ['give the list a title.', 'add at least one entry.']);
});

test('problems: a link toListLink turns to \'\' names its entry', () => {
  const draft = withItems(custom('a'), custom('b', { linkUrl: 'javascript:alert(1)' }));
  assert.deepEqual(problems(draft), ['entry 2: that link is not a web address.']);
});

test('problems: a bad link on a loaded entry is caught too', () => {
  const draft = run(initialDraft({ title: 'L' }), { type: 'load', list: {}, items: [{ ...custom('old'), linkUrl: 'not a link', order: 0 }] });
  assert.deepEqual(problems(draft), ['entry 1: that link is not a web address.']);
});

// ---------------------------------------------------------------------------
// toSaveRequest
// ---------------------------------------------------------------------------

const loaded = () => run(initialDraft(), {
  type: 'load',
  list: { title: '  Best of  ', isPublic: false, isCollaborative: false },
  items: [
    { ...album('al1', 'great'), id: 'i1', order: 0, addedByUserId: 'u', addedByUsername: 'n', addedByAvatar: 'a.webp', albumCover: 'https://old', timestamp: { seconds: 1 } },
    { ...custom('c', { imageUrl: 'https://x.example/a.jpg', linkUrl: 'a.example' }), order: 1, addedByAvatar: 'a.webp' },
  ],
});

test('the owner\'s request carries the trimmed title, both flags and each entry\'s own fields', () => {
  assert.deepEqual(toSaveRequest(loaded(), 'owner'), {
    title: 'Best of',
    isPublic: false,
    isCollaborative: false,
    items: [
      { id: 'i1', type: 'album', userText: 'great', albumId: 'al1', albumTitle: 'T al1', albumArtist: 'A' },
      { type: 'custom', userText: '', title: 'c', imageUrl: 'https://x.example/a.jpg', linkUrl: 'https://a.example' },
    ],
  });
});

test('a collaborator\'s request leaves out isPublic and isCollaborative', () => {
  const request = toSaveRequest(loaded(), 'collaborator');
  assert.equal('isPublic' in request, false);
  assert.equal('isCollaborative' in request, false);
  assert.deepEqual(request.items, toSaveRequest(loaded(), 'owner').items);
});

test('the request never carries the preview, adders, order or times: the server sets those', () => {
  const request = toSaveRequest(loaded(), 'owner');
  const keys = new Set([Object.keys(request), ...request.items.map(Object.keys)].flat());
  for (const key of ['lastItemImage', 'lastItemAlbumId', 'lastItemLink', 'lastItemAddedByAvatar', 'addedByUserId', 'addedByUsername', 'addedByAvatar', 'order', 'timestamp', 'albumCover']) {
    assert.equal(keys.has(key), false, key);
  }
});

test('a custom entry with no image or link sends neither', () => {
  const [item] = toSaveRequest(withItems(custom('a', { imageUrl: ' ', linkUrl: '' })), 'owner').items;
  assert.deepEqual(item, { type: 'custom', userText: '', title: 'a' });
});

test('a collaborative draft is sent public', () => {
  const draft = run(initialDraft({ title: 'L', isPublic: false }), { type: 'setCollaborative', isCollaborative: true }, add(custom('a')));
  const request = toSaveRequest(draft, 'owner');
  assert.deepEqual([request.isPublic, request.isCollaborative], [true, true]);
});
