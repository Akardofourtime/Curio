# Curio

A personal feed of narrated documentary shorts about everything worth knowing. Swipe up for the next clip. Each clip is a short story told aloud with subtitles, over real photographs and footage of what's being described.

## Where the pictures come from
- **Wikipedia and Wikimedia Commons:** real photos of the actual artwork, object, person or place (free licences, credited on screen; tap the credit for the source).
- **NASA Image Library:** space and spaceflight.
- **Pexels:** free stock video for general scenes (needs a free key).

## Keys (entered in Settings, saved only in your browser)
| Key | What it does | Cost |
|---|---|---|
| Anthropic API key ([platform.claude.com](https://platform.claude.com/settings/keys)) | Claude writes new clips on your topics, so the feed never ends, and powers "Go deeper" | Pay-as-you-go. With Claude Opus 5.5, roughly 1–2¢ per clip; Sonnet 5.5 about half that; Haiku 5.5 about a tenth of a cent |
| Pexels API key ([pexels.com/api](https://www.pexels.com/api/)) | Stock video clips | Free |

Without keys you get 30 starter clips with real photos.

Tip: set a monthly spending limit on your Anthropic account. The key is stored in this browser, so anyone who can use your unlocked phone and open the browser's developer tools could read it.

## Narration
Uses your device's own voices. On iPhone, download a better voice: Settings › Accessibility › Spoken Content › Voices › English, choose an "Enhanced" or "Premium" voice, then pick it in Curio's Settings.

## Hosting
It's a static site: any static host works (GitHub Pages, Netlify, Vercel, Cloudflare Pages). Serve the folder as is; no build step. Open it on your phone and use "Add to Home Screen" to install it like an app.

## Files
- `index.html`: layout and styles
- `app.js`: feed, media lookup, narration, subtitles, Claude calls
- `cards.js`: 30 hand-checked starter clips
- `topics.js`: the built-in topics
- `vendor/anthropic.mjs`: Anthropic's official JavaScript SDK (v1.20.0), bundled for the browser
- `sw.js`, `manifest.webmanifest`, icons: installable app and offline shell
