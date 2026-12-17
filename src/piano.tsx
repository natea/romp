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

export function Piano({ focused = false }: { focused?: boolean }) {
  const keys = useRef<(HTMLElement | null)[]>([]);
  // A stable four-octave view covers every duel voicing, including the left-hand bass.
  const visible = focused ? KEYS.filter((k) => k.note >= 36 && k.note <= 84) : KEYS;
  const first = visible[0].at, whites = visible.filter((k) => !k.black).length;
  useEffect(() => {
    const light = () => visible.forEach((k, i) => keys.current[i]?.classList.toggle('on', midi.held.has(k.note)));
    light();
    return onNotes(light);
  }, [focused]);
  return (
    <div className={focused ? 'piano focused' : 'piano'} style={{ '--whites': focused ? whites : WHITES } as React.CSSProperties}>
      {visible.map((k, i) => (
        <i key={k.note} data-note={k.note} className={k.black ? 'black' : 'white'} style={{ left: `${((k.at - first) / whites) * 100}%` }} ref={(e) => void (keys.current[i] = e)}>{focused ? ['C', 'C♯', 'D', 'E♭', 'E', 'F', 'F♯', 'G', 'A♭', 'A', 'B♭', 'B'][k.note % 12] + (k.note % 12 === 0 ? String(Math.floor(k.note / 12) - 1) : '') : k.note % 12 === 0 && 'C'}</i>
      ))}
    </div>
  );
}
