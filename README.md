# Cadenza browser player

Serve the static `dist` directory over HTTP(S). The player, sample instrumental and cover, React, local decoders, pinyin and WebGL code are inlined into `dist/index.html`. The Japanese tokenizer, IPADIC data and third-party notices are adjacent static assets. No Node process or backend is used for playback. Only rebuilding from source requires npm (`npm ci`, `npm run build`). Keep the origin stable: storage belongs to that browser and origin.

## Using the player

- Import or drop local media. File extensions are not a guarantee of codec support. If playback fails, the browser tries Web Audio and then `@audio/decode` locally, producing a temporary WAV. Delete unsupported entries manually if desired.
- The bundled example is an original instrumental with a timed companion verse, not a vocal recording. It opens partway through for demonstration and can be removed from Track options.
- Use the pencil beside Lyrics to search, review and save, paste or import text, or export saved lines. Use the sliders for display options, romanization and sync offset. Positive offset advances lyrics. Manual scroll exposes Resume follow.
- Track options contains artwork, metadata, tempo and playlist actions. The speed button opens Playback, including A–B and EQ. Settings also exposes Playback and music-only mode. Space toggles playback, arrows seek five seconds and Escape closes an overlay or exits music-only mode.
- Settings → Storage & privacy exports a ZIP of originals and metadata. Restore merges track IDs, replaces matching records and applies backed-up preferences. Only import trusted backups. Keep backups outside browser storage: clearing site data removes the library. Clearing Cadenza's response cache does not.

## Data and integrations

Original media and covers use separate keyed entries in IndexedDB `Cadenza/media`; normalized lyric lines, metadata and palettes live in `tracks`. Loading migrates recognized inline Blob fields (`file`, `audioBlob`, `audio`, `blob`) in this schema. Preferences, queue, playlists and position use localStorage. Cache entries are separate from saved tracks. Remote audio links are references, not offline downloads. Automatic missing-cover lookup is opt-in.

Search requests use song metadata, catalog IDs or search terms. Provider requests necessarily disclose the client's network address. No audio file is sent to a provider. GetSongBPM credentials are kept in memory and used only in its request header. No service keys are bundled other than TheAudioDB's public test key. See Settings for source controls. Browser restrictions, rate limits, provider keys, catalog coverage and expiring clips can affect results. Some exact lookup endpoints omit recording identifiers, so independent identity verification is not always possible. Review results before saving. Artist, title and duration checks apply where returned; title-only rescue requires close duration. Experimental providers and the backup mirror are opt-in.

## Background implementation

The upstream [Better Lyrics Kawarp](https://github.com/better-lyrics/kawarp) project and the published MIT-licensed `@kawarp/core` 1.4.0 browser source and declarations were inspected. The renderer uses WebGL, `loadGradient`, `setOptions`, `renderFrame` and `dispose`. The application schedules its own reduced-resolution animation, caches sampled palettes, and keeps a CSS gradient underneath. Titanium is a custom liquid-metal WebGL shader, not a recovered historical implementation. See `public/NOTICES.txt` for third-party notices.

## Verification boundary

No original `lrc_player_v53.html` or `lrc_player_current.html` was included. The original database name/schema, exact effect curves and dependency versions therefore cannot be guaranteed. The three lyric modes are independent implementations of the described behavior. Browser checks in Chromium covered AIFF-to-WAV playback, inline Blob migration, duplicate handling, ZIP export and fresh restore, timing and agent fixtures, Japanese and Chinese romanization, rapid seeks, queue and playlist state, A–B playback, changing and caching cover colors, both engines and WebGL loss/restoration. Not all remote providers returned successful matches. Physical iPad performance and exact legacy compatibility have not been verified.
