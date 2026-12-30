# Product

<!-- impeccable:product-schema 1 -->

## Platform

web

## Stack

Static HTML, CSS and a little JavaScript, without a framework. `build.mjs` makes `/docs` from `DOCUMENTATION.md` and `/changelog` from `CHANGELOG.md`.

## Users

Developers who run several AI agents, or work with several people, in one repository on one computer. They arrive from GitHub or a link, know git, and want to see in a minute whether this solves their problem.

## Product Purpose

forklift lets them work side by side without waiting for each other's builds or breaking the main branch. The site succeeds when a visitor understands each feature by looking at it, then installs the tool.

## Positioning

Worktrees that stay, one queue for the whole computer, and merges in turn that only move a branch to what was tested on top of it. A person decides what is merged.

## Capabilities and Constraints

- macOS and Linux, Node 22 or later, git 2.39 or later, `lsof`. No other dependency. Any technology.
- Commands and output shown on the site are those of the tool.
- `DOCUMENTATION.md` is the only documentation. The site never repeats it by hand. The README only says what forklift is, how to install it, and leads here.

## Brand Commitments

- The name is written `forklift` in text. The logo is in `assets/`; its yellow to red-orange gradient is the only colour.
- Minimalist, very clean, terminal typography except for paragraphs, in light and dark. Chosen by the owner.
- Plain, short sentences, as in the README.

## Evidence on Hand

`DOCUMENTATION.md`, the tool's output, and `forklift stats` of forklift's own repository. There are no testimonials, customers or benchmarks: never invent them.

## Product Principles

- Show the mechanism rather than describe it.
- One idea for each section.
- What is an example says so.

## Accessibility & Inclusion

WCAG 2.2 AA. Everything is readable without JavaScript, with a keyboard, and without motion.
