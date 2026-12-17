# Replay gate

Rebuilds a chat turn exactly as production builds it and scores it without a model or the network: the desk makes the history, then `respondToConversation` makes the prompt. Each case runs on both paths, `sure` (Jev read the message confidently) and `unsure` (it did not), because the answer must hold up on either.

```sh
npm run eval:replay   # every case, why each red one fails, then the local cases
```

The same tests run in `npm test`, so CI runs them too.

## Workstream files

`w1.test.ts` to `w9.test.ts` each belong to one workstream, with their invented data in `cases/`. A target that fails today lists its paths in `red` (or passes `true` to `replayTest`) and its test asserts the failures are non-empty. Measure in `beforeAll` and return the stored strings from `failures`, so a crash is an error and never the expected red. When the target starts passing the suite goes red: remove that path, and it becomes an ordinary test. Change only your own workstream's file.

Fix the code, not the case. If a case is wrong, say why in the pull request.

## Real cases

This repository is public. Commit invented people, projects and words only.

Real turns go in `~/.flyd/evals/replay/*.json` (or `FLYD_REPLAY_DIR`), one `ReplayCase` (see `types.ts`) or a list per file. `npm run eval:replay` runs them and prints counts only. Their scripted tool calls stay read-only.

`~/.flyd/evals/replay/deny-list.txt` holds names and terms that must never be committed, one per line. When it exists, a test fails if any file here contains one; it names the file, never the term.
