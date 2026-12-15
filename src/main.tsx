// Shell: start → home → briefing (stage, goals) → play → results (stars, XP, badges) → stats / badges.
// Driven by hand, touch or keyboard. A tap or click during a game pauses it and offers the way home.
import { useEffect, useMemo, useRef, useState, type CSSProperties } from 'react';
import { createRoot } from 'react-dom/client';
import { grip, perf, players, setPlayers, sim, startPose, track, tuning, warmTracker } from './pose.ts';
import { DAY_GOAL, load, save, summary, type Session } from './stats.ts';
import { BADGES, CHALLENGE_XP, STAGES, badgesOf, bestScore, bestStars, dailyChallenges, levelOf, sessionXp, starGoals, starsFor, totalStars, unlockedStage, variantOf, xpOf } from './meta.ts';
import { loadAudio } from './audio.ts';
import { connectMidi, onNotes } from './midi.ts';
import { KEYS, SKILLS } from './duel.ts';
import { useMidiStatus, usePianoName } from './piano.tsx';
import type { Mood } from './lobby.ts';
import { PLAYER_COLORS, Shell, audio, effects, jingle, play, say, sfx, type Playable } from './stage.tsx';
// The public demo includes two games, loaded on demand.
const Slice = play(() => import('./games/slice.ts')), Run = play(() => import('./games/run.ts'));
warmTracker(); // the tracker loads while the title is up, so Start only has to open the camera

type GameMode = { id: string; name: string; blurb: string }; // id '' is the standard mode
// `team`: the game knows how to be played by two as one team (a shared score); otherwise two players are always rivals.
type Game = { id: string; name: string; icon: string; demos: [string, string][]; tone: [string, string]; blurb: string; how: string; maxPlayers: 1 | 2; Play: Playable; modes?: GameMode[]; team?: boolean; crew?: boolean; duel?: boolean }; // crew: two players are ALWAYS one team (there is no versus)
// The library. A new game = one component + one row here (+ its star goals in meta.ts). maxPlayers 2 only for
// compact-footprint games (PLAN §3); a wide game is still playable by two through "Take turns".
const GAMES: Game[] = [
  { id: 'run', duel: true, name: 'Run', icon: '🏃', demos: [['lean', 'Lean'], ['jump', 'Jump'], ['duck', 'Duck']], tone: ['#ff8a3d', '#ff3d6e'], blurb: 'Endless runner. Lean, jump, duck.', how: 'Lean left or right to change lane. Jump the barrels and duck the beams. Never run into a crate stack. Grab coins and power-ups in the lanes.', maxPlayers: 2, Play: Run },
  { id: 'slice', name: 'Slice', icon: '🍉', demos: [['cut', 'Swipe'], ['combo', 'Three in one'], ['bomb', 'Never a bomb']], tone: ['#3ddc84', '#0e9aa7'], blurb: 'Cut the fruit, dodge the bombs.', how: 'Swipe fast through the fruit. One swing through three or more pays extra, and so does a really hard cut. Glowing bananas are power-ups. Never touch a bomb.', maxPlayers: 2, Play: Slice, team: true,
    modes: [{ id: '', name: 'Arcade', blurb: '60 seconds, power-ups, bombs cost points' }, { id: 'classic', name: 'Classic', blurb: 'Three lives. Drop a fruit or hit a bomb and lose one' }, { id: 'zen', name: 'Zen', blurb: '90 calm seconds, no bombs. A good cool-down' }] },
];
const NAMES = Object.fromEntries(GAMES.map((g) => [g.id, g.name]));
const BADGE_ICON: Record<string, string> = { first: '👟', explorer: '🧭', century: '💯', double: '🔥', streak3: '📅', streak7: '🗓️', streak30: '⚡', stars10: '⭐', stars20: '🌟', stars30: '🌌', flawless: '💎', summit: '🏔️', five: '🖐️', level5: '💪', level10: '🏅', early: '🌅', runner: '🏁' };

const MODES = { solo: 'Solo', together: 'Together', turns: 'Take turns', duel: '🎹 Duel' } as const;
// Chord Duel: one person runs, the other plays the piano; then they swap. Each round's two scores are [runner, musician].
const PACES = ['Gentle', 'Normal', 'Fast'];
type Mode = keyof typeof MODES;
type Reward = { stars: number; xp: number; newBest: boolean; levelUp: number; badges: string[]; challenges: string[] };
type Round = { game: Game; stage: number; mode: string; turn: number; scores: number[]; points: number[]; rewards: Reward[]; notes: string[][] };
type Screen = { at: 'start' | 'home' | 'more' | 'players' | 'quests' | 'stats' | 'badges' | 'tracking' } | { at: 'brief'; game: Game; stage: number; mode: string } | ({ at: 'play' | 'next' | 'results' } & Round);

const vars = (v: Record<string, string | number>) => v as CSSProperties; // CSS custom properties for inline style
const toneOf = (g: Game) => vars({ '--a': g.tone[0], '--b': g.tone[1] });
const Stars = ({ n, of = 3 }: { n: number; of?: number }) => <span className="stars">{'★'.repeat(n)}<i>{'★'.repeat(of - n)}</i></span>;
const Logo = ({ huge = false }) => <span className={huge ? 'logo huge' : 'logo'}>{[...'ROMP'].map((ch, i) => <span key={i} style={vars({ '--i': i })}>{ch}</span>)}</span>;

// Drifting neon blobs and rising shapes behind every menu. Fixed random layout, pure CSS motion.
const BITS = Array.from({ length: 14 }, (_, i) => vars({
  '--x': `${(i * 37) % 100}%`, '--s': `${1.2 + ((i * 7) % 5) * 0.5}rem`, '--r': i % 3 ? '0.4rem' : '50%', '--d': `${14 + (i % 5) * 4}s`, '--w': `${-i * 2.3}s`,
  '--c': ['var(--pink)', 'var(--cyan)', 'var(--yellow)', 'var(--lime)'][i % 4],
}));
const Backdrop = ({ ingame }: { ingame: boolean }) => (
  <div className={ingame ? 'backdrop ingame' : 'backdrop'}>
    <div className="blob a" /><div className="blob b" /><div className="blob c" />
    {!ingame && BITS.map((style, i) => <div key={i} className="bit" style={style} />)}
  </div>
);


// The menus stand in the games' own world (lobby.ts), drawn behind the page; fetched after the first paint.
function World({ mood }: { mood: Mood }) {
  const host = useRef<HTMLDivElement>(null), api = useRef<{ set: (m: Mood) => void } | null>(null), now = useRef(mood);
  now.current = mood;
  useEffect(() => {
    let gone = false, it: { hide: () => void } | null = null;
    void import('./lobby.ts').then((m) => m.lobby()).then((l) => { if (gone) return; it = l; api.current = l; l.set(now.current); l.show(host.current!); document.body.classList.add('live'); }).catch((e) => console.error('menu world failed', e));
    return () => { gone = true; api.current = null; it?.hide(); document.body.classList.remove('live'); };
  }, []);
  useEffect(() => api.current?.set(mood), [JSON.stringify(mood)]); // eslint-disable-line react-hooks/exhaustive-deps
  return <div className="world" ref={host} />;
}
// The player's runner, as a face: player 1 is the girl with the buns and headphones, player 2 the boy with round glasses
// (the same two kids who run in the games), on a badge in the player's colour.
const KID_FACES = [
  { skin: '#e8875a', hair: '#5d5a8c', extra: <><rect x="5" y="15" width="5" height="10" rx="2" fill="#ff8a3d" stroke="#1b1145" strokeWidth="2" /><rect x="30" y="15" width="5" height="10" rx="2" fill="#ff8a3d" stroke="#1b1145" strokeWidth="2" /><circle cx="12" cy="7" r="4.5" fill="#5d5a8c" stroke="#1b1145" strokeWidth="2" /><circle cx="28" cy="7" r="4.5" fill="#5d5a8c" stroke="#1b1145" strokeWidth="2" /></> },
  { skin: '#8a4b2c', hair: '#2a2433', extra: <><circle cx="15" cy="21" r="4.2" fill="#e9e6ff" fillOpacity="0.85" stroke="#1b1145" strokeWidth="1.6" /><circle cx="25" cy="21" r="4.2" fill="#e9e6ff" fillOpacity="0.85" stroke="#1b1145" strokeWidth="1.6" /><line x1="19.2" y1="21" x2="20.8" y2="21" stroke="#1b1145" strokeWidth="1.6" /></> },
];
const Bot = ({ tone, who = 0 }: { tone: string; who?: number }) => {
  const f = KID_FACES[who % KID_FACES.length];
  return (
    <svg className="bot" viewBox="0 0 40 40"><circle cx="20" cy="20" r="18.5" fill={tone} stroke="#1b1145" strokeWidth="2.5" />
      {who % 2 === 0 && f.extra}
      <rect x="9" y="10" width="22" height="22" rx="5" fill={f.skin} stroke="#1b1145" strokeWidth="2.2" /><path d="M8.5 17 V12 a4 4 0 0 1 4 -4 h15 a4 4 0 0 1 4 4 v5 q-4 -4 -11.5 -4 t-11.5 4z" fill={f.hair} stroke="#1b1145" strokeWidth="2" />
      {who % 2 === 0 ? <><path d="M13.5 21 q2 -2.4 4 0" stroke="#1b1145" strokeWidth="2" fill="none" strokeLinecap="round" /><path d="M22.5 21 q2 -2.4 4 0" stroke="#1b1145" strokeWidth="2" fill="none" strokeLinecap="round" /></> : <><circle cx="15" cy="21" r="1.4" fill="#1b1145" /><circle cx="25" cy="21" r="1.4" fill="#1b1145" />{f.extra}</>}
      <path d="M15.5 26 q4.5 3.6 9 0" stroke="#1b1145" strokeWidth="2" fill="#fff" strokeLinejoin="round" /></svg>
  );
};

// Avatar whose ring is the XP bar: it fills toward the next level.
function Player({ sessions, who, tone }: { sessions: Session[]; who: string; tone: string }) {
  const lv = levelOf(xpOf(sessions, who)), s = summary(sessions, who);
  return (
    <span className="player">
      <span className="avatar" style={vars({ '--pct': (100 * lv.into) / lv.span, '--tone': tone })}>{who[0]?.toUpperCase()}<small>Lv {lv.level}</small></span>
      <span className="who">
        <b>{who}</b>
        <span className="dim num">{lv.title} · {lv.span - lv.into} XP to level {lv.level + 1}</span>
        <span className="dim num"><span className="flame">🔥 {s.streak}</span> day streak · {s.today} / {DAY_GOAL} today</span>
      </span>
    </span>
  );
}

// What the tracker actually sees: shoulders, hips and both palms drawn over the live picture, each palm with a
// short trail — hold a hand still and the size of the scribble IS the tracking noise.
function TrackingView() {
  const canvas = useRef<HTMLCanvasElement>(null);
  useEffect(() => {
    grip.want = true; // this screen shows what the hand model reads, so it has to be running here too
    const trails: number[][][] = [[], [], [], []];
    let raf = requestAnimationFrame(function draw() {
      raf = requestAnimationFrame(draw);
      const c = canvas.current!, video = document.querySelector('video')!, g = c.getContext('2d')!;
      c.width = innerWidth; c.height = innerHeight;
      // The picture is shown with object-fit: cover, so frame coordinates map through the same crop.
      const k = Math.max(c.width / (video.videoWidth || 1), c.height / (video.videoHeight || 1));
      const at = ([x, y]: number[]) => [(x - 0.5) * video.videoWidth * k + c.width / 2, (y - 0.5) * video.videoHeight * k + c.height / 2];
      const h = players[0].hands; grip.hand = h[0].seen && (!h[1].seen || h[0].y > h[1].y) ? 0 : 1; // watch the higher hand, like the cursor does
      players.forEach((pl, i) => {
        if (!pl.present || !pl.body.length) return void (trails[i * 2].length = trails[i * 2 + 1].length = 0);
        const [ls, rs, lh, rh, lp, rp] = [pl.body[11], pl.body[12], pl.body[23], pl.body[24], ...pl.palms].map(at);
        g.strokeStyle = g.fillStyle = PLAYER_COLORS[i]; g.lineWidth = 5; g.lineJoin = 'round';
        g.beginPath(); g.moveTo(ls[0], ls[1]); g.lineTo(rs[0], rs[1]); g.lineTo(rh[0], rh[1]); g.lineTo(lh[0], lh[1]); g.closePath(); g.stroke();
        [lp, rp].forEach((palm, h) => {
          const trail = trails[i * 2 + h];
          if (!pl.hands[h].seen) return void (trail.length = 0);
          trail.push(palm); if (trail.length > 45) trail.shift();
          g.lineWidth = 3; g.strokeStyle = '#ffe14d'; g.beginPath(); trail.forEach(([x, y], n) => (n ? g.lineTo(x, y) : g.moveTo(x, y))); g.stroke();
          g.fillStyle = '#ffe14d'; g.beginPath(); g.arc(palm[0], palm[1], 14, 0, 7); g.fill();
        });
      });
    });
    return () => { cancelAnimationFrame(raf); grip.want = false; };
  }, []);
  return <canvas ref={canvas} style={{ position: 'fixed', inset: 0, pointerEvents: 'none' }} />;
}

function CountUp({ to }: { to: number }) {
  const [v, setV] = useState(0);
  useEffect(() => {
    const t0 = performance.now();
    let raf = requestAnimationFrame(function step(now) {
      const k = Math.min(1, (now - t0) / 900);
      setV(Math.round(to * (1 - (1 - k) ** 3)));
      if (k < 1) raf = requestAnimationFrame(step);
    });
    return () => cancelAnimationFrame(raf);
  }, [to]);
  return <>{v}</>;
}

function Confetti() {
  const bits = useMemo(() => Array.from({ length: 80 }, (_, i) => vars({
    '--x': `${Math.random() * 100}%`, '--d': `${2.2 + Math.random() * 2}s`, '--w': `${Math.random() * 1.2}s`, '--sway': `${(Math.random() - 0.5) * 30}vw`, '--spin': `${(Math.random() - 0.5) * 1800}deg`,
    '--c': ['var(--pink)', 'var(--cyan)', 'var(--yellow)', 'var(--lime)', 'var(--orange)', 'var(--violet)'][i % 6],
  })), []);
  return <div className="confetti">{bits.map((style, i) => <i key={i} style={style} />)}</div>;
}

// The pointer is P1's higher hand. You press by CLOSING YOUR FIST over a button (pose.ts `grip`: a hand model looks at
// the palm, in menus only). If the hand model cannot see a hand — too far, too dark — for a few seconds, holding still
// over a button presses it instead, so nobody is ever stuck. It stays calm three ways: it glides, it only switches
// hands when the other is clearly higher, and once on a button it sticks until it leaves by a margin — closing a fist
// shifts the palm a little, and that must not slide you off the button you were aiming at.
const DWELL = 1500, STICKY = 40, BLIND_AFTER = 4000;
const pressMode = () => { try { return localStorage.getItem('romp.press') === 'hold' ? 'hold' : 'fist'; } catch { return 'fist'; } };
//
// Hands on a mouse or a piano are in view too, and curled fingers or a hand at rest would press whatever card they happen
// to be over. So using either puts the pointer to sleep, until a hand is raised well above the shoulders for a moment.
// A touch does not: you tap Start on the tablet, step back, and point.
const WAKE = 300; // ms a hand must stay raised
let asleep = false;
if (!sim) { // in ?sim the mouse is the hand
  const sleep = () => { asleep = true; };
  for (const type of ['pointerdown', 'pointermove'] as const)
    addEventListener(type, (e) => { if (e.pointerType === 'mouse' && (type === 'pointerdown' || Math.abs(e.movementX) + Math.abs(e.movementY) > 3)) sleep(); });
  onNotes(sleep);
}
function HandCursor() {
  const el = useRef<HTMLDivElement>(null), wake = useRef<HTMLDivElement>(null);
  useEffect(() => {
    const fistMode = pressMode() === 'fist';
    let raf = 0, target: HTMLButtonElement | null = null, since = 0, last = 0, which = 1, x = NaN, y = NaN, shownAt = 0, raised = 0;
    // Pressing with a fist, done properly:
    //  · Closing the hand MOVES it — the palm point is built from the wrist and knuckles, and knuckles travel as fingers
    //    curl — so the pointer used to lurch just before the press, sometimes onto the neighbouring button. The pointer
    //    therefore remembers where it has been, and the moment the fingers start to curl it is held where it was a
    //    fifth of a second earlier — before the hand began to close. The press lands there too.
    //  · One fist is one press. The pointer must see an OPEN hand for a moment before a fist can press again (`armed`),
    //    so a fist that is still closed when the next screen appears, or that the hand model loses and finds again,
    //    cannot press whatever happens to be underneath.
    const trail: { t: number; x: number; y: number; target: HTMLButtonElement | null }[] = [];
    let armed = false, openSince = 0, holdUntil = 0, pin = { x: 0, y: 0, target: null as HTMLButtonElement | null }, curlWas = 9, readAt = 0;
    grip.want = fistMode;
    const loop = (now: number) => {
      raf = requestAnimationFrame(loop);
      const dt = Math.min(0.05, (now - last) / 1000), hands = players[0].hands;
      last = now;
      const other = 1 - which;
      if (hands[other].seen && (!hands[which].seen || hands[other].y > hands[which].y + 0.3)) which = other;
      grip.hand = which;
      const hand = hands[which], seen = players[0].present && hand.seen;
      raised = asleep && seen && hand.y > tuning.handUp ? raised || now : 0;
      if (raised && now - raised > WAKE) asleep = false;
      const on = seen && !asleep;
      el.current!.style.display = on ? '' : 'none';
      wake.current!.style.display = seen && asleep ? '' : 'none';
      if (!on) { // forget everything, so nothing from before can press when the hand comes back
        target?.classList.remove('hot');
        target = null; x = NaN; shownAt = 0; armed = false; openSince = 0; holdUntil = 0; trail.length = 0;
        return;
      }
      shownAt ||= now;
      const at = hand, tx = ((at.x + 1) / 2) * innerWidth, ty = ((1 - at.y) / 2) * innerHeight;
      // Gentle when it is nearly there (a hand held over a button must not shiver), quick when there is ground to cover.
      const k = Number.isNaN(x) ? 1 : 1 - Math.exp(-dt * (7 + 26 * Math.min(1, Math.hypot(tx - x, ty - y) / (innerHeight * 0.14))));
      x = (Number.isNaN(x) ? tx : x) + (tx - (Number.isNaN(x) ? tx : x)) * k;
      y = (Number.isNaN(y) ? ty : y) + (ty - (Number.isNaN(y) ? ty : y)) * k;
      // A new reading from the hand model: are the fingers starting to curl? (a sharp drop, or already past "open")
      if (fistMode && grip.seenAt !== readAt) {
        readAt = grip.seenAt;
        if ((curlWas - grip.curl > 0.22 || grip.curl < tuning.openAt) && now > holdUntil) { pin = trail.find((q) => now - q.t <= 200) ?? { x, y, target }; holdUntil = now + 420; }
        curlWas = grip.curl;
      }
      const holding = now < holdUntil || (fistMode && grip.closed && performance.now() - grip.seenAt < BLIND_AFTER);
      if (holding) { x = pin.x; y = pin.y; } // stay put while the hand closes, and for as long as it is a fist
      else { trail.push({ t: now, x, y, target }); while (trail.length && now - trail[0].t > 450) trail.shift(); }
      el.current!.style.transform = `translate(${x}px, ${y}px)`;

      const r = target?.isConnected ? target.getBoundingClientRect() : null;
      const held = r && x > r.left - STICKY && x < r.right + STICKY && y > r.top - STICKY && y < r.bottom + STICKY;
      const over = held ? target : (document.elementFromPoint(x, y)?.closest('button:not(:disabled)') as HTMLButtonElement | null);
      if (over !== target) {
        target?.classList.remove('hot');
        over?.classList.add('hot');
        if (over) sfx('tick', { vol: 0.35 });
        target = over;
        since = now;
      }
      // Fist: press on the moment the hand closes. A fist that was already closed when it arrived does not count.
      const sees = fistMode && performance.now() - grip.seenAt < BLIND_AFTER, closed = sees && grip.closed;
      el.current!.classList.toggle('closed', closed);
      el.current!.classList.toggle('fist', sees);
      if (sees && !grip.closed) { openSince ||= now; if (now - openSince > 180) armed = true; } else openSince = 0;
      if (closed && armed) {
        armed = false;
        const aim = pin.target?.isConnected && now < holdUntil + 400 ? pin.target : target; // where the pointer was before the hand began to close
        if (aim && !aim.disabled) aim.click();
      }
      // Dwell: only in "hold" mode, or while the hand model is blind (and then only after giving it time to find the hand).
      const dwell = !fistMode || (!sees && now - shownAt > BLIND_AFTER);
      const p = dwell && target ? Math.min(1, Math.max(0, (now - since) / DWELL)) : 0;
      el.current!.style.setProperty('--p', String(p));
      if (p === 1) { target!.click(); since = now + DWELL; } // pause before it can re-fire
    };
    raf = requestAnimationFrame(loop);
    return () => { cancelAnimationFrame(raf); target?.classList.remove('hot'); grip.want = false; };
  }, []);
  return <><div className="cursor" ref={el} style={{ display: 'none' }} /><div className="wake" ref={wake} style={{ display: 'none' }}>✋ Raise a hand to point</div></>;
}

// Where the camera sees you, without showing the camera: a little frame with a stick figure per player, drawn from
// the tracked joints, plus a word of guidance when the framing is off. Big in the menus, tiny in a corner in play.
const BONES = [[11, 12], [11, 13], [13, 15], [12, 14], [14, 16], [11, 23], [12, 24], [23, 24], [23, 25], [25, 27], [24, 26], [26, 28]];
function Presence({ small }: { small: boolean }) {
  const canvas = useRef<HTMLCanvasElement>(null), note = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let raf = requestAnimationFrame(function draw() {
      raf = requestAnimationFrame(draw);
      const c = canvas.current!, g = c.getContext('2d')!, W = (c.width = c.clientWidth * 2), H = (c.height = c.clientHeight * 2);
      let say = sim ? '' : 'Step into view';
      players.forEach((pl, i) => {
        if (!pl.present || !pl.body.length) return;
        const b = pl.body, seen = (k: number) => b[k][2] > 0.5;
        // A glowing mannequin rather than a wire skeleton: a filled torso, round limbs that taper, a head, all lit in the player's colour.
        const tone = PLAYER_COLORS[i], unit = Math.hypot((b[11][0] - b[12][0]) * W, (b[11][1] - b[12][1]) * H) || H * 0.1, at = (k: number) => [b[k][0] * W, b[k][1] * H] as const;
        g.lineCap = g.lineJoin = 'round'; g.shadowColor = tone; g.shadowBlur = unit * 0.5; g.strokeStyle = g.fillStyle = tone;
        if ([11, 12, 23, 24].every(seen)) { g.beginPath(); g.moveTo(...at(11)); g.lineTo(...at(12)); g.lineTo(...at(24)); g.lineTo(...at(23)); g.closePath(); g.lineWidth = unit * 0.34; g.stroke(); g.fill(); }
        for (const [a, z] of BONES) if (seen(a) && seen(z) && !(a === 11 && z === 12) && !(a === 23 && z === 24)) { g.lineWidth = unit * (a >= 23 ? 0.36 : 0.28) * (z >= 25 || z === 15 || z === 16 ? 0.8 : 1); g.beginPath(); g.moveTo(...at(a)); g.lineTo(...at(z)); g.stroke(); }
        g.beginPath(); g.arc(b[0][0] * W, b[0][1] * H - unit * 0.05, unit * 0.42, 0, 7); g.fill();
        g.shadowBlur = 0; g.fillStyle = '#ffffff';
        for (const k of [15, 16, 27, 28]) if (seen(k)) { g.beginPath(); g.arc(...at(k), unit * 0.17, 0, 7); g.fill(); } // hands and feet: what the games read
        if (i) return;
        const width = Math.hypot(b[11][0] - b[12][0], b[11][1] - b[12][1]), mid = (b[11][0] + b[12][0]) / 2;
        say = !seen(27) && !seen(28) ? 'Step back — I cannot see your feet' : b[0][1] < 0.04 ? 'Step back — your head is cut off' : width < 0.05 ? 'Come a little closer'
          : mid < 0.2 ? 'Move right' : mid > 0.8 ? 'Move left' : '';
      });
      if (note.current && note.current.textContent !== say) note.current.textContent = say;
      c.parentElement!.classList.toggle('empty', !say && !players.some((pl) => pl.present && pl.body.length)); // nothing to show: no empty box in the corner
    });
    return () => cancelAnimationFrame(raf);
  }, []);
  return <div className={small ? 'presence small' : 'presence'}><canvas ref={canvas} /><span ref={note} /></div>;
}

function Fps() {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((v) => v + 1), 1000); return () => clearInterval(id); }, []);
  return <>tracker {perf.delegate} · {perf.fps.toFixed(0)} fps · {track.lag.toFixed(0)} ms</>;
}
// Is the MIDI piano there? Press to ask again after refusing access.
function PianoStatus() {
  const status = useMidiStatus(), name = usePianoName();
  const text = name || { off: 'Connect piano', asking: 'Allow MIDI…', ready: 'Plug in a piano', blocked: 'MIDI blocked', unsupported: 'No MIDI here' }[status];
  return <button className="piano-status" title={text} onClick={() => void connectMidi()}><em>🎹</em>{text}</button>;
}
function TrackerDetail() {
  const [, tick] = useState(0);
  useEffect(() => { const id = setInterval(() => tick((v) => v + 1), 500); return () => clearInterval(id); }, []);
  const blind = performance.now() - grip.seenAt > 1500;
  return <>camera {track.camFps.toFixed(0)} fps · frames {track.frames === 'direct' ? 'direct' : `copied ${track.grabMs.toFixed(0)} ms`} · model {track.modelMs.toFixed(0)} ms{track.fps2 > 0.5 ? ` · player two's tracker (${track.partner}) ${track.fps2.toFixed(0)} fps, ${track.model2.toFixed(0)} ms` : ''} · hand: {blind ? 'not found' : `${grip.closed ? 'FIST' : 'open'} (curl ${grip.curl.toFixed(2)})`}</>;
}

function App() {
  const video = useRef<HTMLVideoElement>(null);
  const [screen, setScreen] = useState<Screen>({ at: 'start' });
  const [error, setError] = useState('');
  const [db, setDb] = useState(load);
  const [who, setWho] = useState([0, 1]); // profile index per player slot
  const [mode, setMode] = useState<Mode>('solo');
  const [fx, setFx] = useState(effects.on);
  const [paused, setPaused] = useState(false), piano = usePianoName() !== '';
  const [coop, setCoop] = useState(true); // two players: one team by default — it is what brings a couple back; rivals by choice
  const [duelSkill, setDuelSkill] = useState([0, 0]), [duelLevel, setDuelLevel] = useState([0, 0]), [duelPace, setDuelPace] = useState([1, 1]); // per person: what they practise at the piano, the key (one past the last: all of them in turn), and the track's pace (a stage) when they run
  const [sheet, setSheet] = useState(''), [duelTab, setDuelTab] = useState<'piano' | 'key' | 'pace'>('piano'), before = useRef<Mode>('solo'); // an open options sheet; where Duel was entered from
  const duel = mode === 'duel';
  const n = mode === 'together' ? 2 : 1; // bodies tracked at once; "turns" is two people, one at a time
  const energy0 = useRef([0, 0]);
  const name = (slot: number) => db.profiles[who[slot]];

  useEffect(() => { // every button press clicks, whoever pressed it: finger, mouse or hand
    const click = (e: MouseEvent) => (e.target as Element).closest?.('button') && sfx('click', { vol: 0.5 });
    addEventListener('click', click);
    return () => removeEventListener('click', click);
  }, []);

  // Pause: stop the frame loop (Shell context) and the audio clock, so rhythm games freeze too.
  const shell = useMemo(() => ({ paused, pause: () => { setPaused(true); void audio().suspend(); } }), [paused]);
  const resume = () => { setPaused(false); void audio().resume(); };
  useEffect(() => {
    const key = (e: KeyboardEvent) => e.key === 'Escape' && shell.pause();
    addEventListener('keydown', key);
    return () => removeEventListener('keydown', key);
  }, [shell]);

  const update = (next: typeof db) => { save(next); setDb(next); };
  const go = (s: Screen) => {
    if (s.at === 'play') energy0.current = players.map((p) => p.energy);
    if (s.at === 'brief') s.game.Play.warm();
    if (s.at !== 'brief') setSheet(''); // fetch the renderer and this game's code while the player reads how to play
    setScreen(s);
  };
  const chooseMode = (m: Mode) => { setMode(m); setPlayers(m === 'together' ? 2 : 1); };
  // Tracker settings live in localStorage and are read when the tracker starts, so changing one restarts the app.
  const setTracker = (key: string, value: string) => { try { localStorage.setItem(key, value); } catch { /* private mode */ } location.reload(); };
  const toggleFx = () => { effects.on = !fx; setFx(!fx); try { localStorage.setItem('romp.fx', fx ? 'off' : 'on'); } catch { /* private mode */ } };
  const start = async () => {
    // Fullscreen first: it needs the tap's user-activation, which is gone once the camera prompt and model load finish.
    try { void document.documentElement.requestFullscreen().catch(() => {}); } catch { /* not supported — play windowed */ }
    void audio().resume(); // same reason: games are later started by a hand-dwell, which is not a user gesture
    void loadAudio(); // samples decode in the background; until then sounds fall back to synth blips
    try { await startPose(video.current!); } catch (e) {
      return setError(`Camera or tracker failed: ${(e as Error).message}. Allow the camera — and if this is the http://192.168… address, add it under chrome://flags → “Insecure origins treated as secure” first.`);
    }
    void connectMidi(); // after the camera, so the browser asks one thing at a time; without a piano nothing changes
    go({ at: 'home' });
  };
  // Two people on stage play as one team where the game knows how; what they score is then kept apart from solo scores.
  const teamOf = (game: Game) => n === 2 && !!game.team && (coop || !!game.crew);
  const finish = (run: Round, gameScores: number[], gameNotes: string[][] = []) => {
    const team = teamOf(run.game), variant = variantOf(run.mode, team);
    const earned = gameScores.map((_, i) => Math.round((players[i].energy - energy0.current[i]) / tuning.energyPerPoint));
    let scores = [...run.scores, ...gameScores], points = [...run.points, ...earned], notes = [...run.notes, ...gameScores.map((_, i) => gameNotes[i] ?? [])];
    if (duel) { // from [runner, musician] to people, added to what each scored in the other seat; only running earns activity points
      const seat = (who: number) => (who === run.turn ? 0 : 1);
      scores = [0, 1].map((who) => (run.scores[who] ?? 0) + gameScores[seat(who)]);
      points = [0, 1].map((who) => (run.points[who] ?? 0) + (seat(who) === 0 ? earned[0] : 0));
      notes = [0, 1].map((who) => [...(run.notes[who] ?? []), ...(gameNotes[seat(who)] ?? [])]);
    }
    if ((mode === 'turns' || duel) && run.turn === 0) return go({ ...run, at: 'next', turn: 1, scores, points, notes });

    // Book the round one player at a time, comparing each player's progress before and after their own row lands.
    const t = Date.now(), id = run.game.id;
    let sessions = db.sessions;
    const rewards = scores.map((score, i): Reward => {
      const me = name(i), best = bestScore(sessions, me, id, run.stage, variant), level = levelOf(xpOf(sessions, me)).level;
      const hadBadges = badgesOf(sessions, me, t), hadDone = dailyChallenges(sessions, me, NAMES, t).filter((c) => c.done).map((c) => c.id);
      const stars = starsFor(id, run.stage, score, variant), newBest = score > best;
      const xp = sessionXp({ points: points[i], stars, stage: run.stage, newBest });
      sessions = [...sessions, { t, game: id, who: me, score, points: points[i], stage: run.stage, stars, xp, ...(variant ? { variant } : {}) }];
      const challenges = dailyChallenges(sessions, me, NAMES, t).filter((c) => c.done && !hadDone.includes(c.id));
      sessions = [...sessions, ...challenges.map((c) => ({ t, game: `bonus:${c.id}`, who: me, score: 0, points: 0, xp: CHALLENGE_XP }))];
      const levelNow = levelOf(xpOf(sessions, me)).level;
      return { stars, xp: xp + challenges.length * CHALLENGE_XP, newBest, levelUp: levelNow > level ? levelNow : 0, badges: badgesOf(sessions, me, t).filter((b) => !hadBadges.includes(b)), challenges: challenges.map((c) => c.text) };
    });
    update({ ...db, sessions });
    go({ ...run, at: 'results', scores, points, rewards, notes });
    rewards.forEach((r) => Array.from({ length: r.stars }, (_, k) => setTimeout(() => sfx('select', { vol: 0.8, rate: 1 + k * 0.25, jitter: 0 }), 500 + k * 350))); // one chime per star as it pops

    if (rewards.some((r) => r.stars)) jingle('win');
    if (rewards.some((r) => r.levelUp)) say('level_up');
    else if (rewards.some((r) => r.challenges.length)) say('mission_completed');
    else if (rewards.some((r) => r.newBest)) say('new_highscore');
    else if (scores.length === 2 && scores[0] === scores[1] && !team) say('its_a_tie');
    else if (rewards.some((r) => r.stars === 3)) say('congratulations');
  };
  const play = (game: Game, stage: number, gameMode: string) => go({ at: 'play', game, stage, mode: gameMode, turn: 0, scores: [], points: [], rewards: [], notes: [] });
  const cycle = (slot: number) => setWho((w) => w.map((v, i) => (i === slot ? (v + 1) % db.profiles.length : v)));
  const rename = (slot: number) => {
    const old = name(slot), next = prompt('Name', old)?.trim();
    if (!next || next === old || db.profiles.includes(next)) return;
    update({ profiles: db.profiles.map((p) => (p === old ? next : p)), sessions: db.sessions.map((s) => (s.who === old ? { ...s, who: next } : s)) });
  };

  const slots = mode === 'solo' ? [0] : [0, 1];
  const clash = slots.length === 2 && who[0] === who[1];
  // A stage is open if any of the people about to play has opened it.
  const open = (game: Game, gameMode = '') => Math.max(...slots.map((i) => unlockedStage(db.sessions, name(i), game.id, variantOf(gameMode, teamOf(game)))));
  const party = screen.at === 'results' && screen.rewards.some((r) => r.stars === 3 || r.levelUp || r.newBest);
  const home = () => { setSheet(''); if (duel) chooseMode(before.current); go({ at: 'home' }); };
  const pickDuel = () => { if (!duel) before.current = mode; chooseMode('duel'); setWho((w) => (w[0] === w[1] ? [w[0], (w[0] + 1) % db.profiles.length] : w)); go({ at: 'brief', game: GAMES[0], stage: 1, mode: 'duel' }); };
  const mood: Mood = screen.at === 'results' ? { shot: 'podium', two: screen.scores.length === 2, cheer: party || screen.rewards.some((r) => r.stars > 0), winner: screen.scores.length === 2 && !teamOf(screen.game) && screen.scores[0] !== screen.scores[1] ? (screen.scores[0] > screen.scores[1] ? 0 : 1) : -1 }
    : screen.at === 'next' ? { shot: 'swap', two: true } : screen.at === 'start' ? { shot: 'title' } : { shot: 'sky' };
  const back = (to = home) => <button className="back" onClick={to}>← Back</button>;
  return (
    <Shell.Provider value={shell}>
      <video className={screen.at === 'tracking' ? 'mirror bright' : 'mirror'} ref={video} muted playsInline />
      {screen.at !== 'tracking' && <Backdrop ingame={screen.at === 'play'} />}
      {screen.at !== 'tracking' && screen.at !== 'play' && <World mood={mood} />}
      {screen.at === 'start' && (
        <div className="screen title">
          <div className="title-side">
            <Logo huge />
            <p className="loud tagline">Move to play!</p>
            <button className="primary giant" onClick={start}>Start</button>
            {error && <p className="error">{error}</p>}
          </div>
          <div className="tips">{['📺 Tablet under the TV', '🚶 Step back: show your feet', '✊ Point, then make a fist'].map((t) => <span key={t}>{t}</span>)}</div>
          <small className="credit">Romp demo · original game by @yem.cube on Instagram</small>
        </div>
      )}
      {screen.at === 'home' && (
        <div className="screen home">
          <div className="bar"><Logo /><h1 className="loud grow">Pick a game!</h1><button className="chip" onClick={() => go({ at: 'more' })}>☰ More</button></div>
          <div className="cards">
            {GAMES.filter((g) => g.maxPlayers >= n).map((g, i) => (
              <button className="card" key={g.id} style={{ ...toneOf(g), ...vars({ '--i': i }) }} disabled={clash} onClick={() => go({ at: 'brief', game: g, stage: open(g), mode: '' })}>
                <span className="view" data-view={g.id} />
                <span className="tag num">Stage {open(g)} <Stars n={bestStars(db.sessions, name(0), g.id, open(g))} /></span>
                <b className="loud">{g.name}</b>
              </button>
            ))}
            <button className="card" style={{ ...vars({ '--a': '#8b5cf6', '--b': '#ec4899', '--i': 2 }) }} onClick={pickDuel}>
              <span className="view" data-view="duel" />
              <span className="tag">{piano ? '🎹 2 players' : '🎹 Needs a piano'}</span>
              <b className="loud">Duel</b>
            </button>
          </div>
          <div className="who">
            <div className="seg big">
              {(['solo', 'together', 'turns'] as Mode[]).map((m) => <button key={m} aria-pressed={mode === m} onClick={() => chooseMode(m)}><span className="bots">{(m === 'solo' ? [0] : [0, 1]).map((k) => <Bot key={k} who={k} tone={PLAYER_COLORS[k]} />)}</span>{MODES[m]}</button>)}
            </div>
            <button className="chip players" onClick={() => go({ at: 'players' })}>{slots.map((i) => <span key={i}><Bot who={i} tone={PLAYER_COLORS[i]} />{name(i)}</span>)}</button>
          </div>
          {clash && <p className="error center">Pick two different players: press the names.</p>}
        </div>
      )}
      {screen.at === 'more' && (
        <div className="screen">
          <div className="bar">{back()}<h1 className="loud grow">More</h1></div>
          <div className="tiles">
            <button onClick={() => go({ at: 'players' })}><em>🙋</em>Players</button>
            <button onClick={() => go({ at: 'quests' })}><em>🎯</em>Quests</button>
            <button onClick={() => go({ at: 'badges' })}><em>🏅</em>Badges</button>
            <button onClick={() => go({ at: 'stats' })}><em>📊</em>Stats</button>
            <PianoStatus />
            <button onClick={() => go({ at: 'tracking' })}><em>🎯</em>Tracking</button>
            <button onClick={toggleFx}><em>✨</em>Glow {fx ? 'on' : 'off'}</button>
          </div>
          <p className="dim center num"><Fps /></p>
        </div>
      )}
      {screen.at === 'players' && (
        <div className="screen">
          <div className="bar">{back(() => go({ at: 'home' }))}<h1 className="loud grow">Who is playing?</h1></div>
          <div className="people">
            {[0, 1].map((i) => (
              <div className="panel person" key={i} style={vars({ '--tone': PLAYER_COLORS[i] })}>
                <h2>Player {i + 1}</h2>
                <Player sessions={db.sessions} who={name(i)} tone={PLAYER_COLORS[i]} />
                <div className="row"><button onClick={() => cycle(i)}>Switch</button><button onClick={() => rename(i)}>Rename</button></div>
              </div>
            ))}
          </div>
          {clash && <p className="error center">Pick two different players.</p>}
        </div>
      )}
      {screen.at === 'quests' && (
        <div className="screen">
          <div className="bar">{back(() => go({ at: 'more' }))}<h1 className="loud grow">Today's quests · {name(0)}</h1></div>
          <div className="panel quests">
            {dailyChallenges(db.sessions, name(0), NAMES).map((c) => (
              <div key={c.id} className={c.done ? 'quest done' : 'quest'}>
                <span className="tick">{c.done ? '✓' : ''}</span>
                <span className="what num">{c.text} <span className="dim">{c.have} / {c.goal}</span></span>
                <span className="xp">+{CHALLENGE_XP} XP</span>
                <span className="meter"><i style={{ width: `${(100 * c.have) / c.goal}%` }} /></span>
              </div>
            ))}
          </div>
        </div>
      )}
      {screen.at === 'brief' && !duel && (() => {
        const { game } = screen, team = teamOf(game), variant = variantOf(screen.mode, team), opened = open(game, screen.mode), stars = bestStars(db.sessions, name(0), game.id, screen.stage, variant);
        const summary = [`Stage ${screen.stage}`, game.modes?.find((m) => m.id === screen.mode)?.name, n === 2 && game.team && !game.crew ? (coop ? 'Team' : 'Versus') : ''].filter(Boolean).join(' · ');
        return (
          <div className="screen howto" style={toneOf(game)}>
            <div className="bar">{back()}<h1 className="loud grow">{game.name}</h1></div>
            <div className="demos">{game.demos.map(([view, word], i) => <div className="demo" key={view} style={vars({ '--i': i })}><span className="view" data-view={view} /><b className="loud">{word}</b></div>)}</div>
            <div className="go">
              <button className="chip" onClick={() => setSheet('options')}>⚙️ {summary} <Stars n={stars} /></button>
              <button className="primary giant" onClick={() => play(game, Math.min(screen.stage, opened), screen.mode)}>Play</button>
              {piano ? <span className="chip quiet">🎹 Play the chord on screen for bonus points</span> : <span className="chip quiet num">Best {bestScore(db.sessions, name(0), game.id, screen.stage, variant)}</span>}
            </div>
            {sheet === 'options' && (
              <div className="sheet" onClick={(e) => e.target === e.currentTarget && setSheet('')}>
                <div className="panel">
                  <h2 className="loud">Stage</h2>
                  <div className="path">
                    {Array.from({ length: STAGES }, (_, k) => k + 1).map((st) => (
                      <span key={st} className="row" style={{ gap: 0 }}>
                        {st > 1 && <span className={st <= opened ? 'link open' : 'link'} />}
                        <button className="node" aria-pressed={screen.stage === st} disabled={st > opened} onClick={() => go({ ...screen, stage: st })}>
                          {st > opened ? '🔒' : st}
                          {st <= opened && <small><Stars n={bestStars(db.sessions, name(0), game.id, st, variant)} /></small>}
                        </button>
                      </span>
                    ))}
                  </div>
                  <div className="goals num">{starGoals(game.id, screen.stage, variant).map((goal, k) => <span className="goal" key={k}><Stars n={k + 1} /> {goal}</span>)}</div>
                  <p className="dim">Two stars open the next stage · best here {bestScore(db.sessions, name(0), game.id, screen.stage, variant)}</p>
                  {game.modes && <div className="seg big">{game.modes.map((m) => <button key={m.id} aria-pressed={screen.mode === m.id} onClick={() => go({ ...screen, mode: m.id, stage: Math.min(screen.stage, open(game, m.id)) })}>{m.name}</button>)}</div>}
                  {game.modes && <p className="dim">{game.modes.find((m) => m.id === screen.mode)?.blurb}</p>}
                  {n === 2 && game.team && !game.crew && <><div className="seg big"><button aria-pressed={coop} onClick={() => setCoop(true)}>🤝 Team</button><button aria-pressed={!coop} onClick={() => setCoop(false)}>⚔️ Versus</button></div><p className="dim">{team ? 'One shared score: you win or lose together' : 'Highest score wins'}</p></>}
                  <button className="primary" onClick={() => setSheet('')}>Done</button>
                </div>
              </div>
            )}
          </div>
        );
      })()}
      {screen.at === 'brief' && duel && (() => {
        const runner = 0, musician = 1, edit = sheet.startsWith('duel') ? +sheet.slice(4) : -1;
        const sumUp = (i: number) => `${SKILLS[duelSkill[i]]} · ${[...KEYS.map((key) => key.home), 'All keys'][duelLevel[i]]} · ${PACES[duelPace[i] - 1]}`;
        return (
          <div className="screen howto duel">
            <div className="bar">{back()}<h1 className="loud grow">Chord Duel</h1></div>
            <div className="demos two">
              {[[runner, 'run', 'runs first'], [musician, 'keys', 'plays first']].map(([i, view, role]) => (
                <div className="demo" key={view as string} style={vars({ '--tone': PLAYER_COLORS[i as number] })}>
                  <span className="view" data-view={view} />
                  <b className="loud">{name(i as number)} <small>{role}</small></b>
                  <button className="duel-set chip" onClick={() => setSheet(`duel${i}`)}>⚙️ {sumUp(i as number)}</button>
                </div>
              ))}
            </div>
            <div className="go">
              <span className="chip quiet">Play a note, the runner moves. Then swap!</span>
              {piano ? <button className="primary giant" onClick={() => play(screen.game, 1, 'duel')}>Play</button> : <button className="primary giant" onClick={() => void connectMidi()}>🎹 Connect piano</button>}
              <span className="chip quiet">{piano ? '🎹 Piano ready' : 'Plug in a MIDI piano'}</span>
            </div>
            {edit >= 0 && (
              <div className="sheet" onClick={(e) => e.target === e.currentTarget && setSheet('')}>
                <div className="panel" style={vars({ '--tone': PLAYER_COLORS[edit] })}>
                  <h2 className="loud">{name(edit)}</h2>
                  <div className="seg big tabs">{(['piano', 'key', 'pace'] as const).map((tab) => <button key={tab} aria-pressed={duelTab === tab} onClick={() => setDuelTab(tab)}>{{ piano: '🎹 At the piano', key: '🎼 Key', pace: '🏃 Running' }[tab]}</button>)}</div>
                  <div className="opts">
                    {duelTab === 'piano' && SKILLS.map((s, k) => <button key={s} aria-pressed={duelSkill[edit] === k} onClick={() => setDuelSkill((v) => v.map((old, j) => (j === edit ? k : old)))}>{s}</button>)}
                    {duelTab === 'key' && [...KEYS.map((key) => key.home), 'All keys'].map((s, k) => <button key={s} aria-pressed={duelLevel[edit] === k} onClick={() => setDuelLevel((v) => v.map((old, j) => (j === edit ? k : old)))}>{s}</button>)}
                    {duelTab === 'pace' && PACES.map((s, k) => <button key={s} aria-pressed={duelPace[edit] === k + 1} onClick={() => setDuelPace((v) => v.map((old, j) => (j === edit ? k + 1 : old)))}>{s}</button>)}
                  </div>
                  <button className="primary" onClick={() => setSheet('')}>Done</button>
                </div>
              </div>
            )}
          </div>
        );
      })()}
      {screen.at === 'play' && <screen.game.Play key={screen.turn} n={n} stage={duel ? duelPace[screen.turn] : screen.stage} duel={duel ? { skill: duelSkill[1 - screen.turn], level: duelLevel[1 - screen.turn] % KEYS.length, roam: duelLevel[1 - screen.turn] === KEYS.length, names: [name(screen.turn), name(1 - screen.turn)] } : undefined} mode={screen.mode} team={teamOf(screen.game)} best={bestScore(db.sessions, name(mode === 'turns' ? screen.turn : 0), screen.game.id, screen.stage, variantOf(screen.mode, teamOf(screen.game)))} onEnd={(scores, notes) => finish(screen, scores, notes)} />}
      {screen.at === 'play' && paused && (
        <div className="pause">
          <h1 className="loud">Paused</h1>
          <div className="row">
            <button className="primary giant" onClick={resume}>Keep playing</button>
            <button className="big" onClick={() => { resume(); home(); }}>Home</button>
          </div>
          <p className="loud small">This round will not be saved if you leave.</p>
        </div>
      )}
      {screen.at === 'next' && (
        <div className="screen swap">
          <h1 className="loud huge">Swap!</h1>
          <div className="halves num">{[0, 1].map((i) => <div key={i} style={vars({ '--tone': PLAYER_COLORS[i] })}><b className="loud">{name(i)}</b><span className="loud score">{screen.scores[i] ?? 0}</span></div>)}</div>
          <h2 className="loud">{duel ? `${name(1)} runs · ${name(0)} plays the piano` : `${name(1)}, you are up! ${name(0)}, step out of view.`}</h2>
          <button className="primary giant" onClick={() => go({ ...screen, at: 'play' })}>Ready</button>
        </div>
      )}
      {screen.at === 'results' && (() => {
        const two = screen.scores.length === 2, team = teamOf(screen.game), variant = variantOf(screen.mode, team), goals = starGoals(screen.game.id, screen.stage, variant);
        const title = duel ? 'Chord Duel' : `${screen.game.name}${screen.mode ? ` ${screen.game.modes?.find((m) => m.id === screen.mode)?.name}` : ''} · stage ${screen.stage}`;
        const head = !two ? '' : team ? 'Team score!' : screen.scores[0] === screen.scores[1] ? 'A draw!' : `${name(screen.scores[0] > screen.scores[1] ? 0 : 1)} wins!`;
        const nextStage = !duel && screen.stage < open(screen.game, screen.mode);
        const side = (i: number) => {
          const r = screen.rewards[i], score = screen.scores[i];
          const news = [r.levelUp > 0 && `⬆️ Level ${r.levelUp}!`, r.newBest && '🏆 New best!', ...r.badges.map((b) => `${BADGE_ICON[b]} ${BADGES.find((x) => x.id === b)!.name}`), ...r.challenges.map((c) => `🎯 ${c}`)].filter(Boolean) as string[];
          return (
            <div className="tally" key={i} style={vars({ '--tone': PLAYER_COLORS[i] })}>
              {two && <b className="loud who-name">{name(i)}</b>}
              <p className="loud score num"><CountUp to={score} /></p>
              <div className="bigstars">{[0, 1, 2].map((k) => <span key={k} className={k < r.stars ? 'on' : ''} style={vars({ '--i': k })}>★</span>)}</div>
              {r.stars < 3 && !duel && <p className="loud small num">{goals[r.stars] - score} more for {r.stars + 1} ★</p>}
              {news.length > 0 && <div className="news">{news.slice(0, 2).map((t, k) => <p key={t} className="toast gold" style={vars({ '--i': k })}>{t}</p>)}</div>}
              <p className="dim num">+{r.xp} XP{screen.notes[i]?.length ? ` · ${screen.notes[i][0]}` : ''}</p>
            </div>
          );
        };
        return (
          <div className={two ? 'screen finish two' : 'screen finish'}>
            {party && <Confetti />}
            <span className="chip quiet title-chip">{title}</span>
            {head && <h1 className="loud huge">{head}</h1>}
            <div className="tallies">{(team ? [0] : screen.scores.map((_, i) => i)).map(side)}</div>
            <div className="go">
              <button className={nextStage ? 'big' : 'primary giant'} onClick={() => play(screen.game, screen.stage, screen.mode)}>{nextStage ? 'Again' : 'Play again'}</button>
              {nextStage && <button className="primary giant" onClick={() => play(screen.game, screen.stage + 1, screen.mode)}>Next stage →</button>}
              <button className="big" onClick={home}>Home</button>
            </div>
          </div>
        );
      })()}
      {screen.at === 'tracking' && (
        <div className="screen">
          <TrackingView />
          <div className="row"><h1 className="grow">🎯 Tracking</h1><button className="ghost" onClick={() => go({ at: 'more' })}>← Back</button></div>
          <div className="panel" style={{ maxWidth: '46rem' }}>
            <p className="num"><Fps /></p>
            <p className="dim num">Camera {track.camera || '—'}</p>
            <p className="dim num"><TrackerDetail /></p>
            <p className="dim">This demo uses basic camera tracking. Hold a hand still to see tracking noise; add light if fast movements blur.</p>
            <div className="row">
              <span className="label">Model</span>
              <div className="seg">
                <button aria-pressed={tuning.model === 'full'} onClick={() => setTracker('romp.model', 'full')}>Precise</button>
                <button aria-pressed={tuning.model === 'lite'} onClick={() => setTracker('romp.model', 'lite')}>Fast</button>
              </div>
            </div>
            <div className="row">
              <span className="label">Press with</span>
              <div className="seg">
                <button aria-pressed={pressMode() === 'fist'} onClick={() => setTracker('romp.press', 'fist')}>Fist</button>
                <button aria-pressed={pressMode() === 'hold'} onClick={() => setTracker('romp.press', 'hold')}>Hold still</button>
              </div>
              <span className="dim">Close your fist over a button.</span>
            </div>
          </div>
        </div>
      )}
      {screen.at === 'badges' && (
        <div className="screen">
          <div className="bar">{back(() => go({ at: 'more' }))}<h1 className="loud grow">Badges · {name(0)} <span className="num">{badgesOf(db.sessions, name(0)).length} / {BADGES.length}</span></h1></div>
          <div className="badges">
            {BADGES.map((b, i) => {
              const has = badgesOf(db.sessions, name(0)).includes(b.id);
              return <div key={b.id} className={has ? 'badge has' : 'badge'} style={vars({ '--i': i })}><em>{BADGE_ICON[b.id]}</em><b>{b.name}</b><small>{b.how}</small></div>;
            })}
          </div>
        </div>
      )}
      {screen.at === 'stats' && (
        <div className="screen">
          <div className="bar">{back(() => go({ at: 'more' }))}<h1 className="loud grow">Stats</h1></div>
          <div className="split">
            <div className="panel">
              <table className="num">
                <thead><tr><th>Player</th><th>Level</th><th>Stars</th><th>Today</th><th>7 days</th><th>Streak</th></tr></thead>
                <tbody>
                  {db.profiles.map((p) => {
                    const s = summary(db.sessions, p);
                    return <tr key={p}><td>{p}</td><td>{levelOf(xpOf(db.sessions, p)).level}</td><td><span className="stars">★</span> {totalStars(db.sessions, p)}</td><td>{s.today} / {DAY_GOAL}</td><td>{s.week}</td><td>🔥 {s.streak}</td></tr>;
                  })}
                </tbody>
              </table>
            </div>
            <div className="panel">
              <table className="num">
                <thead><tr><th>Best score</th>{db.profiles.map((p) => <th key={p}>{p}</th>)}</tr></thead>
                <tbody>
                  {GAMES.map((g) => {
                    const best = db.profiles.map((p) => summary(db.sessions, p).best[g.id] ?? 0), top = Math.max(...best);
                    return <tr key={g.id}><td>{g.icon} {g.name}</td>{best.map((v, i) => <td key={i} className={v && v === top ? 'lead' : ''}>{v || '—'}</td>)}</tr>;
                  })}
                </tbody>
              </table>
            </div>
          </div>
        </div>
      )}
      {screen.at !== 'start' && screen.at !== 'tracking' && <Presence small={screen.at === 'play'} />}
      {((screen.at !== 'play' && screen.at !== 'start') || paused) && <HandCursor />}
    </Shell.Provider>
  );
}

createRoot(document.getElementById('root')!).render(<App />);
