# Modern CSS Features Reference

## CSS Nesting

Reduce repetition in component style files. Nest related selectors using `&`:

```css
.card {
  padding: var(--space-md);

  & h2 { font-size: var(--font-size-xl); }
  &:hover { box-shadow: var(--shadow-md); }
}
```

**When to use:** Always in component style files for related selectors.
**Baseline:** Chrome 120+, Firefox 117+, Safari 17.2+ (Dec 2023).

## Container Queries

Component-responsive design. A component adapts to its container's size, not the viewport. Prefer container queries over media queries for component-level responsiveness.

```css
.card-container {
  container-type: inline-size;
}

@container (width > 400px) {
  .card { grid-template-columns: 1fr 2fr; }
}
```

**When to use:** Any component that must adapt to where it's placed (sidebar, main content, modal).
**Baseline:** Chrome 105+, Firefox 110+, Safari 16+ (Feb 2023).

## `:has()` Selector

Parent-conditional styling without JavaScript. Select a parent based on its contents:

```css
.form-group:has(:invalid) {
  border-color: var(--color-danger);
}

.card:has(img) {
  grid-template-columns: 1fr 2fr;
}
```

**When to use:** Conditional styling that would otherwise require JS to toggle a class on a parent.
**Baseline:** Chrome 105+, Firefox 121+, Safari 15.4+ (Dec 2023).

## Logical Properties

Flow-relative alternatives to physical properties. Always prefer logical properties:

| Physical (avoid) | Logical (use) |
|-------------------|---------------|
| `margin-left` | `margin-inline-start` |
| `margin-right` | `margin-inline-end` |
| `padding-top` | `padding-block-start` |
| `width` | `inline-size` |
| `height` | `block-size` |

```css
.sidebar {
  padding-inline: var(--space-md);
  margin-block-end: var(--space-lg);
  border-inline-end: var(--border-width) solid var(--color-border);
}
```

**When to use:** Always. Use `margin-inline`, `padding-block`, `inline-size`, `block-size` instead of physical counterparts.
**Baseline:** All browsers since 2021.

## `oklch()` / `color-mix()`

Perceptually uniform colour model and colour blending:

```css
/* Define a base colour */
--color-primary: oklch(55% 0.2 250);

/* Derive tints and shades */
--color-primary-light: color-mix(in oklch, var(--color-primary) 40%, white);
--color-primary-dark: color-mix(in oklch, var(--color-primary) 70%, black);
```

**When to use:** All colour definitions use `oklch()`. Use `color-mix()` to generate variants from base colours.
**Baseline:** Chrome 111+, Firefox 113+, Safari 15.4+ (May 2023).

## `@property`

Typed custom properties with default values. Required for animating custom properties:

```css
@property --progress {
  syntax: "<percentage>";
  inherits: false;
  initial-value: 0%;
}

.progress-bar {
  background: linear-gradient(to right, var(--color-primary) var(--progress), transparent var(--progress));
  transition: --progress var(--transition-normal);
}
```

**When to use:** When a custom property needs to be animated or requires type checking.
**Baseline:** Chrome 85+, Firefox 128+, Safari 15.4+ (Jul 2024).
