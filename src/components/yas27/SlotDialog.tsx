import React, { useState } from 'react';
import type { PitchRoom } from '../../api/areas/boards';
import Dialog from './Dialog';
import EventEditor from './EventEditor';
import PitchForm from './PitchForm';
import { ROOMS, START_TIMES, roomLabel, type TimetableEvent } from './timetableData';

interface SlotDialogProps {
  /** 'any' when opened from the pitch button rather than a slot. */
  start: string;
  room: PitchRoom | 'any';
  events: TimetableEvent[];
  isAdmin: boolean;
  onClose: () => void;
  onPitched: () => void;
  onPlaced: (events: TimetableEvent[]) => void;
}

/** What opens from a free slot: the pitch form, and for an admin, a second
 *  tab that puts an event on the day there directly. */
const SlotDialog: React.FC<SlotDialogProps> = ({ start, room, events, isAdmin, onClose, onPitched, onPlaced }) => {
  const [mode, setMode] = useState<'pitch' | 'place'>('pitch');

  return (
    <Dialog
      title={mode === 'pitch' ? 'Pitch an event' : 'Add an event'}
      subtitle={start === 'any' && room === 'any' ? 'pick a time and room, or leave them to us' : `${start === 'any' ? 'any time' : start} · ${roomLabel(room)}`}
      onClose={onClose}
    >
      {isAdmin && (
        <div className="yas-dialog-tabs" role="tablist">
          <button type="button" role="tab" aria-selected={mode === 'pitch'} onClick={() => setMode('pitch')}>pitch</button>
          <button type="button" role="tab" aria-selected={mode === 'place'} onClick={() => setMode('place')}>add to timetable</button>
        </div>
      )}

      {mode === 'pitch' ? (
        <>
          <p className="yas-form-note">
            Your pitch is posted to the YAS27 message board for everyone to see. The organisers will
            place accepted events on the timetable.
          </p>
          <PitchForm initialStart={start} initialRoom={room} events={events} onCancel={onClose} onSent={onPitched} />
        </>
      ) : (
        <EventEditor
          draft={{ start: start === 'any' ? START_TIMES[0] : start, room: room === 'any' ? ROOMS[0].id : room }}
          onCancel={onClose}
          onSaved={onPlaced}
        />
      )}
    </Dialog>
  );
};

export default SlotDialog;
