---
name: forklift
description: Terminal type for titles and drawings, a quiet sans for paragraphs, thin lines, one gradient that means work on its way to main.
colors:
  ground: "#ffffff"
  ink: "#232323"
  quiet: "#666666"
  rule: "#d9d9d9"
  soft: "#f4f4f4"
  ground-dark: "#161616"
  ink-dark: "#ededed"
  quiet-dark: "#a0a0a0"
  rule-dark: "#3a3a3a"
  soft-dark: "#202020"
  hot: "#f04a00"
  mid: "#ff8a00"
  warm: "#ffb800"
typography:
  display:
    fontFamily: "JetBrains Mono, ui-monospace, Menlo, Consolas, monospace"
    fontSize: "clamp(2.125rem, 6.4vw, 4.5rem)"
    fontWeight: 700
    lineHeight: 1.08
    letterSpacing: "-0.04em"
  heading:
    fontFamily: "JetBrains Mono, ui-monospace, Menlo, Consolas, monospace"
    fontSize: "clamp(1.5rem, 3vw, 2rem)"
    fontWeight: 700
    lineHeight: 1.2
    letterSpacing: "-0.03em"
  body:
    fontFamily: "IBM Plex Sans, system-ui, sans-serif"
    fontSize: "1.125rem"
    fontWeight: 400
    lineHeight: 1.6
  label:
    fontFamily: "JetBrains Mono, ui-monospace, Menlo, Consolas, monospace"
    fontSize: "0.875rem"
    fontWeight: 400
    lineHeight: 1.65
---

## Overview

A page that looks like the output of a careful tool. The owner asked for it: very clean, minimalist, terminal typography. The drawings carry the explanation, the words only name them.

## Colors

Ink on ground, `quiet` for what comes second. The dark values replace the light ones when the visitor's system is dark.

**The gradient means one thing.** `hot`, `mid` and `warm`, in the logo's order, are only for work on its way to main. A result, a count or a decoration is never orange. The hover of a button and the focus ring are the only exceptions.

## Typography

JetBrains Mono for titles, menus, commands and drawings, in two weights. IBM Plex Sans for what is read as sentences: the owner finds paragraphs in a terminal typeface hard to read. Hierarchy comes from size and space. Nothing smaller than 12px. Text stays under 72 characters a line.

## Layout

One column of 74rem. A feature has its words on the left and its drawing on the right. The two drawings with a time line, merges and releases, take the whole width. Under 52rem everything is one column, and the wide drawings have a version of their own.

## Elevation & Depth

None. No shadow, no layer.

## Shapes

Square corners. Lines of 1.5px for frames, 3px for main, 5px for work. Rings of the logo mark where a branch starts and where it lands.

## Components

- **Feature:** a title, one or two sentences, one command, one drawing.
- **Documentation menu:** the groups of DOCUMENTATION.md's table of contents. The current page is bold, its parts hang under it on a line, and the one being read is marked on that line in ink.
- **Command:** `$` in `quiet`, then what is typed.
- **Button:** ink on ground reversed, one for each group of actions. The other action is an underlined link.

## Do's and Don'ts

- Do draw work from left to right, and up to main.
- Do play a drawing once, when it comes into view. Its default is its final state.
- Don't show a command or an output that the tool doesn't have.
- Don't put a feature in a card, a number above a title, or a frame of a fake window around text.
