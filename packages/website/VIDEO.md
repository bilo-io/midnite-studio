# `public/video/` — the site's clips

This file lives beside the package rather than in `public/video/` on purpose: Vite copies
everything in `public/` into the deployed site, so a README there would be served to visitors.

Five clips, all committed, all **MP4 (H.264) only**.

## Why no WebM

Both VP9 WebMs this directory used to ship failed in Chrome on macOS with
`PIPELINE_ERROR_DECODE: video decode error!`, while `ffmpeg` decoded them cleanly.
A decode error does **not** make a `<video>` fall through to its next `<source>` —
only an unsupported type or a network error does — so a WebM listed first took the
working MP4 down with it, and neither player on the page played. H.264 plays in
every browser the site targets, so each clip ships as one MP4.

## `pilot-intro.mp4` + `pilot-intro-poster.jpg`

The hero card's video in **Studio** mode (`sections/hero/hero-reel.tsx`, chosen by the nav's
Apps / Studio pill). It carries the launch promo **with its audio**, so it needs a visitor's
click before anything downloads (`preload="none"`, no `autoplay`); that click unmutes it and
takes it fullscreen.

Source: `~/Dev/midnite/midnite-videos/projects/midnite/marketing/001-golive-promo/output/v10-you-decide.mp4`
(31 MB, 1080p, 88 s).

```sh
SRC=…/001-golive-promo/output/v10-you-decide.mp4
ffmpeg -i "$SRC" -vf "scale=1280:-2" -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart pilot-intro.mp4          # ~6.6 MB
ffmpeg -ss 3 -i "$SRC" -frames:v 1 -vf "scale=1280:-2" -q:v 4 pilot-intro-poster.jpg
```

## `midnite-apps.mp4` + `midnite-apps-poster.jpg`

The hero card's video in **Apps** mode (`sections/hero/hero-reel.tsx`): the Midnite Apps music
video, a tour of every app. It has a soundtrack, so it is click-to-play like the pilot.

Source: the latest Remotion render,
`.midnite/media/video/projects/midnite-apps/output/v5-3d-and-zen-footage-remuxed.mp4` (124 MB, 1080p, 3:02;
gitignored there). The poster is the "Midnite Apps" title card at 3.5 s.

```sh
SRC=.midnite/media/video/projects/midnite-apps/output/v5-3d-and-zen-footage-remuxed.mp4
ffmpeg -i "$SRC" -vf "scale=1280:-2" -c:v libx264 -preset slow -crf 26 -pix_fmt yuv420p \
  -c:a aac -b:a 128k -movflags +faststart midnite-apps.mp4          # ~19 MB
ffmpeg -ss 3.5 -i "$SRC" -frames:v 1 -vf "scale=1280:-2" -q:v 4 midnite-apps-poster.jpg
```

A new render replaces both files under the same names; the hero's copy names no duration, so
it stays true. Each replacement adds the clip to git history again, so re-encode only for a render
worth shipping.

## `hero.mp4` + `hero-poster.jpg`

The hero's muted, looping, blurred backdrop in **Studio** mode (`sections/hero/hero-backdrop.tsx`),
the same source with the audio dropped. A clip that fails to load is dropped and the hero's
gradient shows instead. (In Apps mode the backdrop is the launcher loop below.)

```sh
ffmpeg -i "$SRC" -vf "scale=1280:-2" -c:v libx264 -preset slow -crf 28 -pix_fmt yuv420p \
  -an -movflags +faststart hero.mp4                                  # ~3.9 MB
ffmpeg -ss 0.1 -i "$SRC" -frames:v 1 -vf "scale=1280:-2" -q:v 4 hero-poster.jpg
```

`+faststart` moves the `moov` atom to the front so playback can begin before the
whole file has downloaded.

## `launcher-dark.mp4` + `launcher-light.mp4` (stills in `public/img/launcher/`)

The silent loop in the Launcher section (`sections/launcher/launcher-clip.tsx`), one take per
theme, picked by `useResolvedTheme()`. Each still is the clip's poster and the reduced-motion and
error fallback.

Source: the launcher's renderer on its mock bridge (`moon run launcher:dev`, `?studio=bundles`),
driven by Playwright at 1280×820 @2x with Chromium's CDP screencast: grid, scroll, open GameDev's
details panel, close it, scroll back (~10 s). Two edits at capture time keep the frames clean,
neither in the launcher's source: the mock changelog's `${app} fixture` bullet is dropped, and
the footer's feed note is hidden, because the site may not name that repo.

```sh
# frames-<theme>/list.txt is an ffmpeg concat list with each frame's real duration
ffmpeg -f concat -safe 0 -i frames-$T/list.txt \
  -vf "scale=1920:-2:flags=lanczos,fps=30,format=yuv420p" \
  -c:v libx264 -preset slow -crf 22 -movflags +faststart -an launcher-$T.mp4   # ~1.5 MB
ffmpeg -i launcher-$T.png -vf scale=1920:-2:flags=lanczos -q:v 3 launcher-$T.jpg  # ~330 KB
```
