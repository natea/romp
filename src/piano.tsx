// The piano across the top of the stage: all 88 keys, lit while they are down. Keys are lit through refs, not React state.
import { useEffect, useRef, useSyncExternalStore } from 'react';
import { midi, onMidi, onNotes } from './midi.ts';

const LOW = 21, HIGH = 108, WHITES = 52; // A0 to C8
let white = 0;
const KEYS = Array.from({ length: HIGH - LOW + 1 }, (_, i) => {
  const note = LOW + i, black = [1, 3, 6, 8, 10].includes(note % 12);
  return { note, black, at: black ? white : white++ }; // a black key sits on the line before white key `at`
});

export const usePianoName = () => useSyncExternalStore(onMidi, () => midi.name);
export const useMidiStatus = () => useSyncExternalStore(onMidi, () => midi.status);

export function Piano() {
  const keys = useRef<(HTMLElement | null)[]>([]);
  useEffect(() => {
    const light = () => KEYS.forEach((k, i) => keys.current[i]?.classList.toggle('on', midi.held.has(k.note)));
    light();
    return onNotes(light);
  }, []);
  return (
    <div className="piano">
      {KEYS.map((k, i) => (
        <i key={k.note} data-note={k.note} className={k.black ? 'black' : 'white'} style={{ left: `${(k.at / WHITES) * 100}%` }} ref={(e) => void (keys.current[i] = e)}>{k.note % 12 === 0 && 'C'}</i>
      ))}
    </div>
  );
}
