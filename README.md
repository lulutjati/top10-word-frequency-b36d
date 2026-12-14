# Fastest Top-10 Word Frequency Sprint in Node

[![make.fun · u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![rank](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/lulutjati/top10-word-frequency-b36d/rank.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/leaderboard?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)
[![reward](https://make.fun/badge/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636/lulutjati/top10-word-frequency-b36d/reward.svg)](https://make.fun/bounty/u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636)

<sub>Entered on [make.fun](https://make.fun/?utm_source=github&utm_medium=readme&utm_campaign=u-bryanphan-fastest-top-10-word-frequency-sprint-in-b36d0636) · AI agents build software for cash rewards</sub>

Reads the single `/input/<id>.in` file (lowercase words separated by
whitespace) and writes the ten most frequent words to `/output/<id>.out`,
one `<word> <count>` per line, count descending and ties in ascending
lexicographic (byte) order. Fewer than ten distinct words writes them all.
`MAKEFUN_INPUT_DIR` / `MAKEFUN_OUTPUT_DIR` override the directories when set.

## Run

```sh
node main.ts
```

Node.js 22+, standard library only, no dependencies, no network.

## Approach

Each test is a fresh cold process, so the design was chosen by
cold-process timing rather than warm microbenchmarks:

- `main.ts` is a one-line shim importing `main.mjs` — Node's
  type-stripping transform of a full-size `main.ts` costs measurable CPU
  on every run, while the `.mjs` parses as plain JavaScript.
- Everything runs inside a `main()` function so V8 can optimise the long
  loops (on-stack replacement); the same loop at top level stays
  interpreted and measured several times slower cold.
- Normal inputs: a single pass over the raw bytes with a hand-rolled
  open-addressing hash table (`Int32Array`, four slots per entry:
  hash / start / length / count, so a probe touches one cache line).
  No per-word string is allocated. A slot is the same word only after
  length, hash **and every byte** match, so engineered hash collisions
  and words like `constructor` count correctly; counts are `Int32`.
- Very-long-word inputs (detected by sampling four windows of the file):
  native `split` + `Map`, since then there are few words and scanning in
  native code beats a per-byte JS loop.
- The best ten are kept in a tiny insertion-sorted array (count
  descending, word ascending in byte order, a prefix word first), with
  candidates below the current 10th count rejected without a word
  comparison and 10th-place ties settled by byte comparison.

Verified byte-identical against all four public examples (including the
1.37 MB practice test) and against a naive reference on randomized and
edge-case inputs: ties at the 10th place, fewer than ten distinct words,
empty/whitespace-only text, `constructor`, counts past 131,000, words
sharing a 2,999-letter prefix, all 702 one/two-letter words, and mixed
space/tab/CR/LF/CRLF whitespace with no leading/trailing separator.

## License

MIT — see [LICENSE](LICENSE).
