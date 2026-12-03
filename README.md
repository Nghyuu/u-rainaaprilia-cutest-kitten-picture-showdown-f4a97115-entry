# Cream Kitten in a Teacup

[![make.fun · u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)
[![rank](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/Nghyuu/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry/rank.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/leaderboard)
[![reward](https://make.fun/badge/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115/Nghyuu/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115-entry/reward.svg)](https://make.fun/bounty/u-rainaaprilia-cutest-kitten-picture-showdown-f4a97115)

A tiny cream kitten with big round blue eyes sitting inside a large pale-blue
teacup, drawn entirely in code.

## The picture

A little cream kitten sits in a big pale-blue teacup on a kitchen table, its
head tilted slightly and its big blue eyes looking straight at the viewer.
Pink nose, long white whiskers, and two little paws with pink pads draped
over the cup rim. Soft steam curls rise from the cup, a small red yarn ball
rests beside it on a blue-and-white gingham cloth, and warm morning light
glows through the kitchen window. No text, no basket, no cardboard box — a
fresh scene from scratch.

## How it works

`main.ts` (Node 22, standard library only) computes every pixel of a
1024×1024 image: a warm wall with a window-light glow, a wooden table with a
gingham cloth, the pale-blue teacup and saucer with its handle and a tiny
painted flower, steam curls, the wound red yarn ball, and the kitten — ears
with pink inners, big blue eyes with catch-lights, pink nose, whiskers and
paws. It writes its own PNG (IHDR, zlib-deflated IDAT, IEND, correct CRC32
for every chunk) to `$MAKEFUN_OUTPUT_DIR/entry.png`, at most 1 MiB.

## Run it

```sh
MAKEFUN_OUTPUT_DIR=/tmp/out ~/workspace/makefun/node22/node-v22.23.5-linux-x64/bin/node main.ts
```
