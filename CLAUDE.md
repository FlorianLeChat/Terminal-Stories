# Project instructions - Terminal Stories

> **Shared conventions:** before writing, editing or reviewing code, load the `coding-conventions` skill (cross-project rules for every language). This file only adds what is specific to this project and wins on any conflict.

A terminal-style interactive fiction system, built with SvelteKit + TypeScript + Tailwind.

## Language

- Paraglide catalogue in `locales/en.json` and `locales/fr.json`. After adding a key to both, recompile:
  `npx @inlang/paraglide-js compile --project ./locales/.inlang --outdir ./src/lib/locales`.

## Content typography (stories and wikis)

- The no em dash rule applies to all narrative text and to every `summary`/`description` field in stories
  (`src/lib/data/stories/`) and knowledge bases (`src/lib/data/knowledge/`).
- **Only exception:** the ending-name markers in stories, e.g. `"— FIN : « Le prix du silence » —"`, which
  keep their em dashes.
- Whenever a story or a wiki entry (files under `src/lib/data/`) is modified, run `npm run check-spell` at the
  end of the changes and fix any reported issue.

## Checks

`npm run check` and `npm run lint` at each step, and the headless Playwright suite (`npm run test`) once, at
the end of a development.

## Audit

A major change (new view, new service or external call, new persisted data, data-loading or store refactor,
dependency upgrade) also checks:

- **Security**: user- or AI-supplied content reaching an HTML, URL or style sink; validation and size limits
  on imported or generated data; the Anthropic key and what can read it.
- **Performance**: `$derived`/`$effect` reading the whole `$terminal` store instead of the one field they
  need; repeated `localStorage` reads/writes or `JSON.stringify`/`JSON.parse` on hot paths (keystrokes,
  arrow keys, typewriter ticks); quadratic loops over scenes or entries; unbounded arrays.

## End-to-end tests (Playwright)

Specs in `tests/e2e/`:

- `menu.spec.ts`: main menu (catalog list, genre/language filters, search, keyboard navigation, direct-access shortcuts).
- `story.spec.ts`: story playback (info screen, choices, endings, sharing, save/resume, restart, leaving to the menu).
- `wiki.spec.ts`: encyclopedia (category/language/universe filters, search, entry detail, back navigation).
- `achievements.spec.ts`: achievements (view from the menu, first-ending/all-endings unlocks, unlock notification, secret achievements masked, reset, AI stories excluded).
- `ai-setup.spec.ts`: AI story generator (key validation, locked/unlocked form, generation success/error, ephemeral playback).
- `editor.spec.ts`: custom stories (create/edit/play, fork a catalog story, import/export, validation and sanitizing, delete).
- `deep-links.spec.ts`: shareable URLs (`?story=`, `?wiki=`) round-tripping through navigation and reloads.
- `navigation.spec.ts`: cross-view keyboard access, opening each view from the main menu and returning with ESC.
- `controls.spec.ts`: which footer the viewport gets (desktop keyboard legend vs mobile page navigation).
- `sound.spec.ts`: sound toggle, volume slider, persistence, [M] shortcut.
- `theme.spec.ts`: light/dark theme (browser preference by default, three-state toggle, persistence, [T] shortcut).

Project conventions:

- Reach a clean starting point with `gotoMenu`/`gotoFresh`/`skipBoot` and the `open*`/`leaveToMenu` helpers
  from `tests/e2e/utilities/fixtures.ts`. The `open*` helpers already pick the right label per viewport.
- Assert on the English strings of `locales/en.json`: the app always renders the base locale in tests.
- Never hardcode a story's scene graph as a path of choices: compute it from the shipped JSON with
  `tests/e2e/utilities/storyPath.ts`.
- Drive playback with `choiceButton`/`skipTypewriter`/`playPath` from `tests/e2e/utilities/story.ts`.
- The Anthropic stubs live in `tests/e2e/utilities/aiMocks.ts`, shared by every spec that needs them.
- When two tests need the same slow playthrough, merge them.

## Architecture diagram

The `README.md` holds a Mermaid diagram (**Architecture** section) of input flow, central store, views, data,
services and i18n. Update it whenever the behaviour or the architecture changes.

## Product and design docs

`docs/PRODUCT.md` records the product truth (users, purpose, positioning, principles, accessibility targets)
and `docs/DESIGN.md` the design system (tokens, typography, layout, components, motion, themes). Update them in
the same commit as any change to the product (views, user journeys, audience, tone) or the design.

## Legacy store

The modules of `src/lib/stores/` (`terminal.ts`, `display.ts`, `sound.ts`) are stores, against the shared Svelte
rules: they are legacy to migrate to `$state` classes. Do not add another store or copy their pattern.

## Structure

- `docs/`: product and design documentation (`PRODUCT.md`, `DESIGN.md`).
- `src/lib/components/`: Svelte components (Terminal, StoryMenu, WikiBrowser, etc.).
- `src/lib/stores/terminal.ts`: central store driving the whole UI (boot, menu, playback, wiki).
- `src/lib/data/`: stories and knowledge bases (JSON) + aggregations.
- `src/lib/utilities/`: utilities (e.g. reading-time computation).
- `src/lib/types/`: shared types.
