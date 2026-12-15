// The 16:9 stage: a HUD of DOM text written via refs (nothing per-frame goes through React state), and under it the
// one PlayCanvas canvas. The engine and the game are fetched when the first round starts — the menus never pay for them.
import { createContext, useContext, useEffect, useMemo, useRef, type FC } from 'react';
import { music } from './audio.ts';
import { Piano, usePianoName } from './piano.tsx';
import type { GameModule, GameProps, Hud } from './kit.ts';
export { audio, jingle, say, sfx } from './audio.ts';
export { PLAYER_COLORS, effects, paceSummary } from './pace.ts';
export type { GameProps } from './kit.ts';

// The shell's hook into a running game: a tap or click anywhere on the stage asks to pause, and while paused the
// frame loop stops (so every game's clock stops with it). Context, so no game has to know any of this exists.
export const Shell = createContext({ paused: false, pause: () => {} });

// The shell mounts a game as a component; its code and models are only fetched when it is first played.
// `warm()` starts fetching both ahead of time (the shell calls it on the briefing screen), so "Play" never waits on the network.
export type Playable = FC<GameProps> & { warm: () => void };
export const play = (load: () => Promise<GameModule>): Playable =>
  Object.assign((props: GameProps) => <Stage {...props} load={load} />, { warm: () => { void import('./engine.ts'); void load(); } });

function Stage({ n, stage, mode, team, best, duel, onEnd, load }: GameProps & { load: () => Promise<GameModule> }) {
  const engine = useRef<typeof import('./engine.ts') | null>(null), paused = useRef(false);
  const els = useRef<Record<string, HTMLElement | null>>({}), shown = useRef<Record<string, string>>({});
  const hud = useMemo<Hud>(() => {
    const set = (key: string, text: string) => {
      if (shown.current[key] === text || !els.current[key]) return;
      els.current[key]!.textContent = shown.current[key] = text;
      // New words pop. `scale` (not `transform`) so the centring transforms on these elements are left alone.
      if (text && key !== 'clock' && !key.startsWith('s')) els.current[key]!.animate([{ scale: key === 'big' ? 1.7 : 1.35 }, { scale: 1 }], { duration: 320, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
    };
    // Web Animations API: a full-stage colour wash that fades itself out.
    // Light from the edges, not a sheet over the picture: the middle, where the play is, keeps its contrast.
    const flash = (color: string) => { const bg = `radial-gradient(ellipse at center, transparent 35%, ${color} 105%)`; return els.current.flash?.animate([{ background: bg, opacity: 0.85 }, { background: bg, opacity: 0 }], 380); };
    const shake = (amount = 1) => els.current.stage?.animate(
      Array.from({ length: 7 }, (_, k) => ({ transform: k === 6 ? 'none' : `translate(${(Math.random() - 0.5) * 24 * amount}px, ${(Math.random() - 0.5) * 24 * amount}px)` })), 260);
    let clear = 0;
    const banner = (text: string, ms = 1400) => { set('banner', text); clearTimeout(clear); clear = window.setTimeout(() => set('banner', ''), ms); };
    // Words that rise from where something happened. A small pool of DOM nodes, moved and animated — never created mid-round.
    let next = 0, lastBig: HTMLElement | null = null;
    const pop = (x: number, y: number, text: string, color = '#ffffff', z = 0, size = 1) => {
      const layer = els.current.pops, at = engine.current?.toScreen(x, y, z);
      if (!layer || !at) return;
      const el = layer.children[(next = (next + 1) % layer.children.length)] as HTMLElement;
      el.textContent = text;
      // Kept on screen even when it happens at the edge, so a big word is never cut off.
      el.style.cssText = `left:${Math.min(85, Math.max(15, at[0] * 100))}%;top:${Math.max(size > 1 ? 18 : 6, at[1] * 100)}%;color:${color};font-size:${2.3 * size}rem`;
      if (size <= 1) { el.animate([{ opacity: 0, transform: 'translate(-50%, -30%) scale(0.6)' }, { opacity: 1, transform: 'translate(-50%, -90%) scale(1.15)', offset: 0.2 }, { opacity: 1, transform: 'translate(-50%, -130%) scale(1)', offset: 0.7 }, { opacity: 0, transform: 'translate(-50%, -170%) scale(1)' }], { duration: 850, easing: 'ease-out' }); return; }
      // A big word slams in oversized and tilted, settles with a bounce, holds, and lifts away. One at a time: a new one
      // sends the last one off, and it stays clear of the screen's edges and the score along the top.
      if (lastBig && lastBig !== el) lastBig.getAnimations().forEach((a) => a.cancel());
      lastBig = el; el.style.left = `${Math.min(76, Math.max(24, at[0] * 100))}%`; el.style.top = `${Math.min(80, Math.max(26, at[1] * 100))}%`;
      const tilt = (Math.random() < 0.5 ? -1 : 1) * (6 + Math.random() * 5);
      el.animate([{ opacity: 0, transform: `translate(-50%, -50%) rotate(${tilt * 2}deg) scale(2.2)` }, { opacity: 1, transform: `translate(-50%, -60%) rotate(${tilt}deg) scale(0.92)`, offset: 0.12 }, { opacity: 1, transform: `translate(-50%, -60%) rotate(${tilt}deg) scale(1.05)`, offset: 0.2 }, { opacity: 1, transform: `translate(-50%, -75%) rotate(${tilt}deg) scale(1)`, offset: 0.88 }, { opacity: 0, transform: `translate(-50%, -110%) rotate(${tilt}deg) scale(1.1)` }], { duration: 1200, easing: 'ease-out' });
    };
    const chord: Hud['chord'] = (state, symbol, note, left) => {
      const card = els.current.chord!, was = card.dataset.state;
      els.current.chordBar!.style.transform = `scaleX(${Math.max(0, left)})`;
      if (was === state) return;
      card.dataset.state = state;
      if (state === 'off') return;
      els.current.chordName!.textContent = symbol; els.current.chordNote!.textContent = note;
      if (state !== 'miss') card.animate([{ scale: 1.35 }, { scale: 1 }], { duration: 320, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' });
    };
    // The duel's tug of war: the leader's colour pushes the knot toward the other side; the gap is written under it.
    let was = 0;
    const race = (a: number, b: number) => {
      const bar = els.current.race, gap = els.current.raceGap; if (!bar || !gap) return;
      const d = a - b; if (d === was) return;
      bar.style.setProperty('--split', `${50 + Math.max(-1, Math.min(1, d / 40)) * 46}%`);
      gap.textContent = d ? `+${Math.abs(d)}` : 'Tied!'; els.current.stage!.dataset.lead = d > 0 ? 'a' : d < 0 ? 'b' : ''; // nothing is said until somebody has scored
      els.current.raceKnot?.animate([{ scale: 1.6 }, { scale: 1 }], { duration: 380, easing: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }); was = d;
    };
    return Object.assign(set, { chord, flash, shake, banner, pop, race, p: (kind: 's' | 'h', p: number, text: string) => set(kind + p, text) });
  }, []);
  const piano = usePianoName() !== '', shell = useContext(Shell), finish = useRef(onEnd);
  finish.current = onEnd;
  useEffect(() => { paused.current = shell.paused; engine.current?.pause(shell.paused); }, [shell.paused]);
  useEffect(() => {
    let gone = false;
    const cleanups: (() => void)[] = [];
    void (async () => {
      const [pc, game] = await Promise.all([import('./engine.ts'), load()]);
      if (gone) return;
      engine.current = pc;
      pc.mount(els.current.stage!);
      const tick = await game.default({ n, stage, mode, team, best, duel, hud, scene: pc.begin(game.view), onEnd: (scores, notes) => { if (!gone) finish.current(scores, notes); }, cleanup: (fn) => cleanups.push(fn) });
      if (gone) return;
      pc.run(tick);
      pc.pause(paused.current);
    })().catch((err) => console.error('game failed to start', err));
    return () => { gone = true; music.stop(); cleanups.forEach((fn) => fn()); engine.current?.end(); engine.current?.unmount(); };
  }, []); // eslint-disable-line react-hooks/exhaustive-deps -- a round is mounted once; the shell remounts (key) for the next one
  const el = (key: string, className: string) => <div className={`hud ${className}`} ref={(e) => void (els.current[key] = e)} />;
  return (
    <div className={`stage${piano && !duel ? ' with-piano' : ''}${duel ? ' duel-stage' : ''}`} ref={(e) => void (els.current.stage = e)} onClick={shell.pause}>
      {piano && !duel && <Piano />}
      <div className={n === 1 ? 'hud chord' : 'hud chord duo'} data-state="off" ref={(e) => void (els.current.chord = e)}>
        <small>Play</small><b ref={(e) => void (els.current.chordName = e)} /><span ref={(e) => void (els.current.chordNote = e)} /><i ref={(e) => void (els.current.chordBar = e)} />
      </div>
      {duel && <div className="race" ref={(e) => void (els.current.race = e)}><em>🏃</em><em>🎹</em><b ref={(e) => void (els.current.raceKnot = e)} /><span ref={(e) => void (els.current.raceGap = e)} /></div>}
      {duel && duel.names.map((name, p) => <div key={p} className={`side ${p ? 'p2' : 'p1'}`}><small>{name}</small>{el(`s${p}`, 'score')}<i>👑</i></div>)}
      {el('flash', 'flash')}{el('clock', 'clock')}{el('big', 'big')}{el('banner', 'banner')}
      <div className="pops" ref={(e) => void (els.current.pops = e)}>{Array.from({ length: 14 }, (_, k) => <span key={k} />)}</div>
      {/* A team has one score, in the middle; each player keeps their own hint. */}
      {!duel && el('s0', team ? 'score team' : n === 1 ? 'score solo' : 'score p1')}{el('h0', n === 1 && !duel ? 'hint solo' : 'hint p1')}
      {!duel && n === 2 && !team && el('s1', 'score p2')}{(n === 2 || duel) && el('h1', 'hint p2')}
    </div>
  );
}

