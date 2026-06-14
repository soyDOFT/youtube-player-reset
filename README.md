# YouTube Player Reset (Firefox)

Adds a **reload button** to the YouTube player that reloads **only the player**, not the
whole page. Useful when playback gets stuck or glitches. It can also **auto-reload** the
player when YouTube shows its "Something went wrong" error screen.

- **Watch pages** (`youtube.com/watch`): a refresh icon appears in the control bar, immediately
  to the **left of the settings gear**.
- **Shorts** (`youtube.com/shorts`): a refresh icon appears in the top control row, immediately to the **left of the CC button**.

The reload uses YouTube's own player API (`loadVideoById`), so the page never fully refreshes.
By default it resumes at your current timestamp (live streams jump to the live edge).

## How it works

A single content script:
- finds the **visible** player element (`#movie_player` on watch, `#shorts-player` on Shorts — Shorts also keeps a hidden `#movie_player` around),
- injects the button left of the gear on watch (`.ytp-right-controls`) and left of the CC button on Shorts (`ytd-shorts-player-controls #right-controls`), keeping it present across YouTube's SPA navigations and control re-renders,
- on the manual button: captures the current time + playback rate, calls `loadVideoById`, restores rate,
- for auto-reload: a `MutationObserver` watches the player for the `ytp-error` state and retries
  (with increasing backoff, up to a configurable cap) so a permanently broken video doesn't loop forever.

On Firefox, the player's page-defined methods are reached via `element.wrappedJSObject` (Xray),
so no page injection, messaging, or extra permissions are needed beyond `storage`.

## Settings

Open the add-on's **Preferences** (`about:addons` → YouTube Player Reset → Preferences):

- **Auto-reload on error** — on/off.
- **Max auto-reload attempts per video** — `0`–`10` (0 disables retries but keeps the manual button).
- **Resume mode** — resume at current time (default) or restart from the beginning.

Settings are stored with `browser.storage.local` and applied live (no reload needed).

## Notes & limitations

- Targets desktop `www.youtube.com` watch pages and Shorts only (no embeds or YouTube Music).
- Watch uses the standard player chrome (`.ytp-settings-button`, `.ytp-right-controls`, `.ytp-error`); Shorts uses its own overlay (`ytd-shorts-player-controls #right-controls`, `#closed-captioning-button-container`). All injection is guarded and degrades to a no-op if a selector ever misses.
- Manifest V3. No remote code, no host permissions beyond the content-script match, no
  `web_accessible_resources`.
