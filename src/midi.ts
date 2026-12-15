// The MIDI piano (WEBMIDI.js): which keys are down right now, on any connected keyboard and any channel, and their sound.
// Keyboards may come and go at any time. Nothing here touches React; the piano and the menus subscribe.
import type { Input } from 'webmidi';
import { loadPiano, pianoDown, pianoPedal, pianoUp } from './audio.ts';

type Status = 'off' | 'asking' | 'ready' | 'blocked' | 'unsupported';
export const midi = { status: 'off' as Status, name: '', held: new Set<number>() }; // name: '' = no keyboard connected

const noteFns = new Set<() => void>(), statusFns = new Set<() => void>();
const listen = (to: Set<() => void>) => (fn: () => void) => { to.add(fn); return () => { to.delete(fn); }; };
export const onNotes = listen(noteFns), onMidi = listen(statusFns);
const tell = (fns: Set<() => void>) => fns.forEach((fn) => fn());

function press(note: number, velocity: number) { midi.held.add(note); pianoDown(note, velocity); tell(noteFns); }
function release(note: number) { if (midi.held.delete(note)) { pianoUp(note); tell(noteFns); } }

// Asks the browser for MIDI access (Chrome and Edge show a prompt the first time). Safe to call again after a refusal.
export async function connectMidi() {
  if (midi.status === 'asking' || midi.status === 'ready') return;
  const become = (status: Status) => { midi.status = status; tell(statusFns); };
  if (!('requestMIDIAccess' in navigator)) return become('unsupported');
  become('asking');
  try {
    const { WebMidi } = await import('webmidi');
    const wired = new WeakSet<Input>(); // a keyboard that is unplugged and returns keeps its listeners
    const sync = () => {
      const inputs = WebMidi.inputs.filter((input) => input.state === 'connected');
      for (const input of inputs) {
        if (wired.has(input)) continue;
        wired.add(input);
        input.addListener('noteon', (e) => press(e.note.number, e.note.attack));
        input.addListener('noteoff', (e) => release(e.note.number));
        input.addListener('controlchange', (e) => { if (e.controller.number === 64) pianoPedal((e.rawValue ?? 0) >= 64); }); // the sustain pedal
      }
      midi.name = inputs.map((input) => input.name).join(', ');
      if (inputs.length) void loadPiano(); // the grand piano's samples, only for those who have a piano
      tell(statusFns);
    };
    await WebMidi.enable();
    WebMidi.addListener('connected', sync);
    WebMidi.addListener('disconnected', () => { [...midi.held].forEach(release); pianoPedal(false); sync(); }); // its note-offs will never come
    sync();
    become('ready');
  } catch (err) {
    console.warn('MIDI is not available', err);
    become('blocked');
  }
}
