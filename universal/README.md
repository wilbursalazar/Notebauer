# Notebauer universal workspace

The shared TypeScript and React workspace runs inside Electron on desktop and Capacitor on mobile. It calls a common vault interface. Electron connects that interface to the existing desktop vault through its preload bridge. Capacitor connects it to Markdown files in private app storage. The shared editor has no Node.js dependency.

## Desktop preview

Install dependencies with `npm ci` in `electron` and `universal`, then run `npm --prefix electron run start:shared` from the repository root. The shared preview has its own recent vault list. Use a copy of a vault for testing since edits save to whichever folder you open.

Run `npm --prefix electron run test:shared` to check the real Electron window with a temporary vault. The test checks manuscript discovery, saves that preserve BOM and CRLF, and protection against outside edits.

## Mobile preview

Run `npm --prefix universal run sync:mobile` to build the shared UI and copy it into both native projects. Open `universal/ios/App/App.xcodeproj` in Xcode or `universal/android` in Android Studio. Both projects use `com.notebauer.universal.preview` to keep preview storage separate from other Notebauer apps.

The iPhone and iPad target compiled unsigned and bundled the shared web assets and filesystem privacy manifest. Android generated and synced with the filesystem plugin. Android compilation and on-device tests for all mobile targets are pending.

## Parity status

The first workspace slice lists vault cards and Exposition manuscripts, opens them in the existing Markdown editor, and saves edits with revision checks. The desktop preview uses the existing Electron vault implementation. The mobile adapter starts with a private sample manuscript.

The installed references on December 5, 2026 were Notebauer Swift 1.14.2 (build 21) and the Tauri beta 2.0.0 (build 2.0.5). The `claude/card-library` branch includes later Card Library changes and an unverified iOS print checkpoint (`d8e147c`). The `claude/exposition-wip` branch contains the research pane draft (`5675668`). Read these as behavior references while porting, with Swift as the primary baseline.

The next core work is the Exposition outline, research pane, card stacks and drag and drop, followed by library management and native-quality touch editing on iPhone and iPad. Print and PDF output need comparison with Swift, and launch and editing responsiveness need measurement on each target. CSS themes, snippets, and the platform-independent add-on API are still pending.
