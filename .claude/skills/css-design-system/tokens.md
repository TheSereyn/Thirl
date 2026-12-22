# Reference Token Set

This is the complete token vocabulary. All tokens are defined on `:root` inside `@layer tokens`:

```css
@layer tokens {
  :root {
    /* Colour — oklch for perceptual uniformity */
    --color-primary: oklch(55% 0.2 250);
    --color-primary-light: color-mix(in oklch, var(--color-primary) 40%, white);
    --color-primary-dark: color-mix(in oklch, var(--color-primary) 70%, black);
    --color-surface: oklch(98% 0 0);
    --color-text: oklch(20% 0 0);
    --color-text-muted: oklch(45% 0 0);
    --color-border: oklch(85% 0 0);
    --color-danger: oklch(55% 0.2 25);
    --color-success: oklch(55% 0.15 145);

    /* Spacing scale */
    --space-3xs: 0.125rem;
    --space-2xs: 0.25rem;
    --space-xs: 0.5rem;
    --space-sm: 0.75rem;
    --space-md: 1rem;
    --space-lg: 1.5rem;
    --space-xl: 2rem;
    --space-2xl: 3rem;
    --space-3xl: 4rem;

    /* Typography */
    --font-family-body: system-ui, -apple-system, sans-serif;
    --font-family-mono: ui-monospace, 'Cascadia Code', 'Fira Code', monospace;
    --font-size-sm: 0.875rem;
    --font-size-body: 1rem;
    --font-size-lg: 1.25rem;
    --font-size-xl: 1.5rem;
    --font-size-2xl: 2rem;
    --font-weight-normal: 400;
    --font-weight-medium: 500;
    --font-weight-bold: 700;
    --line-height-tight: 1.25;
    --line-height-body: 1.6;

    /* Borders & Radii */
    --radius-sm: 0.25rem;
    --radius-md: 0.5rem;
    --radius-lg: 1rem;
    --radius-full: 9999px;
    --border-width: 1px;

    /* Shadows */
    --shadow-sm: 0 1px 2px oklch(0% 0 0 / 0.05);
    --shadow-md: 0 4px 6px oklch(0% 0 0 / 0.1);
    --shadow-lg: 0 10px 15px oklch(0% 0 0 / 0.15);

    /* Transitions */
    --transition-fast: 150ms ease;
    --transition-normal: 250ms ease;
  }
}
```
