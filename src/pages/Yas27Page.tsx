import React, { useCallback, useEffect, useState } from 'react';
import { useSearchParams } from 'react-router-dom';
import MessageBoard from '../components/MessageBoard';
import BoardsRail from '../components/BoardsRail';
import Timetable from '../components/yas27/Timetable';
import SlotDialog from '../components/yas27/SlotDialog';
import EventPopup from '../components/yas27/EventPopup';
import AdminPanel from '../components/yas27/AdminPanel';
import Dialog from '../components/yas27/Dialog';
import EventEditor, { type EventDraft } from '../components/yas27/EventEditor';
import EveningPopup from '../components/yas27/EveningPopup';
import EveningEditor from '../components/yas27/EveningEditor';
import {
  DEFAULT_EVENING,
  DEFAULT_LUNCH,
  LUNCH_START,
  loadDay,
  loadTimetable,
  saveEvening,
  saveLunch,
  saveTimetable,
  toTime,
  type EveningItem,
  type TimetableEvent,
} from '../components/yas27/timetableData';
import type { PitchRoom } from '../api/areas/boards';
import { useAdmin } from '../utils/useAdmin';
import './MessageBoardPage.css';
import './Yas27Page.css';

type Tab = 'timetable' | 'board';

const VENUE_URL = 'https://adriansbarglasgow.co.uk/';
const MAPS_URL = 'https://www.google.com/maps/search/?api=1&query=Adrian%27s+Bar%2C+Glasgow';

/** The hub for the 2027 symposium: when and where, the day's timetable, and
 *  its board. Members pitch an event by picking a free slot; admins place the
 *  accepted ones on the timetable. */
const Yas27Page: React.FC = () => {
  const { isAdmin } = useAdmin();
  const [events, setEvents] = useState<TimetableEvent[]>([]);
  const [evening, setEvening] = useState<EveningItem[]>(DEFAULT_EVENING);
  const [lunch, setLunch] = useState<EveningItem>(DEFAULT_LUNCH);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState(false);
  const [slot, setSlot] = useState<{ start: string; room: PitchRoom | 'any' } | null>(null);
  // Bumped after a pitch so the board remounts and shows it at the top.
  const [boardKey, setBoardKey] = useState(0);
  // In the URL, so a link can open straight onto the board.
  const [searchParams, setSearchParams] = useSearchParams();
  const tab: Tab = searchParams.get('tab') === 'board' ? 'board' : 'timetable';
  // The board is mounted the first time its tab opens and kept after, so
  // flicking between tabs does not read it again.
  const [boardOpened, setBoardOpened] = useState(tab === 'board');
  const [selected, setSelected] = useState<TimetableEvent | null>(null);
  const [adminOpen, setAdminOpen] = useState(false);
  const [draft, setDraft] = useState<EventDraft | null>(null);
  const [draftNote, setDraftNote] = useState('');
  const [selectedEvening, setSelectedEvening] = useState<EveningItem | null>(null);
  const [eveningDraft, setEveningDraft] = useState<EveningItem | null>(null);

  // Covers links that change the tab as well as the tab buttons.
  useEffect(() => {
    if (tab === 'board') setBoardOpened(true);
  }, [tab]);

  const showTab = useCallback((next: Tab) => {
    setSearchParams(next === 'board' ? { tab: 'board' } : {}, { replace: true });
  }, [setSearchParams]);

  useEffect(() => {
    let live = true;
    loadDay()
      .then((loaded) => {
        if (!live) return;
        setEvents(loaded.events);
        setEvening(loaded.evening);
        setLunch(loaded.lunch);
      })
      .catch((err) => {
        console.error('Loading the timetable failed:', err);
        if (live) setLoadError(true);
      })
      .finally(() => live && setLoading(false));
    return () => {
      live = false;
    };
  }, []);

  const closeDialog = useCallback(() => setSlot(null), []);
  const closePopup = useCallback(() => setSelected(null), []);
  const closeAdmin = useCallback(() => setAdminOpen(false), []);
  const closeEditor = useCallback(() => setDraft(null), []);
  const closeEveningPopup = useCallback(() => setSelectedEvening(null), []);
  const closeEveningEditor = useCallback(() => setEveningDraft(null), []);
  const openEditor = useCallback((next: EventDraft, note = '') => {
    setDraftNote(note);
    setDraft(next);
  }, []);

  /** Lunch is written alone. A part of the evening is merged into the
   *  evening read fresh, so another admin's change to a different part is kept. */
  const saveEveningItem = async (item: EveningItem) => {
    if (item.id === lunch.id) {
      await saveLunch(item);
      setLunch(item);
    } else {
      const fresh = (await loadDay()).evening;
      const next = fresh.some((x) => x.id === item.id)
        ? fresh.map((x) => (x.id === item.id ? item : x))
        : [...fresh, item];
      await saveEvening(next);
      setEvening(next);
    }
    setEveningDraft(null);
  };

  const removeEvent = async (event: TimetableEvent) => {
    if (!window.confirm(`Take "${event.title}" off the timetable?`)) return;
    try {
      const fresh = await loadTimetable();
      const next = fresh.filter((e) => e.id !== event.id);
      await saveTimetable(next);
      setEvents(next);
      setSelected(null);
      window.umami?.track('yas27-event-remove');
    } catch (err) {
      console.error('Removing the event failed:', err);
      alert("Couldn't update the timetable. Please try again.");
    }
  };

  return (
    <div className="app-container yas-page">
      <section className="yas-hero">
        <img
          className="yas-hero-art"
          src="/yas27-computer.webp"
          alt="A smiling computer with a keyboard and mouse"
          width={800}
          height={938}
        />
        <h1 className="yas-hero-title">Yabbyville Annual Symposium 2027</h1>
      </section>

      <dl className="yas-details">
        <div>
          <dt>Date</dt>
          <dd>30th January 2027</dd>
        </div>
        <div>
          <dt>Location</dt>
          <dd>
            <a
              href={MAPS_URL}
              target="_blank"
              rel="noopener noreferrer"
              onClick={() => window.umami?.track('yas27-map')}
            >
              Adrian's Bar, Glasgow
            </a>
          </dd>
        </div>
        <div>
          <dt>Time</dt>
          <dd>11am–4pm</dd>
        </div>
      </dl>

      <div className="yas-tabs" role="tablist" aria-label="YAS27">
        {([
          ['timetable', 'Timetable + Info'],
          ['board', 'Message board'],
        ] as const).map(([id, label]) => (
          <button
            key={id}
            type="button"
            role="tab"
            id={`yas-tab-${id}`}
            aria-selected={tab === id}
            aria-controls={`yas-panel-${id}`}
            className={`yas-tab${tab === id ? ' is-active' : ''}`}
            onClick={() => {
              showTab(id);
              window.umami?.track('yas27-tab', { tab: id });
            }}
          >
            <span className="yas-tab-label">{label}</span>
          </button>
        ))}
      </div>

      <section
        id="yas-panel-timetable"
        role="tabpanel"
        aria-labelledby="yas-tab-timetable"
        className="yas-timetable"
        hidden={tab !== 'timetable'}
      >
        <div className="yas-invite">
          <p>We are really keen to have people pitch their ideas for events for YAS27.</p>
          <p>
            If you have an idea for anything - quiz, workshop, live act, magic show etc — then pitch it by clicking on a
            timeslot on the calendar below. The pitches will show up on the YAS message board so people can add
            their ideas. If you want to run through an idea before making it public then feel free to reach out to
            Tom/Hamish (our details are on our user pages).
          </p>
        </div>
        {loadError && <p className="yas-notice is-warn" role="alert">Couldn't load the timetable. Reload the page to try again.</p>}
        <div className="yas-pitch-bar">
          <button
            type="button"
            className="yas-pitch-open"
            onClick={() => {
              setSlot({ start: 'any', room: 'any' });
              window.umami?.track('yas27-pitch-button');
            }}
            disabled={loading || loadError}
          >
            + pitch an event
          </button>
          <a
            className="yas-pitch-open is-secondary"
            href={VENUE_URL}
            target="_blank"
            rel="noopener noreferrer"
            onClick={() => window.umami?.track('yas27-venue')}
          >
            venue info ↗
          </a>
        </div>
        <Timetable
          events={events}
          loading={loading || loadError}
          onPick={(start, room) => {
            setSlot({ start, room });
          }}
          onSelect={(event) => {
            setSelected(event);
            window.umami?.track('yas27-event-open');
          }}
          evening={evening}
          lunch={lunch}
          onSelectEvening={(item) => {
            setSelectedEvening(item);
            window.umami?.track('yas27-evening-open', { item: item.id });
          }}
        />
        {isAdmin && (
          <div className="yas-admin-bar">
            <button type="button" className="yas-admin-open" onClick={() => setAdminOpen(true)}>
              admin panel
            </button>
          </div>
        )}
      </section>

      <div
        id="yas-panel-board"
        role="tabpanel"
        aria-labelledby="yas-tab-board"
        className="mb-board yas-board"
        hidden={tab !== 'board'}
      >
        {boardOpened && (
          <div className="mb-shell">
            <div className="mb-column">
              <BoardsRail current="yas27" />

              <MessageBoard
                key={boardKey}
                collectionName="yas27Messages"
                enableReactions={true}
                enableReplies={true}
                showPosterStats={true}
                showComposerAvatar={true}
                replyPreviewCount={2}
                ledger={true}
                enableCrossPost={true}
                enableFilmAnnounce={false}
                postMaxWords={500}
                postMaxChars={5000}
                composerPlaceholder="Chat about the symposium"
                listHeader={
                  <div className="mb-board-bar">
                    <span className="mb-board-bar-label">yas27 board</span>
                    <span className="mb-board-bar-rule" aria-hidden="true"></span>
                    <span className="mb-board-bar-note">newest activity first</span>
                  </div>
                }
              />
            </div>
          </div>
        )}
      </div>

      {slot && (
        <SlotDialog
          start={slot.start}
          room={slot.room}
          events={events}
          isAdmin={isAdmin}
          onClose={closeDialog}
          onPitched={() => {
            setSlot(null);
            setBoardKey((k) => k + 1);
            showTab('board');
          }}
          onPlaced={(next) => {
            setSlot(null);
            setEvents(next);
          }}
        />
      )}

      {selected && (
        <EventPopup
          event={selected}
          onClose={closePopup}
          onEdit={isAdmin ? () => {
            openEditor(selected);
            setSelected(null);
          } : undefined}
          onRemove={isAdmin ? () => void removeEvent(selected) : undefined}
        />
      )}

      {selectedEvening && (
        <EveningPopup
          item={selectedEvening}
          time={selectedEvening.id === lunch.id ? toTime(LUNCH_START) : undefined}
          onClose={closeEveningPopup}
          onEdit={isAdmin ? () => {
            setEveningDraft(selectedEvening);
            setSelectedEvening(null);
          } : undefined}
        />
      )}

      {eveningDraft && (
        <Dialog
          title={eveningDraft.id === lunch.id ? 'Edit lunch' : 'Edit the evening'}
          subtitle={eveningDraft.title}
          onClose={closeEveningEditor}
        >
          <EveningEditor
            item={eveningDraft}
            showTime={eveningDraft.id !== lunch.id}
            save={saveEveningItem}
            onCancel={closeEveningEditor}
          />
        </Dialog>
      )}

      {adminOpen && !draft && !eveningDraft && (
        <AdminPanel
          events={events}
          evening={evening}
          lunch={lunch}
          onEditEvening={setEveningDraft}
          onClose={closeAdmin}
          onEdit={openEditor}
          onRemove={(event) => void removeEvent(event)}
          onAccepted={setEvents}
          onDeleted={() => setBoardKey((k) => k + 1)}
        />
      )}

      {draft && (
        <Dialog
          title={draft.id ? 'Edit event' : draft.postId ? 'Accept pitch' : 'Add an event'}
          subtitle={draftNote || (draft.postId && !draft.id ? 'adjust anything before it goes on the timetable' : undefined)}
          onClose={closeEditor}
        >
          <EventEditor
            draft={draft}
            onCancel={closeEditor}
            onSaved={(next) => {
              setDraft(null);
              setEvents(next);
            }}
          />
        </Dialog>
      )}
    </div>
  );
};

export default Yas27Page;
