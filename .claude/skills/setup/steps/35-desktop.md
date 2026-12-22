# Desktop

This step records decisions and checks the tools. It creates no Electron or .NET projects of its own: they are created when the first slice needs them.

## Collect the details

Ask for:

- **App ID**, in reverse-domain form, for example `com.acme.orders`. Suggest one from the author and project name. Use only letters, digits and dots, with each part starting with a letter, so that it is valid for every package format. It identifies the installed app to the operating system, so changing it after a release makes the next version a different app.
- **Target platforms:** Windows, Linux or both. Default: both.
- **Linux package formats**, when Linux is a target: AppImage, Flatpak or both. Explain the choice: an AppImage is a single file that runs without installation, and a Flatpak is an installed package that runs in a sandbox with declared permissions. No default.

## Record it

Add these lines to the **Project profile** section of `AGENTS.md`, below the stack:

```markdown
- **App ID:** <app ID>
- **Target platforms:** <platforms>
- **Linux package formats:** <formats, or "not a target">
```

## Checks

Run these and add each to the setup report:

| Check | Command | Passes when |
|-------|---------|-------------|
| Node | `node --version` | It succeeds and prints version 24 or later |
| npm | `npm --version` | It succeeds |
| Virtual display | `xvfb-run -a true` | It exits with code 0; otherwise the fix is to rebuild the dev container |

Done when the three lines are in the Project profile and the three checks are in the setup report.
