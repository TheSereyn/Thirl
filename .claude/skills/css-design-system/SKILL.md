---
name: "css-design-system"
description: "CSS architecture for any UI framework: design tokens, CUBE CSS with cascade layers, component-scoped styles, dark theme and accessibility. Use when writing or reviewing any CSS, adding or changing a component style (.razor.css, .module.css), or setting up the global stylesheets."
---

# CSS Design System

## Overview

This skill teaches AI agents how to make CSS architecture decisions in a component-based UI. It is guidance for the AI — not a deployable CSS framework or library.

**Read the framework file as well.** The rules for scoping component styles, file locations and theme switching depend on the UI framework. They are in a companion file beside this one, named after the framework (`blazor.md` or `react.md`). Read whichever is present before writing a component style. If there is none, scope styles with the framework's own mechanism and follow the rules here.

The architecture has three pillars:

1. **Design Tokens** — Every design value (colour, spacing, typography, radius, shadow) is a CSS custom property. No hardcoded values anywhere.
2. **CUBE CSS** — Global CSS organised into Composition, Utility, Block, and Exception layers using `@layer`.
3. **Component-scoped styles** — Each component's styles live in its own scoped file and reference global tokens via `var()`.

**Why this architecture:** It solves the "inconsistent panel" problem. When every component reads from shared tokens (`var(--space-md)`, `var(--font-size-body)`, `var(--color-text)`), inconsistent margins, padding, or text sizes become structurally impossible. Scoped styles enforce visual identity per component; tokens enforce consistency across components.

## Design Token Architecture

Design tokens are **non-negotiable**. Every colour, spacing value, font size, border radius, and shadow must be a CSS custom property defined in `_tokens.css`. Components reference tokens via `var(--token-name)` — they never hardcode values.

### Token Naming Convention

Pattern: `--{category}-{variant}`

| Category | Examples |
|----------|----------|
| Colour | `--color-primary`, `--color-surface`, `--color-danger` |
| Spacing | `--space-xs`, `--space-md`, `--space-2xl` |
| Typography | `--font-size-body`, `--font-weight-bold`, `--line-height-tight` |
| Borders & Radii | `--radius-sm`, `--radius-full`, `--border-width` |
| Shadows | `--shadow-sm`, `--shadow-md`, `--shadow-lg` |
| Transitions | `--transition-fast`, `--transition-normal` |

### Colour System

Use `oklch()` for all colour definitions. Use `color-mix()` to derive tints and shades from a base colour:

```css
--color-primary: oklch(55% 0.2 250);
--color-primary-light: color-mix(in oklch, var(--color-primary) 40%, white);
--color-primary-dark: color-mix(in oklch, var(--color-primary) 70%, black);
```

Never define colours using hex, `rgb()`, or `hsl()`.

### Reference Token Set

The complete starting token vocabulary (colour, spacing, typography, radius, shadow, motion) is in [tokens.md](tokens.md). Copy it into `_tokens.css` when setting up styles, and extend it there.

**Hard rule:** NEVER hardcode any design value. Always use `var(--token-name)`. If a needed token doesn't exist, add it to `_tokens.css` first.

## File Structure

The global styles sit together in one folder, whose location the framework file gives:

```
css/
├── app.css                ← Entry point. Imports all layers in order.
├── _tokens.css            ← Design tokens (custom properties on :root)
├── _base.css              ← Base element styles (reset, typography, links)
├── _compositions.css      ← Layout primitives (stack, cluster, sidebar, grid, center)
└── _utilities.css         ← Small utility classes (visually-hidden, text-center, flow)
```

Each component's scoped style file sits beside the component.

### What goes in each file

| File | Purpose | Content |
|------|---------|---------|
| `app.css` | Entry point | `@layer` declaration and `@import` statements only |
| `_tokens.css` | Design vocabulary | All CSS custom properties on `:root` inside `@layer tokens` |
| `_base.css` | Element defaults | Reset, typography, links, form resets inside `@layer base` |
| `_compositions.css` | Layout primitives | CUBE CSS compositions (`.stack`, `.cluster`, etc.) inside `@layer compositions` |
| `_utilities.css` | Small helpers | Utility classes (`.visually-hidden`, `.flow`, etc.) inside `@layer utilities` |
| Component style file | Component styles | Scoped styles that reference global tokens via `var()` |

## CSS Cascade Layers (`@layer`)

`@layer` provides explicit specificity ordering. Layers declared first have the **lowest** priority. This eliminates specificity wars — the layer order, not selector specificity, determines which styles win.

### Required Layer Order

```css
@layer tokens, base, compositions, utilities;
```

This guarantees: tokens are overridden by base styles, base by compositions, compositions by utilities. Specificity within a layer works normally, but a higher layer always wins over a lower layer.

### `app.css` Import Pattern

```css
/* Layer order declaration — first has lowest priority */
@layer tokens, base, compositions, utilities;

@import '_tokens.css' layer(tokens);
@import '_base.css' layer(base);
@import '_compositions.css' layer(compositions);
@import '_utilities.css' layer(utilities);
```

**Rule:** Never add styles outside the declared layer order. All global CSS must belong to one of these layers.

## CUBE CSS Methodology

CUBE CSS organises CSS into four categories that map directly to how component-based applications are structured.

### Composition

Layout primitives that control spatial relationships. These are reusable layout patterns applied via class names. They set up the context in which child elements are displayed.

```css
@layer compositions {
  /* Stack — vertical flow with consistent spacing */
  .stack {
    display: flex;
    flex-direction: column;
    gap: var(--stack-space, var(--space-md));
  }

  /* Cluster — horizontal wrapping group */
  .cluster {
    display: flex;
    flex-wrap: wrap;
    gap: var(--cluster-space, var(--space-sm));
    align-items: center;
  }

  /* Sidebar — content with fixed-width sidebar */
  .with-sidebar {
    display: flex;
    flex-wrap: wrap;
    gap: var(--space-lg);

    & > :first-child {
      flex-basis: var(--sidebar-width, 20rem);
      flex-grow: 1;
    }

    & > :last-child {
      flex-basis: 0;
      flex-grow: 999;
      min-inline-size: 50%;
    }
  }

  /* Center — constrain content width */
  .center {
    max-inline-size: var(--center-width, 70rem);
    margin-inline: auto;
    padding-inline: var(--space-md);
  }

  /* Grid — auto-fit responsive grid */
  .auto-grid {
    display: grid;
    grid-template-columns: repeat(auto-fit, minmax(min(var(--grid-min, 15rem), 100%), 1fr));
    gap: var(--space-md);
  }
}
```

### Utility

Small, single-purpose helper classes for common adjustments. Keep this set small — add a utility only when the pattern appears in 3+ places.

```css
@layer utilities {
  .visually-hidden {
    clip: rect(0 0 0 0);
    clip-path: inset(50%);
    height: 1px;
    overflow: hidden;
    position: absolute;
    white-space: nowrap;
    width: 1px;
  }

  .flow > * + * {
    margin-block-start: var(--flow-space, var(--space-md));
  }

  .text-center { text-align: center; }
  .text-end { text-align: end; }
  .font-bold { font-weight: var(--font-weight-bold); }
  .font-medium { font-weight: var(--font-weight-medium); }
}
```

### Block

Blocks are components with their own scoped style file. The framework's scoping keeps the styles to that component, so no naming convention is needed. Blocks reference global tokens and compose with layout primitives.

```css
/* The Button component's scoped styles */
.button {
  padding: var(--space-xs) var(--space-md);
  font-size: var(--font-size-body);
  font-weight: var(--font-weight-medium);
  border-radius: var(--radius-sm);
  border: var(--border-width) solid var(--color-border);
  background-color: var(--color-surface);
  color: var(--color-text);
  transition: background-color var(--transition-fast);

  &:hover {
    background-color: color-mix(in oklch, var(--color-primary) 10%, var(--color-surface));
  }
}
```

### Exception

Modifier classes for rare variations of a block. Use data attributes or modifier classes applied to the component's root element:

```css
/* The Button component's scoped styles */
.button[data-variant="primary"] {
  background-color: var(--color-primary);
  color: white;
}

.button[data-variant="danger"] {
  background-color: var(--color-danger);
  color: white;
}
```

## Component Style Rules

- **Reference tokens, never hardcode values:**

  ```css
  /* ✅ Correct */
  .card { padding: var(--space-md); border-radius: var(--radius-md); }

  /* ❌ Wrong */
  .card { padding: 16px; border-radius: 8px; }
  ```

- **Keep component styles out of the global files.** A style that applies to one component belongs in that component's scoped file, not in `_base.css`, `_compositions.css` or `_utilities.css`.
- **Tokens cross the scoping boundary.** CSS custom properties defined on `:root` cascade into every scoped file, with no wiring. This is what makes the design system work.
- **Do not reach into a child component's styles.** Pass a class or a variant, or let a token cascade.

## Modern CSS Features

Use native CSS nesting, container queries, `:has()`, logical properties, `oklch()` with `color-mix()`, and `@property`. When to use each, with examples and browser baselines, is in [modern-css.md](modern-css.md). Read it before writing new layout or colour code.

## Dark Theme Pattern

### Token Override Strategy

Dark theme works by overriding token values under a `[data-theme="dark"]` attribute on `:root`:

```css
@layer tokens {
  :root[data-theme="dark"] {
    --color-surface: oklch(15% 0 0);
    --color-text: oklch(90% 0 0);
    --color-text-muted: oklch(65% 0 0);
    --color-border: oklch(30% 0 0);
    --color-primary-light: color-mix(in oklch, var(--color-primary) 30%, white);
    --color-primary-dark: color-mix(in oklch, var(--color-primary) 80%, black);

    --shadow-sm: 0 1px 2px oklch(0% 0 0 / 0.2);
    --shadow-md: 0 4px 6px oklch(0% 0 0 / 0.3);
    --shadow-lg: 0 10px 15px oklch(0% 0 0 / 0.4);
  }
}
```

### Tokens That Change Between Light/Dark

| Token | Light | Dark |
|-------|-------|------|
| `--color-surface` | `oklch(98% 0 0)` | `oklch(15% 0 0)` |
| `--color-text` | `oklch(20% 0 0)` | `oklch(90% 0 0)` |
| `--color-text-muted` | `oklch(45% 0 0)` | `oklch(65% 0 0)` |
| `--color-border` | `oklch(85% 0 0)` | `oklch(30% 0 0)` |
| `--shadow-*` | Low alpha | Higher alpha |

Colour tokens like `--color-primary`, `--color-danger`, and `--color-success` typically remain unchanged — they are designed to work on both light and dark surfaces.

### System Preference as Initial Default

Respect the user's OS-level colour scheme as the initial default using `prefers-color-scheme`:

```css
@layer tokens {
  @media (prefers-color-scheme: dark) {
    :root:not([data-theme="light"]) {
      --color-surface: oklch(15% 0 0);
      --color-text: oklch(90% 0 0);
      --color-text-muted: oklch(65% 0 0);
      --color-border: oklch(30% 0 0);

      --shadow-sm: 0 1px 2px oklch(0% 0 0 / 0.2);
      --shadow-md: 0 4px 6px oklch(0% 0 0 / 0.3);
      --shadow-lg: 0 10px 15px oklch(0% 0 0 / 0.4);
    }
  }
}
```

The `:not([data-theme="light"])` selector ensures the system preference yields to an explicit user choice.

## Accessibility

### WCAG 2.1 AA — Minimum Baseline

All CSS must meet WCAG 2.1 AA contrast requirements:

| Context | Minimum Contrast Ratio |
|---------|----------------------|
| Normal text (< 18pt / < 14pt bold) | **4.5:1** |
| Large text (≥ 18pt / ≥ 14pt bold) | **3:1** |
| UI components and graphical objects | **3:1** |

Use `oklch()` to achieve predictable contrast. The perceptual uniformity of OKLCH means lightness values directly correlate with visual lightness — a token with `oklch(20% ...)` on a `oklch(98% ...)` background will reliably meet 4.5:1.

### `prefers-reduced-motion`

Every animation or transition must respect the user's motion preference:

```css
@media (prefers-reduced-motion: reduce) {
  *,
  *::before,
  *::after {
    transition-duration: 0.01ms !important;
    animation-duration: 0.01ms !important;
  }
}
```

Place this in `_base.css` inside `@layer base`. This is the one acceptable use of `!important` — it is a user-agent level accessibility override.

### Focus Indicators

Use `:focus-visible` for focus indicators, not `:focus`. This ensures keyboard users see focus rings while mouse users do not:

```css
:focus-visible {
  outline: 2px solid var(--color-primary);
  outline-offset: 2px;
}

:focus:not(:focus-visible) {
  outline: none;
}
```

## Hard Rules (MUST)

1. Never hardcode any design value — always use `var(--token-name)`.
2. If a needed token doesn't exist, add it to `_tokens.css` first.
3. Component styles go in the component's scoped style file — not in global CSS.
4. Global styles go in the appropriate layer file.
5. Use CSS Grid or Flexbox for all layout — no floats, no positional hacks.
6. Use logical properties (`margin-inline`, `padding-block`) over physical properties.
7. Use `oklch()` for colour definitions, `color-mix()` for tints/shades.
8. Respect `@layer` ordering — never add styles outside declared layers.
9. Maintain WCAG 2.1 AA contrast ratios.

## Anti-Patterns (MUST NOT)

1. Do not import CSS frameworks (Bootstrap, Tailwind, Foundation, etc.).
2. Do not use `!important` (cascade layers eliminate the need — the only exception is `prefers-reduced-motion`).
3. Do not use BEM naming (component scoping makes it unnecessary).
4. Do not use media queries for component-level responsiveness — use container queries.
5. Do not hardcode hex/rgb/hsl colours — use `oklch()` tokens.
6. Do not create inline styles.
7. Do not use `@scope` yet (Baseline 2025 — too new; component scoping already covers it).
8. Do not use anchor positioning (no Firefox support).

## CSS Code Review Checklist

- [ ] All design values use `var(--token-name)` — no hardcoded values
- [ ] New tokens added to `_tokens.css`, not ad-hoc in component files
- [ ] Component styles are in the component's scoped file, not global CSS
- [ ] The framework file's rules are followed
- [ ] `@layer` ordering is maintained
- [ ] Layout uses Grid or Flexbox only
- [ ] Logical properties used (`margin-inline` not `margin-left`)
- [ ] Colours are `oklch()` tokens
- [ ] Component-responsive design uses container queries, not media queries
- [ ] WCAG 2.1 AA contrast maintained
- [ ] `prefers-reduced-motion` respected for any animation/transition
- [ ] No CSS framework imports
- [ ] No `!important`

## References

### CSS Architecture & Methodology

- [CUBE CSS](https://cube.fyi/)
- [CUBE CSS — Andy Bell](https://piccalil.li/blog/cube-css/)
- [ITCSS (Xfive)](https://www.xfive.co/blog/itcss-scalable-maintainable-css-architecture/)
- [W3C Design Tokens Specification](https://www.w3.org/community/design-tokens/2025/10/28/design-tokens-specification-reaches-first-stable-version/)

### MDN References

- [CSS Custom Properties](https://developer.mozilla.org/en-US/docs/Web/CSS/Using_CSS_custom_properties)
- [Cascade Layers (`@layer`)](https://developer.mozilla.org/en-US/docs/Web/CSS/@layer)
- [`:has()` Selector](https://developer.mozilla.org/en-US/docs/Web/CSS/:has)
- [Container Queries](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_containment/Container_queries)
- [Logical Properties](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_logical_properties_and_values)
- [`color-mix()`](https://developer.mozilla.org/en-US/docs/Web/CSS/color_value/color-mix)
- [`oklch()`](https://developer.mozilla.org/en-US/docs/Web/CSS/Reference/Values/color_value/oklch)
- [CSS Nesting](https://developer.mozilla.org/en-US/docs/Web/CSS/Guides/Nesting)
- [CSS Grid](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_grid_layout)
- [Flexbox](https://developer.mozilla.org/en-US/docs/Web/CSS/CSS_flexible_box_layout)
- [`@scope`](https://developer.mozilla.org/en-US/docs/Web/CSS/@scope)

### Learning Resources

- [web.dev Learn CSS](https://web.dev/learn/css)
- [MDN CSS Reference](https://developer.mozilla.org/en-US/docs/Web/CSS)

### Browser Support

- [Can I Use](https://caniuse.com/)
- [Baseline Browser Support](https://web.dev/baseline)
