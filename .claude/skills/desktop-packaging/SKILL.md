---
name: "desktop-packaging"
description: "Packaging and signing the Electron and .NET app with electron-builder: bundling the self-contained .NET host, the Windows installer, AppImage and Flatpak for Linux, Flatpak permissions, Windows code signing, automatic updates and a CI workflow. Use when setting up or changing electron-builder.yml, building an installer or package, signing a release, adding updates, or when a packaged app does not start."
---

# Desktop Packaging

Takes a working app (see `electron-dotnet`) to a Windows installer, an AppImage and a Flatpak bundle with electron-builder, which the generated app already includes. Build only the formats in the Project profile.

**Check the version first.** This skill was tested with electron-builder 26. The website shows the documentation for the next major version by default, and defaults differ between the two. For version 26, use the pages under <https://www.electron.build/v26/docs/configuration>.

**What has been tested:** the Windows installer, the AppImage and the Flatpak, built on GitHub-hosted runners. Each app started, reached its .NET host, and had the fuses below. The Windows app also installed, closed with its host, and uninstalled. **Not tested:** code signing, installing an update, and any package on a real desktop. Tell the user which steps are new to the project, and try each one before a release depends on it.

## Prepare the app

Set the app's identity before the first package. The generated values are placeholders:

- `src/desktop/package.json`: `name` (used in file names), `version`, `description`, `author`, and `desktopName`, which is the app ID with `.desktop` after it. Linux desktops use it to match a window to its icon.
- `src/desktop/build/`: replace the icons with the project's own.

```bash
npm pkg set name="orders" description="…" author="…" desktopName="com.acme.orders.desktop"
```

## Bundle the .NET host

Publish the host for each platform, self-contained, so the user needs no .NET installation:

```bash
dotnet publish src/{{NAMESPACE}}.Host -c Release -r linux-x64 --self-contained -p:PublishSingleFile=true -o artifacts/host/linux-x64
dotnet publish src/{{NAMESPACE}}.Host -c Release -r win-x64 --self-contained -p:PublishSingleFile=true -o artifacts/host/win-x64
```

The folder names match electron-builder's `${os}-${arch}`, and Git ignores `artifacts/`. `extraResources` copies the right one into the app's resources folder as `host`, where `hostPath()` in `index.ts` looks for it. A single file is also a single file to sign. Do not turn on trimming or Native AOT without testing every message: StreamJsonRpc and the JSON serializer use reflection.

## Configure electron-builder

Edit the generated `src/desktop/electron-builder.yml`. Keep its `files` list, and add `'!e2e/*'` to it. Remove the `mac` and `dmg` sections, and the `snap` and `deb` targets. The rest becomes:

```yaml
appId: com.acme.orders          # the App ID from the Project profile
productName: Acme Orders
extraResources:
  - from: ../../artifacts/host/${os}-${arch}
    to: host
    filter: ['**/*', '!**/*.pdb']
electronFuses:                  # explained in the electron-security skill
  runAsNode: false
  enableCookieEncryption: true
  enableNodeOptionsEnvironmentVariable: false
  enableNodeCliInspectArguments: false
  enableEmbeddedAsarIntegrityValidation: true
  onlyLoadAppFromAsar: true
  grantFileProtocolExtraPrivileges: false
toolsets:
  appimage: 1.0.3               # the static runtime, see AppImage below
win:
  target: nsis
nsis:
  artifactName: ${name}-${version}-setup.${ext}
linux:
  target: [AppImage, flatpak]   # the formats from the Project profile
  category: Utility
  syncDesktopName: true
appImage:
  artifactName: ${name}-${version}-${arch}.${ext}
flatpak:
  artifactName: ${name}-${version}-${arch}.${ext}
  runtimeVersion: '26.08'
  baseVersion: '26.08'
  finishArgs:
    - --share=ipc
    - --socket=wayland
    - --socket=fallback-x11
    - --device=dri
    - --talk-name=org.freedesktop.secrets
npmRebuild: false
publish: null                   # until the project adds updates
```

Then build on the platform the package is for:

```bash
npm run build && npx electron-builder --linux --publish never     # on Linux
npm run build && npx electron-builder --win --publish never       # on Windows
```

The result is in `src/desktop/dist/`.

## AppImage or Flatpak

| | AppImage | Flatpak |
|---|----------|---------|
| What the user gets | One file. Make it executable and run it | A bundle to install with `flatpak install --user <file>` |
| Needs on the user's machine | FUSE to mount itself (`fusermount` or `fusermount3`) | Flatpak, and a download of the shared runtime the first time |
| Isolation from the user's files | None: it can do what the user can | A sandbox with declared permissions |
| Chromium's own sandbox | Depends on the system, see below | Works, through the base app's `zypak` |
| Menu entry and icon | Only if the user adds them | Added on installation |
| Building | On any Linux machine | Needs Flatpak tools and about 3 GB of runtimes |

Ship one or both. An AppImage suits tools that people download and try, and apps that need broad access to the machine. A Flatpak suits apps that people install and keep, and that can live with declared permissions.

### AppImage

`toolsets.appimage` selects the [static runtime](https://www.electron.build/v26/docs/appimage). Version 26 still defaults to the older one, which needs FUSE 2 on the user's machine, and always starts the app with Chromium's sandbox off.

**When Chromium's sandbox is off.** The static runtime's start script runs `unshare -Ur true` to find out whether an ordinary user can create a user namespace. If that fails, it adds `--no-sandbox`. It fails on [Ubuntu 23.10 and later](https://chromium.googlesource.com/chromium/src/+/main/docs/security/apparmor-userns-restrictions.md) with default settings, in most containers, and where an administrator has turned user namespaces off. An AppArmor profile for the app alone does not help, because the script tests `unshare`, not the app.

There the app still runs, with one layer of defence fewer. So:

- Log a warning at start when `app.commandLine.hasSwitch('no-sandbox')` is true.
- If the app shows content from outside, ship the Flatpak as well, and recommend it for those systems.

### Flatpak

electron-builder makes a [single-file bundle](https://www.electron.build/v26/docs/flatpak).

**Runtime version.** Always set `runtimeVersion` and `baseVersion`, to the same value. Version 26 defaults to 20.08, which stopped receiving security fixes years ago. Freedesktop runtimes get about two years of support. List the versions with `flatpak remote-ls --user flathub --all | grep Electron2.BaseApp`, choose a supported one, and check it with every release.

**Permissions.** Setting `finishArgs` replaces electron-builder's defaults, which include the user's whole home folder, the network and sound. Start from this list, and add a permission only when a feature needs it:

| Permission | Why |
|------------|-----|
| `--share=ipc` | Shared memory with the X11 server. Without it, drawing under X11 is slow or fails |
| `--socket=wayland` | The window, on a Wayland desktop. Electron 38 and later use Wayland there by default |
| `--socket=fallback-x11` | The window, on an X11 desktop only |
| `--device=dri` | Graphics acceleration |
| `--talk-name=org.freedesktop.secrets` | The secret store, for `safeStorage`. Leave it out if the app stores no secrets |

Common additions, each an ask-first decision:

| Permission | When |
|------------|------|
| `--share=network` | The app or the host connects to a server |
| `--talk-name=org.kde.kwalletd6` | The app stores secrets and runs on KDE Plasma, where Electron uses KWallet |
| `--socket=pulseaudio` | The app plays or records sound |
| `--filesystem=xdg-documents/Acme:create` | The app keeps files in one known folder. Prefer file dialogs, which give access to the file the user picks without a permission |

Never use `--filesystem=home`, `--filesystem=host`, `--socket=session-bus` or `--device=all`. To find what a feature needs, run the app with `flatpak run --log-session-bus <app ID>`.

**The .NET host** is in `/app/lib/<app ID>/resources/host`, and starts in the same sandbox with the same permissions. No extra permission is needed. It cannot run programs that are installed on the user's system.

**The secret store.** Test that `canStoreSecrets()` from `electron-security` returns true in the installed Flatpak, on a desktop with a secret store.

**Build tools.** The dev container does not include them, because of their size. Build the Flatpak in CI, or on a Linux machine with:

```bash
sudo apt-get install -y flatpak flatpak-builder
flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo
```

The remote must be a user-level one. The first build downloads the runtimes. A failed build says only `flatpak failed with status code 1`: run it again with `DEBUG=@malept/flatpak-bundler` to see why.

## Windows installer

The default [NSIS installer](https://www.electron.build/v26/docs/nsis) installs for the current user with one click, and needs no administrator rights. Keep that unless the user asks for more.

### Signing

Without a signature, Windows warns the user that the publisher is unknown. A new certificate can still show a SmartScreen warning until the file has been downloaded often enough.

| Option | Suits | Notes |
|--------|-------|-------|
| [Artifact Signing](https://learn.microsoft.com/en-us/azure/artifact-signing/quickstart) (formerly Trusted Signing) | Most projects that qualify | A Microsoft cloud service, so there is no key file to protect. Public certificates go to organisations in the US, Canada, the EU, the UK, Australia, New Zealand, Japan, South Korea, Singapore, Switzerland, Norway and Israel. **Individual developers qualify only in the US and Canada.** Checking an identity can take weeks |
| A certificate from a certificate authority | Everyone else | The key must be in a hardware token or the authority's cloud service. Ask how it works with a CI runner before buying |
| No signature | Testing, and apps for a known group | Say so in the download instructions |

Check the current list and terms before advising the user: they change.

For Artifact Signing, add this to `electron-builder.yml`:

```yaml
win:
  target: nsis
  azureSignOptions:
    publisherName: Acme Ltd                              # exactly the certificate's common name
    endpoint: https://weu.codesigning.azure.net/
    codeSigningAccountName: acme-signing
    certificateProfileName: acme-public
```

These values are not secret. The [signing step](https://www.electron.build/v26/docs/features/code-signing/code-signing-win) runs on Windows, and reads `AZURE_TENANT_ID`, `AZURE_CLIENT_ID` and `AZURE_CLIENT_SECRET` from the environment.

electron-builder signs every `.exe`, including the .NET host in `extraResources`. If you publish the host as many files instead of one, list its `.dll` files in `win.signExts`. In a release build, add `--config.forceCodeSigning=true`, so that a build without a signature fails instead of passing quietly. Check the result with `Get-AuthenticodeSignature` on the installer, the installed app and `resources\host\{{NAMESPACE}}.Host.exe`.

## Updates

The Windows installer and the AppImage can update themselves with [electron-updater](https://www.electron.build/v26/docs/features/auto-update). It is a new dependency, and it contacts a server from the user's machine, so ask first.

1. `npm install electron-updater`, and set `publish` to where the releases are, for example `provider: github` with `owner` and `repo`. The build then also writes `latest.yml` and `latest-linux.yml`, which must be published with the packages.
2. Start it only in the packages that it supports. Ask the user before downloading, and **stop the .NET host before installing**, because Windows cannot replace a program that is running. `quitAndInstall()` starts the installer before the app's `before-quit` handler runs, so that handler is too late:

   ```ts
   import electronUpdater from 'electron-updater'

   /** Call it after the window opens. Handle its rejection: the user may be offline. */
   export async function offerUpdate(host: Host, ask: (version: string) => Promise<boolean>): Promise<void> {
     if (!app.isPackaged || (process.platform !== 'win32' && !process.env['APPIMAGE'])) return
     const { autoUpdater } = electronUpdater
     autoUpdater.autoDownload = false
     const update = await autoUpdater.checkForUpdates()
     if (!update?.isUpdateAvailable || !(await ask(update.updateInfo.version))) return
     await autoUpdater.downloadUpdate()
     await host.stop()
     autoUpdater.quitAndInstall()
   }
   ```

**An update runs with the user's rights, so its source must be trusted.** What electron-updater checks:

| Package | Check |
|---------|-------|
| Windows installer | A SHA-512 hash from `latest.yml`, and that the publisher in the signature matches. **Without `publisherName` in the configuration, or without signing, only the hash** |
| AppImage | The hash only |

The hash comes from the same place as the file, so it finds a damaged download, not a hostile one. Therefore: use HTTPS, let only the release workflow publish, protect that account with two-factor authentication, and sign Windows builds. Leave `allowDowngrade` off.

## Build in CI

The template ships no workflow. Add one when the project first needs a package. `ci-cd-ssdf-security` has the rules for permissions, pinned actions and secrets, and `release-gate` decides whether a version may ship. This is a starting point for `.github/workflows/package.yml`:

```yaml
name: Package

on:
  pull_request:
  push:
    tags: ['v*']

permissions:
  contents: read

defaults:
  run:
    shell: bash # on Windows too, so that a failing command stops the step

jobs:
  # Unsigned packages. No secrets, so it is safe on pull requests.
  package:
    strategy:
      fail-fast: false
      matrix:
        include:
          - { os: ubuntu-24.04, rid: linux-x64, target: --linux }
          - { os: windows-2025, rid: win-x64, target: --win }
    runs-on: ${{ matrix.os }}
    timeout-minutes: 45
    steps:
      - uses: actions/checkout@3d3c42e5aac5ba805825da76410c181273ba90b1 # v7.0.1
      - uses: actions/setup-dotnet@0f4a354dd5547a28c70b7853dbd95d5b67886e73 # v6.1.0
        with:
          global-json-file: global.json
      - uses: actions/setup-node@8fccf151e3ba8038c300f83b40c8fd1e94f9c5ce # v7.2.0
        with:
          node-version: 26

      - name: Install the Flatpak tools
        if: runner.os == 'Linux'
        run: |
          sudo apt-get update
          sudo apt-get install -y flatpak flatpak-builder
          flatpak remote-add --user --if-not-exists flathub https://dl.flathub.org/repo/flathub.flatpakrepo

      - name: Publish the .NET host
        run: dotnet publish src/{{NAMESPACE}}.Host -c Release -r ${{ matrix.rid }} --self-contained -p:PublishSingleFile=true -o artifacts/host/${{ matrix.rid }}

      - name: Build the packages
        working-directory: src/desktop
        run: |
          npm ci
          npm run build
          npx electron-builder ${{ matrix.target }} --publish never

      - uses: actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9 # v7.0.2
        with:
          name: packages-${{ matrix.rid }}
          if-no-files-found: error
          path: |
            src/desktop/dist/*.exe
            src/desktop/dist/*.AppImage
            src/desktop/dist/*.flatpak
            src/desktop/dist/latest*.yml
```

Adjust it for the project: drop the Flatpak step if the project ships no Flatpak, and look up the current action versions.

**Signing goes in a second job**, never in the one above:

- It runs only for a version tag (`if: startsWith(github.ref, 'refs/tags/v')`) and needs the first job to pass.
- It uses a GitHub environment with required reviewers (`environment: release`). The signing secrets belong to that environment, so a pull request build cannot read them.
- It builds the Windows package again from the tag, with the `AZURE_…` values set on that one step and `--config.forceCodeSigning=true`.
- Prefer a short-lived sign-in with `azure/login` and OpenID Connect to a stored client secret. The signing tool can use the Azure CLI's sign-in, but this has not been tested with electron-builder, so try it first.

Uploading to a release is a further step with its own `contents: write` permission. Do it after `release-gate`.

## Check a package

Do this for each format, on a real desktop, before a release:

- [ ] The app starts, and a screen that needs the .NET host works
- [ ] Closing the app ends the host process
- [ ] The window has the right icon and name in the taskbar and the menu
- [ ] A secret that the app saves is still there after a restart
- [ ] `npx @electron/fuses read --app <executable>` shows the fuses as configured
- [ ] **Windows:** the signatures are valid; install, start, update over the previous version, and uninstall
- [ ] **AppImage:** it starts on a system without FUSE 2, and the log shows whether Chromium's sandbox is on
- [ ] **Flatpak:** `flatpak info --user -M <app ID>` lists only the intended permissions. `fallback-x11` also shows as `x11`

Playwright cannot drive a package that has the fuses above (see `electron-security`). For an automated test of a package, build one with that single fuse changed, and pass the program in `dist/linux-unpacked` or `dist/win-unpacked` to Playwright as `executablePath`, in place of `args`. Never publish that build:

```bash
npx electron-builder --dir --publish never --config.electronFuses.enableNodeCliInspectArguments=true
```

## Common problems

| Symptom | Cause |
|---------|-------|
| `spawn … ENOENT` in the packaged app only | The host was not published for this platform before packaging, or `extraResources` points to another folder |
| The AppImage prints `Cannot mount AppImage, please check your FUSE setup` | No `fusermount` on the machine, as in most containers. Start it with `--appimage-extract-and-run` |
| The Flatpak build fails with `Failure spawning rofiles-fuse` or `is not a valid icon: bwrap: …` | It runs in a container that lacks FUSE or user namespaces. Build on a virtual machine, such as a GitHub-hosted runner |
| The Flatpak build fails with `not installed` or finds no remote | Flathub was added system-wide only. Add it with `--user` |
| Windows shows the generated name or icon | The placeholder values are still in `package.json`, `electron-builder.yml` or `build/` |
