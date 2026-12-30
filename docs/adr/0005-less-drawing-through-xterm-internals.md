# Less drawing through the internals of xterm.js

With 100 sessions open and one of them flooding, about half of the page's time went into drawing, much of it for terminals that nobody sees. xterm.js has no public option for that. So Thirl wraps two functions of its internal render service, in `terminal/drawing.ts`: a flood is drawn at most 20 times a second, and the selection is drawn only when there is one. xterm.js's own add-ons use the same internals.

It also uses them for one repair, in `terminal/scrollPosition.ts`. When a new width breaks the lines again, xterm.js leaves its scrollbar where it was, and the next turn of the wheel would jump far away.

The page also runs with V8's `--heap-growing-percent=10`, so that it collects its garbage sooner. With 100 full terminals it would otherwise hold hundreds of megabytes that nobody needs.

The cost is that an update of xterm.js or Electron can take either away. Thirl then still works, but is slower or larger. Tests notice the first, and `npm run measure` notices both.

## Considered options

- **A smaller scrollback for hidden sessions** saves the most memory, but loses output that the user may still want.
- **Changing xterm.js itself** and shipping that copy means maintaining it.
