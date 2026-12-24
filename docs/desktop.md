# Vibloom desktop builds

Vibloom uses Electron as a secure desktop shell around the same React/Vite renderer deployed to the web. Windows, macOS, and the static website share the player, library, storage contract, lyrics, and Live2D code.

The desktop app follows the system light or dark appearance. Electron matches the window background to the system at startup, and the renderer updates the library, player, and open dialogs when the appearance changes.

## Local development

Install dependencies and open the Electron app with Vite hot reload:

```bash
npm ci
npm run desktop:dev
```

Run the production renderer inside Electron without opening a visible window:

```bash
npm run desktop:smoke
```

The smoke check verifies the custom `vibloom://app` origin, React mount, Live2D renderer, IndexedDB, and OPFS support in Electron.

Build an unpacked application for local inspection:

```bash
npm run desktop:dir
```

Build a macOS ARM64 DMG and ZIP on macOS:

```bash
npm run desktop:package:mac
```

Build a Windows x64 NSIS installer on Windows:

```bash
npm run desktop:package:win
```

Artifacts are written to `release/` and are intentionally excluded from Git.

## CI/CD releases

`package.json` is the single source of truth for the Vibloom code and candidate
build version. Vite injects that value into the shared renderer, and Electron
Builder uses the same value for the desktop application and installer filenames.
Do not duplicate the version in UI source files or workflow variables. The
release manifest is different: it records the latest version already published,
so it may trail `package.json` on a feature branch. Release Please updates it
with the release PR; a manual release must update it to the published version too.

Merges to `main` run `.github/workflows/release-please.yml`. Conventional Commit
messages update one release pull request:

- `fix:` proposes a patch release.
- `feat:` proposes a minor release.
- `feat!:` or a `BREAKING CHANGE` footer proposes a major release.

Merging that release pull request updates `package.json`, `package-lock.json`, the
release manifest, and `CHANGELOG.md`, then creates the matching `v*` tag and GitHub
Release. The tag starts `.github/workflows/desktop-release.yml`, which has three
paths:

- Pull requests and pushes to `main` run lint, tests, the web build, a headless Electron smoke test, and a production dependency audit.
- A manual **Desktop CI and Release** run uses the same macOS signing/notarization checks and packages macOS and Windows installers and exposes them as downloadable workflow artifacts for 30 days. Supplying an existing `v*` tag in its `release_tag` input also publishes those artifacts to that GitHub Release, which makes failed packaging runs safely resumable.
- Pushing a version tag such as `v1.1.0` packages both platforms and uploads the installers to a GitHub Release.

The workflow creates macOS x64 and ARM64 DMG/ZIP files and a Windows x64 NSIS installer. Its final release job consolidates both macOS architectures into `latest-mac.yml`, creates Windows `latest.yml`, and uploads those files with the update payloads and blockmaps. Do not hand-edit or reuse update metadata from another build: its SHA-512 values must match the uploaded installers exactly.

## Version checks and automatic updates

The version beside the Vibloom logo is an update button in both runtimes. The web build checks the public GitHub Releases API and sends users to the latest download. Installed desktop builds use `electron-updater` through the narrow preload bridge in `desktop/preload.cjs`:

Installed apps check silently 15 seconds after startup and every six hours, including after sleep or returning to the app when a check is due. The version button indicates an available update; it still supports manual checks. Checks never start downloads automatically or interrupt a pending download.

The update window shows **What's new** for the offered version, including while downloading and before restarting. The installed version's changelog is bundled for offline reading. New-version notes come from that exact GitHub release tag; a notes request failure does not block downloading or installing. Notes render as text, headings and lists, with a **Full release notes** link that opens the matching release externally on desktop. The release workflow publishes the version's `CHANGELOG.md` entry as its release body.

1. Vibloom checks automatically, or the user checks from the version button.
2. Vibloom reads the update metadata from the public GitHub Release.
3. If a newer version exists, the user chooses **Download update**.
4. After checksum and signature validation, **Restart and install** applies it.

macOS selects the matching Apple Silicon or Intel ZIP from the shared metadata. Windows uses the NSIS installer. macOS auto-update requires the same Developer ID signing already enforced by the release workflow; unsigned local development builds intentionally show that automatic updates must be tested from an installed release.

Configure `RELEASE_PLEASE_TOKEN` as a repository Actions secret to enable
automatic version pull requests and tagged releases. It must be a fine-grained
personal access token with repository Contents, Pull requests, and Issues write
access. The workflow exits successfully with an explanatory summary when this
secret is absent; quality checks, Pages deployment, and manual/tagged desktop
packaging remain available.

If the token is unavailable, prepare the version, lockfile, manifest, and changelog
in a reviewed PR. After its checks pass and it is merged, push the matching `v*`
tag at the merge commit. The tag starts desktop packaging and release publication.
The push to `main` deploys the web build separately. Verify the macOS ARM64 and
Intel installers, the Windows installer, and both updater metadata files on the
published release.

Using this token is important because the repository's default `GITHUB_TOKEN`
cannot create pull requests under the current repository security settings, and
tags created by that token do not trigger the separate packaging workflow.

## Optional code signing

Public macOS releases are required to use Developer ID signing and Apple notarization. The workflow fails before packaging when any required macOS credential is absent, and it refuses to upload a build unless strict code-signing, stapler, and Gatekeeper checks all pass.

Apple Silicon and Intel installers run as separate matrix jobs, so signing and notarization proceed in parallel. Apple controls the notarization queue, so its completion time can still vary.

On macOS, closing the main window hides it without destroying the renderer, allowing playback to continue in the background. Reopen it from the Dock; use `Command-Q` when you want to stop playback and fully quit Vibloom.

### macOS

- `MAC_CSC_LINK`: base64 data or a private URL for the Developer ID Application certificate (`.p12`).
- `MAC_CSC_KEY_PASSWORD`: certificate password.
- `APPLE_ID`: Apple developer account email for notarization.
- `APPLE_APP_SPECIFIC_PASSWORD`: app-specific Apple password.
- `APPLE_TEAM_ID`: Apple Developer team ID.

### Windows

- `WIN_CSC_LINK`: base64 data or a private URL for the Windows code-signing certificate (`.pfx`/`.p12`).
- `WIN_CSC_KEY_PASSWORD`: certificate password.

Windows packaging remains available without a certificate for development builds, although unsigned Windows installers can trigger SmartScreen. Public Windows releases should add a trusted signing certificate before broad distribution.

## Desktop security boundary

The renderer has Node integration disabled, context isolation enabled, and Chromium sandboxing enabled. It receives no general-purpose filesystem or IPC API. A standard, secure custom protocol serves only files inside the packaged `dist/` directory; navigation, new windows, webviews, and permission requests are denied.

This preserves browser-level isolation while giving IndexedDB and OPFS a stable application origin. Future native file access should be added through narrow, validated preload methods rather than exposing Node or Electron APIs directly.
