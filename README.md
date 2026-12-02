# Cutest Kitten Picture Showdown — Entry 2

[![Bounty](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![Rank](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/Nghyuu/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry/rank.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![Reward](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/Nghyuu/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry/reward.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)

A grey tabby kitten peeking out of a cardboard box, drawn entirely in code.

## The picture

A little grey tabby kitten pops its head out of an open cardboard box, both
front paws draped over the rim with pink pads showing. Big round green-gold
eyes look straight at the viewer, with a pink nose, long white whiskers and
soft striped fur. A small red yarn ball sits beside the box on a soft cream
blanket, in warm morning window light. No text, no ginger cat, no basket —
a fresh scene from scratch.

## How it works

`main.ts` (Node 22, standard library only) computes every pixel of a
1024×1024 image: a warm wall with a window-light glow, a folded cream
blanket, the kraft cardboard box with its open flaps and tape, the wound red
yarn ball, and the kitten — ears, tabby stripes, green-gold eyes with
catch-lights, pink nose, whiskers and paws. It writes its own PNG (IHDR,
zlib-deflated IDAT, IEND, correct CRC32 for every chunk) to
`$MAKEFUN_OUTPUT_DIR/entry.png`, at most 1 MiB.

Run it with:

```sh
MAKEFUN_OUTPUT_DIR=/tmp/kitten2-out node main.ts
```
