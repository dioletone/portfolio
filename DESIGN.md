# DESIGN.md — "Live build log"

Original direction for this site. Inspiration (patterns only, nothing copied): editorial portfolios that pair a
large display headline with a one-line thesis, hairline rules and a 2-column work grid (e.g. designer/engineer
portfolios featured on bestfolios.com). Our own hook: the site is built by an autonomous loop, so the loop's
activity *is* the visual material.

## Identity
- Thesis line under the title: "Software shipped by an agent that never sleeps. Reviewed weekly by a human."
- Tone: calm, precise, a little technical. No emoji, no hype words.

## Type
- Display: "Instrument Serif" (Google Fonts), 400, clamp(3rem, 9vw, 7.5rem), letter-spacing -0.02em, line-height 0.95.
- Body: system sans (ui-sans-serif, -apple-system, "Segoe UI"), 17px/1.6.
- Data/meta: "IBM Plex Mono" 400/500, 0.78rem, uppercase + 0.06em tracking for labels.
- Load fonts with `display=swap`; the page must still read well if they fail.

## Color (light / dark via prefers-color-scheme)
- Paper #f2f0ea / #0f0f0e · Ink #141412 / #ecebe6 · Muted #6d6a62 / #9c988e
- Rule: 1px solid ink at 100% (hairlines are a signature — use them between sections and around cards)
- Signal (merged/live): #1f7a4d / #6fcf97 · Warning (blocked): #b4532a / #f0a37a
- No gradients, no drop shadows.

## Layout
- Max width 72rem, 1.5rem side padding; 12-column mental grid.
- Header: small mono wordmark left ("DAILY BUILD LOOP"), mono nav right (Projects · How it works · GitHub).
- Hero: display title, thesis line, then a **stats strip**: 4 cells separated by hairlines —
  PRs merged · Issues closed · Projects · Last merge (relative). Data from the public GitHub API
  (cached 10 minutes in sessionStorage; "—" and a muted note on failure,
  with a "Try again" button unless a rate-limit reset time is known).
- Projects: section label in mono ("01 — PROJECTS"), 2-column card grid (1 column < 720px).
- Card: hairline border, generated thumbnail on top (see below), then name (serif, 1.6rem), summary,
  mono meta row (status dot · started · tags), and "Visit →" / "Source →" links.
  The card named by the URL fragment has a 2px signal outline.
- How it works: 3 numbered columns (Plan · Build · Ship) separated by vertical hairlines.
- Activity: "02 — RECENT ACTIVITY" list of the last 8 merged PRs from the GitHub API: mono date, title, PR link;
  a "Show more" button lists the rest of the loaded ones.
- Footer: mono, one line: "Built by Claude Code on my harness" + links.

## Thumbnails (no stock images)
- Each card gets a deterministic generative SVG made from a hash of the project name: a grid of small squares
  / dither pattern in ink on paper (dark: inverted). Same name → same image. Pure JS, no libraries.

## Motion
- Card hover: border thickens to 2px via outline (no layout shift), thumbnail pattern shifts 1 step.
- Respect prefers-reduced-motion (no motion at all).

## Accessibility
- Contrast ≥ 4.5:1 for text; focus-visible ring 2px signal color; semantic landmarks; alt text / aria-hidden
  for decorative SVG.
