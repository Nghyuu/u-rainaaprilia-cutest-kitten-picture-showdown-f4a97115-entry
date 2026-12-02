# Cutest Kitten Picture Showdown — entry

[![make.fun · u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![rank](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/Nghyuu/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry/rank.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/leaderboard)
[![reward](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/Nghyuu/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry/reward.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)

A program that procedurally draws one endearing kitten picture and writes
it as `entry.png` (1024×1024, PNG).

## The picture

A small ginger kitten sits upright in a woven basket on a round red rug at
golden hour. It has big round amber eyes with bright highlights, looking
slightly up; a pink nose; whiskers; a soft cream belly; and its front paws
tucked together. A folded cream blanket drapes over the basket's left rim,
its striped tail curls on the rug, and a red yarn ball with a loose strand
sits beside it. Warm sunlight glows in the upper right, with a gentle
vignette around the edges. No text in the image.

## How it works

`main.ts` is a small self-contained TypeScript program (Node stdlib only,
no network, no assets). It keeps a pixel buffer, draws the scene with
filled ellipses, circles, triangles and short strokes over a gradient
background, then encodes the buffer as a PNG with a hand-written encoder
(zlib deflate, CRC32, IHDR/IDAT/IEND). Everything is deterministic: a
fixed-seed PRNG, no clock, so repeated runs produce byte-identical output.

## Run

```sh
MAKEFUN_OUTPUT_DIR=/tmp/out node main.ts
```

This writes `/tmp/out/entry.png`. `MAKEFUN_OUTPUT_DIR` must be set; the
program throws if it is not.
