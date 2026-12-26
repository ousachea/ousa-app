# Ousa’s Apps

Small tools for everyday jobs, and simple trackers for the things in your life, in one web app.
Sign in with Google to open the apps; your data then syncs across your devices, and nobody else using the same device can see it. (The CV page stays public.)

Built with [Nuxt](https://nuxt.com) (Vue 3, Nitro, Vite) and Firebase (Google sign-in and Firestore).

![The home page: a Rubik’s cube whose stickers open the apps, with the apps listed below](docs/screenshots/home.png)

**Watch the 25-second tour** (click to play):

[![The launch video: the cube shuffling next to “18 apps. One cube.”](docs/launch.jpg)](docs/launch.mp4)

## Download and install

| Your computer | Download |
|---|---|
| Mac (Apple silicon or Intel) | [Ousas-Apps-mac.dmg](https://github.com/ousachea/ousa-app/releases/latest/download/Ousas-Apps-mac.dmg) |
| Windows (64-bit) | [Ousas-Apps-win.exe](https://github.com/ousachea/ousa-app/releases/latest/download/Ousas-Apps-win.exe) |

**Mac:** open the file and drag Ousas Apps into Applications. The app isn’t signed with a paid Apple certificate, so
macOS blocks the first launch: open it once, then go to System Settings → Privacy & Security and click **Open Anyway**.

**Windows:** run the file. If SmartScreen appears, click **More info**, then **Run anyway**.

The desktop app runs on your own computer. What you save stays there: Google sign-in and sync are off, so use
Settings to back up or move your data. To update, download the latest version and install it over the old one; your data stays.

## The apps

**Tools**

| App | What it does |
|---|---|
| QR code | Turn a link or text into a QR code, with colours, logo and frame, and download it |
| Phone checker | Check a Cambodian number and see its network; check a whole address book |
| Image compressor | Make images and PDFs smaller, in the browser, without uploading them |
| Text tools | Change text to any case, or compare two versions and see what changed |
| Passwords | Make strong passwords and save them, encrypted on this device |
| KHR/USD exchange | See whether an exchange rate makes you gain or lose money |
| Phone battery | See how much of your battery is left compared with when it was new |
| Salary & raise | Work out what a raise is really worth after Cambodian salary tax |
| Speed test | Test your download, upload, ping and jitter on a live dial, see what it’s good for and how close you get to your plan |
| Claude usage | Your Claude API spend from Anthropic’s Usage and Cost reports (Admin API key, kept in the browser), and Claude Code usage from its local logs |

**Life**

| App | What it does |
|---|---|
| Things I own | What you own, what you paid and what it’s worth today; filter from the summary, hide categories, or leave items out of the totals |
| What should I eat? | Swipe through your saved foods and places until one sounds good |
| Weight | Log your weight and see the trend |
| Calendar | Count down to dates, with Cambodian public holidays and a full-screen clock screen saver; its Renewals tab shows what your subscriptions cost and when they renew |
| Bookmarks | Save links in folders and pin the ones you open every day; paste one link or several at once, and each site’s preview image, description and icon fill in. Pin folders, pin a link to the top of its folder, share a folder as a public page, and duplicates are flagged |
| Notes | Fast notes with folders, checklists, tables, links between notes and version history; focus mode, and Markdown in and out (a .zip of .md files works with Obsidian) |
| Gold tracker | Live gold price in chi and damlung, and what your gold is worth now |
| 2048 | The sliding-tile game: arrow keys or swipe, undo a move, and your best score is kept |

### Screenshots

Every app with saved data has example data: click its icon to try it without touching your own.

| | |
|---|---|
| ![Things I own: what everything is worth, and where the value is](docs/screenshots/things.png) | ![Notes: folders, the list and the editor side by side](docs/screenshots/notes.png) |
| **Things I own** | **Notes** |
| ![Renewals: monthly cost and the next 30 days of renewals](docs/screenshots/renewals.png) | ![Gold tracker: the live price and what your gold is worth](docs/screenshots/gold.png) |
| **Renewals** | **Gold tracker** |
| ![Bookmarks: save a link, pinned links, folders and the list with each site's preview image](docs/screenshots/bookmarks.png) | ![Weight: latest weigh-in and the trend chart](docs/screenshots/weight.png) |
| **Bookmarks** | **Weight** |
| ![QR code: a live preview with colour and shape options](docs/screenshots/qr.png) | ![Renewals in dark mode](docs/screenshots/renewals-dark.png) |
| **QR code** | **Dark mode** |
| ![Speed test: the dial after a test, with ping, download, upload and what the connection is good for](docs/screenshots/speed.png) | ![Speed test in dark mode, testing download](docs/screenshots/speed-dark.png) |
| **Speed test** | **Speed test, mid-test** |

On a phone, Notes works like Apple Notes (folders, a folder’s notes, then the note full screen), and the
apps menu opens from the top bar:

<p>
  <img src="docs/screenshots/phone-notes-list.png" width="200" alt="Notes on a phone: the list grouped by Favourites, Today and Yesterday">
  <img src="docs/screenshots/phone-notes-note.png" width="200" alt="Notes on a phone: a note open full screen with the formatting bar">
  <img src="docs/screenshots/phone-things.png" width="200" alt="Things I own on a phone">
  <img src="docs/screenshots/phone-menu.png" width="200" alt="The apps menu on a phone, three apps to a row">
</p>

Each app has its own keyboard on a phone: number fields get a keypad and text fields a full keyboard, each with the
app’s own keys on top. The 🌐 key switches a field to the phone’s keyboard, for Khmer, emoji or voice:

<p>
  <img src="docs/screenshots/phone-keypad.png" width="200" alt="Phone checker’s keypad, with Cambodian network prefixes above the digits">
  <img src="docs/screenshots/phone-things-keypad.png" width="200" alt="Things I own’s Add form with the price keypad, with price keys like 99 and 499">
  <img src="docs/screenshots/phone-bookmarks-keys.png" width="200" alt="Bookmarks with the app’s keyboard: link keys like https:// and .com above the letters, with / and . beside the space bar">
</p>

Shared across the apps: search everything (⌘K / Ctrl K), the apps menu (M), a breadcrumb in the top bar (Ousa’s Apps › the app › its folder or section), example data from each app’s icon,
each app’s own settings (the Settings button in its header), right-click or long-press menus (rows don’t repeat
their buttons), select several and act on them together, a Recycle Bin that keeps deleted things for 30 days, each app’s own keyboard on phones (a keypad with its amounts, steps or network prefixes for numbers, and a full keyboard with its own keys for text), full screen on phones from your first tap, a splash screen when it opens on a phone, light and dark themes, sounds, and installing it as an app
on a phone or computer. A quick sign-in password (Settings → Account & sync) signs you back in without the Google window.

**Import and export** live in Settings: each app’s settings popup has Import & export for that app’s data and
settings (with CSV, browser bookmarks or Markdown where the app has them, under More formats), and the main
Settings page backs up and restores everything at once. Restores always show a preview first, and a full backup can
be imported into a single app.

## Getting started

You need **Node.js 22.21+, 24.11+ or 26+** (Nuxt warns on other versions) and npm.

```bash
npm install
npm run dev
```

The app runs at http://localhost:3000. Without Firebase settings everything still works and is saved in the
browser; sign-in and sync stay off.

### Firebase (sign-in and sync)

1. In the [Firebase console](https://console.firebase.google.com), create a project, add a **web app**, enable
   **Google** sign-in under Authentication, and create a **Firestore** database. For the quick sign-in password,
   also enable **Email/Password** sign-in (it's linked to the same Google account, so it opens the same data).
2. Publish the rules in [`firestore.rules`](firestore.rules): each signed-in user can only read and write their own
   data under `users/{uid}`. The CV page (`/cv`) is the one public document, `public/cv`: anyone can read it, and
   only the owner's Google account can edit it (the email in the rule should match `NUXT_PUBLIC_OWNER_EMAIL`).
   Shared bookmark folders live in `shares/{id}`: anyone with the link can read one (at `/shared/<id>`), and only
   the account that shared it can change or delete it. Bookmarks' own notes are never part of a share.
3. Create a `.env` file in the project root (it’s git-ignored):

   ```bash
   # Firebase web app (Project settings → Your apps). Public by design; the Firestore rules protect the data.
   NUXT_PUBLIC_FIREBASE_API_KEY=
   NUXT_PUBLIC_FIREBASE_AUTH_DOMAIN=
   NUXT_PUBLIC_FIREBASE_PROJECT_ID=
   NUXT_PUBLIC_FIREBASE_APP_ID=

   # The Google account the app signs in to; Google offers it first
   NUXT_PUBLIC_OWNER_EMAIL=

   # Optional: the public address for canonical links and share images, e.g. https://ousa.app
   NUXT_PUBLIC_SITE_URL=

   # Optional, development only: use the local Firebase emulators (Firestore 8089, Auth 9099)
   # NUXT_PUBLIC_FIREBASE_EMULATOR_HOST=127.0.0.1
   ```

`.env` is only read in development. A deployed site needs the same variables set in its host’s environment.

### Testing on a phone

Google sign-in and the password vault need https (or localhost), so phones on your Wi-Fi need a certificate:

```bash
npm run dev:lan
```

The first run makes a self-signed certificate for this Mac’s Wi-Fi address in `.certs/` (run
`sh scripts/dev-cert.sh` again if the address changes). Open the https address it prints on your phone and
accept the certificate warning.

## Scripts

| Command | What it does |
|---|---|
| `npm run dev` | Development server on http://localhost:3000 |
| `npm run dev:lan` | Development server over https on your network, for phones |
| `npm run build` | Production build in `.output/` |
| `npm run preview` | Run the production build locally |
| `npm run generate` | Pre-render a static site |
| `npm run og:images` | Re-render the share images in `public/og/` (needs a production server; see the script) |

`scripts/pwa-icons.cjs` re-renders the install icons in `public/icons/` from `public/favicon.svg`.

## How it fits together

```
app/
  pages/          one page per app (qr.vue, notes.vue, …), plus settings, trash, the home page and shared/[id]
                  (a shared bookmark folder, readable without signing in)
  components/     shared UI: ToolPage (every app's header), SiteBar (top bar), FloatingNav (apps menu),
                  CommandPalette, ContextMenu, BulkBar, Modal, SettingRow / SettingChoice, …
  composables/    shared behaviour: useCollection (a synced list), useSync, useVault, usePrefs,
                  useAppPrefs (each app's settings), useRowMenu, useBulkSelect, useDraft, …
  utils/          the app list (tools.ts), sync engine (sync.ts), backups (backup.ts), money, dates, per-app logic
  assets/css/     main.css: colours, spacing and shared styles for every app
server/
  api/            exchange rate, holidays, link previews, site logos, food photos, shared bookmark folders
  routes/         robots.txt and sitemap.xml
public/           icons, share images, manifest
```

- **Adding an app:** add it to `TOOLS` in `app/utils/tools.ts` (name, summary, colour, icon, group) and create
  `app/pages/<name>.vue` wrapped in `<ToolPage>`. The home page, apps menu, search and sitemap pick it up.
- **Data:** an app’s records live in a `useCollection('<name>')` list. It’s saved on the device first, works
  offline, and syncs to Firestore when signed in. Deleted records go to the Recycle Bin.
- **Passwords** are encrypted in the browser (PBKDF2 → AES-256-GCM) and never leave it unencrypted.

[`CHECKLIST.md`](CHECKLIST.md) records each improvement, where it lives in the code, and anything left to do.

## Desktop app

`desktop/` is a small Electron app that runs the production build on `127.0.0.1` and shows it in a window. To build the
installer for the computer you’re on (it lands in `desktop/dist/`):

```bash
npm run build
cd desktop && npm ci && npm run dist
```

Each new version in `APP_RELEASES` (`app/utils/changelog.ts`) gets Mac and Windows installers on its GitHub release.

## Deploying

`npm run build` produces a Node server in `.output/` (`node .output/server/index.mjs`). Any host that runs
Node works; see the [Nuxt deployment docs](https://nuxt.com/docs/getting-started/deployment). Set the
`NUXT_PUBLIC_*` variables above in the host’s environment, and add the site’s domain to Firebase
Authentication → Settings → Authorised domains so Google sign-in works there.
