# Yabbyville

A private music community web app built with React, Firebase, and Navidrome. Members can browse albums, place stickers on album covers, post on a message board, create shareable lists, add and follow community events on a shared calendar, listen to community radio, and upload files.

Built as a Progressive Web App (PWA) so it can be installed on phones and desktops.

## Quick Start

```bash
git clone <github.com/tomtomwillis/Yabby> , or create a fork of the project to work on yourself
cd Yabby
npm install
cp example.env .env    # then fill in your credentials (see below)
npm run dev            # starts dev server at http://localhost:5173
```

Other commands:

```bash
npm run build      # TypeScript check + production build
npm run lint       # run ESLint
npm test           # unit tests for the data API client and the shadow queue
npm run check      # lint, tests and build together; CI runs this on every pull request
npm run preview    # preview the production build locally
```

## What You Need to Set Up

The app depends on a few external services. Without them, parts of the UI will be empty or non-functional. Here's what each one does and how to connect your own.

### Firebase (required)

Firebase provides **authentication** (email/password login) and **Firestore** (the database for users, messages, stickers, and lists).

1. Create a Firebase project at [console.firebase.google.com](https://console.firebase.google.com)
2. Enable **Authentication** with the Email/Password sign-in method
3. Create a **Firestore Database**
4. Copy your Firebase config values into `.env`:
   ```
   VITE_FIREBASE_API_KEY=
   VITE_FIREBASE_AUTH_DOMAIN=
   VITE_FIREBASE_PROJECT_ID=
   VITE_FIREBASE_STORAGE_BUCKET=
   VITE_FIREBASE_MESSAGING_SENDER_ID=
   VITE_FIREBASE_APP_ID=
   ```
5. Deploy the Firestore security rules from `firestore.rules`:
   ```bash
   firebase deploy --only firestore:rules
   ```

Create user accounts through the Firebase Console.

### Navidrome (required for music features)

[Navidrome](https://www.navidrome.org/) is a self-hosted music server. The app uses the Subsonic API to search albums/artists and display album art. Without it, album carousels, sticker placement search, and artist tagging won't work.

The browser never holds a Navidrome password. It calls the backend's `/api/music/rest/*` proxy, and the proxy account's credentials live only in the backend environment (`NAVIDROME_PROXY_USERNAME`, `NAVIDROME_PROXY_PASSWORD`, `MUSIC_SESSION_SECRET`; see `backend_server/CLAUDE.md`). The frontend only needs the server's address, for links into the Navidrome web UI:

```
VITE_NAVIDROME_SERVER_URL=https://your-navidrome-instance.com
VITE_NAVIDROME_CLIENT_ID=yabbyville
```

### Copyparty (optional - file uploads)

[Copyparty](https://github.com/9001/copyparty) is a self-hosted file upload server. Used on the Upload page. Without it, the upload page will be empty.

```
VITE_COPYPARTY_BASE_URL=
VITE_COPYPARTY_LOCAL_URL=
```

### Request (SLSKD)

URL for your SLSKD instance

```
VITE_SLSK_REQUEST_URL=
```

### Media Management API (optional - cover art and beets import)

An Express.js backend that handles cover art updates (REST) and interactive beets music library imports (WebSocket). The backend is not part of this repository. Without it, the Media Manager page will not function.

```
VITE_MEDIA_API_URL=          # Base URL for the media REST API (defaults to /api/media)
VITE_MEDIA_WS_URL=           # WebSocket URL for the beets terminal (defaults to deriving from window.location)
```
### TMDB (optional - Film Club trailers)

[The Movie Database](https://www.themoviedb.org/) API is used to fetch YouTube trailer links for the Film Club feature. Without it, trailer buttons will not appear on film cards.

1. Create a free account at [themoviedb.org](https://www.themoviedb.org/)
2. Generate an API key in your account settings
3. Add to `.env`:
   ```
   VITE_TMDB_API_KEY=
   ```

### Directory (optional - hide test/system accounts)

Comma-separated Firebase Auth UIDs to hide from the `/directory` member list. Cosmetic only — hidden profiles are still reachable directly.

```
VITE_DIRECTORY_HIDDEN_UIDS=
```

## Firestore Collections

The app uses these Firestore collections. They are created automatically when users interact with the app:

| Collection | Purpose |
|---|---|
| `users` | User profiles (username, avatar, bio, location) |
| `messages` | Message board posts (with `reactions` and `replies` subcollections) |
| `filmClubMessages` | Film Club chat posts (same schema as `messages`, with `reactions` and `replies` subcollections) |
| `filmClub` | Film Club state — one document per month (e.g. `2025-05`) storing `currentFilm`, `nextFilm`, `downloadLinks`, `currentFilmDescription`, `winnerCalculated`, with `submissions` and `votes` subcollections |
| `stickers` | Stickers placed on album covers |
| `lists` | User-created album lists (with `items` subcollection) |
| `news` | Admin-only news posts |
| `places` | Travel recommendations (with `contributions` subcollection per place) |
| `events` | Calendar events (gigs, club nights, radio shows, releases) |
| `eventCities` | Cities used on calendar events, for autocomplete |
| `eventInterests` | Per-member private list of events ticked "interested?" |
| `wiki` | Wiki content — single document `wiki/content` with a `text` field (Markdown) |
| `admins` | Admin user IDs. Granted with `backend_server/scripts/roles.js`, never the Firebase console (roles read from SQLite) |
| `mediaManagers` | Media manager user IDs. Granted with `backend_server/scripts/roles.js`, never the Firebase console |

Security rules are in `firestore.rules` - deploy them to your Firebase project to enforce permissions.

## Project Structure

```
src/
  pages/           # Route pages (Home, Profile, Stickers, Travel, CalendarPage, Wiki, FilmClub, etc.)
  components/
    basic/         # Reusable UI components (Button, Header, Carousel, ForumMessageBox, HelpLink, etc.)
    events/        # Calendar feature components (CalendarMonth/Week, EventForm, EventList, HomeEvents, etc.)
    film/          # Film Club feature components (FilmClub, NowWatching, FilmCard, etc.)
    media/         # Media manager tools (CoverArtTool, BeetsTerminal)
    travel/        # Travel feature components (TravelMap, TravelRecommendationList, etc.)
    ...            # Feature components (MessageBoard, StickerGrid, BoardsRail, etc.)
  utils/           # Sanitisation, rate limiting, caching, geocoding
  types/           # TypeScript type definitions
  assets/fonts/    # Custom fonts
  App.tsx          # Routing and layout
  App.css          # Global styles and colour/font variables
  firebaseConfig.ts
public/
  Stickers/        # Avatar images (webp), including avatar_filmbot.webp and avatar_eventbot.webp
  icons/           # PWA icons
```

## Styling

Global colours and fonts are CSS variables in `App.css`:

```css
--colour1: #4CAF50;   /* green  */
--colour2: #1a2ecc;   /* blue   */
--colour3: #e87a3a;   /* orange */
--colour4: #FFFFFF;   /* white  */
--colour5: #2b2b2b;   /* dark   */
--font1: 'WorkSans', Arial, sans-serif;
--font2: 'CommitMono', monospace;
--font3: 'AvaraItalic';
```

Components have their own CSS files alongside their `.tsx` files. Some pages (such as MediaManager) also have co-located CSS files.

## Wiki

Detailed documentation for each page and component is in the [wiki/](wiki/) folder. See [wiki/Home.md](wiki/Home.md) for the index.

## Tech Stack

- **React 19** + **TypeScript** + **Vite**
- **Firebase** (Auth + Firestore)
- **Navidrome** (Subsonic API)
- **Embla Carousel** for sliders
- **DOMPurify** for HTML sanitisation
- **marked** for Markdown-to-HTML rendering (wiki content)
- **Leaflet** for the travel map
- **Web Audio API** for the player bar (library playback + live radio in one transport)
- **butterchurn** for the milkdrop visualiser, dynamically imported on first open
- **vite-plugin-pwa** for PWA support
