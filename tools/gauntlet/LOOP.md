# The gauntlet

The method is Matt Shumer's, from the prompt behind [Claude of Duty](https://github.com/mshumer/Claude-of-Duty/blob/main/prompt.md): one agent per part of the game, a **separate, really harsh critic** that compares the result side by side and blind with the real thing, and a loop that doesn't stop until ours wins. The owner's bar: "1000x this game, in all directions", shipped in small steps they can watch live.

You own one lane (see LANES.md). Your session is long-lived: keep going through rounds by yourself.

## Set up, once
Work only in your own worktree. `MAIN=/Users/backlit/Documents/code/romp`. Then `cp -cR $MAIN/node_modules . ` and `bun run build`. Use bun, never npm/yarn/pnpm. Reference footage is in `$MAIN/.gauntlet/refs/*.mp4`, with a contact sheet of each in `refs/sheets/`. Look at your references properly (full frames and runs of consecutive frames, with ffmpeg and the Read tool) before touching code. Download more with yt-dlp into `refs/` if you need a better match; keep clips under 60 s.

## A round
1. **Play it.** `node tools/gauntlet/play.mjs <scene>` plays the real game with scripted hands, body and piano, and records video with sound, contact sheets, the exact moments of each jump/duck/cut, and frame times. Look at the pictures. Never judge from code.
2. **Find the biggest gap** between what you see and the reference. One thing, the one a stranger would notice first.
3. **Close it.** Be bold: the goal is a different league, not a tweak. Then play again and look again until you would defend it.
4. **Ship it** if it is better than what is live, even when it does not beat the reference yet: commit, then `tools/gauntlet/ship.sh <lane> "what changed, in a player's words"`. That rebases, checks, builds, plays every game, and goes live locally. Aim to ship every round, and the first one within about 20 minutes.
5. **Blind verdict.** `node tools/gauntlet/packet.mjs <lane> <round> <ours> <reference>` prints a folder. Then `node tools/gauntlet/judge.mjs <folder>` runs a fresh judge from outside the repo (takes a few minutes; give the command a 10 minute timeout). Do not use a subagent as the judge: subagents inherit this repo's recent commit titles, so they can tell which clip is ours. Never tell it which is ours, what you changed, or what you hope for. Open the key only after the verdict. Pick a fair moment of both clips: same kind of action, no logos, menus or captions from one side only.
6. **Report it.** `node tools/gauntlet/report.mjs <lane> '{...}'` with the verdict, win or lose, and a fresh image. The owner watches this board.
7. The judge's biggest gap is where the next round starts.

## When a part is won
Two different fresh judges in a row, on different moments, pick ours. Then take the next part of your lane. Every third round also judge your newest clip against your own clip from three rounds ago the same way: if the old one wins, you have been polishing in circles; go back.

Stop and hand back when every part of the lane is won, after 6 rounds, or when three rounds in a row get the same gap from the judge and you have tried two different approaches. Your last message: what shipped, every verdict with its round (wins, losses, ties), the biggest remaining gap, and what only a real person can check.

## Honesty
- Record every verdict. Never re-run a judge because you disliked the answer, and never claim a win without the key and verdict to show for it.
- A judge recognising a famous game means the test was not really blind. Say so in the report.
- Scripted play is not a person at a camera or a real piano. Do not claim it is.
- Nobody here can hear. Sound claims come from measurements and say so.

## Rules of the game
- For families in a living room, 2 to 3 metres from a TV: big shapes, few words, quick to start, kind to beginners, no settings dashboards. Motion and music are the point, not a gimmick.
- Keep working: solo, together, turns and duel; body, mouse, keyboard and MIDI; saved profiles; the pause screen; `?sim`. In the duel the key's home note is always the middle lane and every move happens the instant it is played. Do not change those rules.
- `window.__run` and `window.__slice` are how the recorder plays. Keep them working, or update play.mjs in the same commit.
- Smooth beats pretty. It runs on an Android tablet next to a body tracker: hold 60 fps here (p95 at or under 17 ms, no hitch over 50 ms after the countdown), warm up shaders before play, and keep downloads small (the whole of `public/` is 39 MB; stay under 50).
- Everything in the product is made by you in code or is CC0/CC-BY with a line in `public/assets/CREDITS.md` (`tools/models.mjs` finds and imports models). Reference footage is for looking at only: never commit it, never copy its characters, logos, art or music.
- The licence requires the credit to @yem.cube on Instagram. Never remove it.
- Code: match the style around you, TypeScript, no new runtime dependencies without a strong reason. Stay in your lane's files where you can; when you must touch a shared one, keep the edit small. On a conflict keep both lanes' work.
- Commit as `git -c user.email=118984+natea@users.noreply.github.com commit`, ending with the line `Co-Authored-By: Claude Opus 5.5 <noreply@anthropic.com>`. Never push, never open a pull request, never publish anything, never switch the branch of the main folder or edit files in it.
- `li_post/` is the owner's. Leave it alone. Leave the servers on 4173 and 5180 running; never kill processes you did not start.
