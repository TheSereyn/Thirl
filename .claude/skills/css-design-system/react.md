# CSS in React and Electron

The React rules for the `css-design-system` skill, for the Electron app in `src/desktop`. Read them with [SKILL.md](SKILL.md), which has the tokens, layers and methodology.

## File Locations

```
src/desktop/src/renderer/src/
├── main.tsx                      ← Imports ./styles/app.css once, before the App import
├── styles/                       ← Global styles: app.css, _tokens.css, _base.css, …
└── orders/                       ← A feature's folder
    ├── OrderList.tsx
    └── OrderList.module.css      ← Scoped component styles, beside the component
```

The generated app keeps demo styles in `assets/main.css` and `assets/base.css`. Delete both when you add `styles/`, and change the import in `main.tsx`.

## CSS Modules

**Every component with its own styles has a `.module.css` file**, named after the component. Vite supports [CSS Modules](https://vite.dev/guide/features#css-modules) with no extra package, and gives each class a unique name at build time.

```css
/* OrderList.module.css */
.list {
  padding: var(--space-md);
  border: var(--border-width) solid var(--color-border);
  border-radius: var(--radius-md);
}

.list[data-variant='compact'] {
  padding: var(--space-xs);
}
```

```tsx
import styles from './OrderList.module.css'

export function OrderList({ variant }: OrderListProps): React.JSX.Element {
  return (
    <section className={`stack ${styles.list}`} data-variant={variant}>
      …
    </section>
  )
}
```

- **Only classes are scoped.** An element selector such as `button { … }` in a module file changes every button in the app. Start each rule with a class.
- **Name classes in camel case** (`.rowHeader`), so they read as `styles.rowHeader`.
- **Global classes stay plain strings.** Use the composition and utility classes (`stack`, `cluster`, `visually-hidden`) by name, next to the module's class.
- **Variants use data attributes**, not a second class chosen by string building.
- **Styling a child component:** give it a `className` or `variant` prop. `:global(…)` is a last resort, for the inside of a third-party component that has no other way in.
- **Module styles win over the global files**, because rules outside a layer beat rules in a layer. No `!important` is needed.

## Tokens

- Components read tokens with `var(--token-name)`. Tokens on `:root` reach every module file with no import.
- A value that only TypeScript knows, such as a progress percentage, goes in as a custom property. The rule that uses it stays in the module file:

  ```tsx
  <div className={styles.bar} style={{ '--progress': `${percent}%` } as React.CSSProperties} />
  ```

  This is the one exception to the rule against inline styles in SKILL.md.
- Do not copy token values into TypeScript. If a canvas or a chart needs one, read it with `getComputedStyle(document.documentElement).getPropertyValue('--color-primary')`, and read it again when the theme changes.

## Theme Switching

The app follows the operating system until the user picks a theme. Let Electron hold the choice: [`nativeTheme.themeSource`](https://www.electronjs.org/docs/latest/api/native-theme) is `system`, `light` or `dark`, and it changes what `prefers-color-scheme` reports to the page, along with native menus and dialogs.

So put the dark tokens under the media query only. The `data-theme` attribute in SKILL.md is not needed here:

```css
@layer tokens {
  :root {
    color-scheme: light dark; /* scrollbars and form controls follow the theme too */
  }

  @media (prefers-color-scheme: dark) {
    :root {
      --color-surface: oklch(15% 0 0);
      /* … the other dark values from SKILL.md */
    }
  }
}
```

```ts
// Main process. Set the saved choice before the first window opens, so it never flashes.
nativeTheme.themeSource = settings.theme // 'system' until the user chooses

ipcMain.handle('theme:set', (event, theme: unknown) => {
  assertTrustedSender(event)
  if (theme !== 'system' && theme !== 'light' && theme !== 'dark') throw new Error('Invalid theme')
  nativeTheme.themeSource = theme
  saveTheme(theme)
})
```

Give the user all three choices, with "Use system setting" as one of them. Save the choice in the main process, in the app's `userData` folder, not in `localStorage`, which the main process cannot read before the window opens. Set the window's `backgroundColor` from `nativeTheme.shouldUseDarkColors`, so that it does not open white in a dark theme.

Playwright reports a light theme whatever the app chose. Pass `colorScheme: null` to `electron.launch` in a test that checks the theme.

## Content Security Policy

The styles above need nothing beyond `style-src 'self'` in a packaged app:

- A build puts all CSS in files that the page links to. Vite's development server injects `<style>` elements instead, so development needs `style-src 'self' 'unsafe-inline'`.
- React's `style` prop sets styles through the DOM, which the policy allows. A `style="…"` attribute in an HTML string is blocked.
- Avoid libraries that create `<style>` elements at run time (most CSS-in-JS libraries). They need `'unsafe-inline'` in the packaged app too.
- Bundle fonts and images with the app. Do not load them, or a stylesheet, from the web. Vite turns small assets into `data:` URLs, which `img-src 'self' data:` allows for images. For a small font, set `build.assetsInlineLimit` to `0` rather than allowing `data:` fonts.

## Review Checklist

- [ ] Component styles are in a `.module.css` file beside the component, and every rule starts with a class
- [ ] `:global` is used only where nothing else works
- [ ] The `style` prop sets custom properties only
- [ ] The theme works in all three settings, and the window opens in the right one
- [ ] Nothing loads styles or fonts from the web or creates `<style>` elements at run time

## References

- [Vite: CSS Modules](https://vite.dev/guide/features#css-modules)
- [Electron: `nativeTheme`](https://www.electronjs.org/docs/latest/api/native-theme)
- [Electron: dark mode](https://www.electronjs.org/docs/latest/tutorial/dark-mode)
- [MDN: `style-src`](https://developer.mozilla.org/en-US/docs/Web/HTTP/Reference/Headers/Content-Security-Policy/style-src)
