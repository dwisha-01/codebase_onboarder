# UI/UX polish pass

A design pass over every tab. Behavior and APIs are unchanged, except that the overview response
gained a `startHere` block (most-connected files and top endpoints) for the new dashboard panel.

## Design system

**Look.** The palette is "clean warm":

- a white page with sand surfaces `#FAF7F4` and warm ink `#1F1A17`;
- one orange accent, `#C2410C` (`#FB923C` in dark mode, on warm dark `#1C1714`), with blue focus rings;
- highlighter yellow `#F2C94C`, kept for marks such as "Start here" and highlighted lines.

Type is IBM Plex Sans for the interface and Plex Mono for code paths. Both are self-hosted
through `@fontsource`, so no font CDN is needed. Labels use sentence case, never all caps. The
home page explains the three steps and shows a small sketch of a repository map. The Status page
says in plain words what works and how to turn on the rest, with the server internals folded
under "Technical details".

- **One source of tokens:** `apps/web/src/design/tokens.ts` holds colors (light and dark values),
  the type scale, spacing, radius, shadows and motion. `injectTokens()` writes them as CSS
  variables at startup; `index.css` only maps them to Tailwind utilities, and the diagram SVG/PNG
  export reads the same palette, so the screen and exported files match.
- **Contrast is tested:** `tokens.test.ts` checks every text pair at 4.5:1 and every border,
  outline and diagram stroke at 3:1, in both themes. That includes text on each diagram node fill,
  which axe can't measure through React Flow's layering.
- **Shared components:** buttons, badges (success/warning/danger/info), cards, tables, tabs and
  empty states use the tokens. One-off colors (`sky-600`, `amber-50`, ...) are gone. Icons come
  from lucide only.

## What changed per screen

- **Home:** larger headline, the URL box as the single primary action (it has focus on load),
  example repositories as chips, the demo as its own card, recent analyses as cards. System status
  stays as a small dot in the header.
- **Analysis layout:** a sticky header with repo name, status and report button (ref and GitHub
  link from tablet width up). Tabs are grouped into Explore / Understand / Learn and scroll
  horizontally on phones, keeping the current tab in view.
- **Overview:** stat cards with icons, a single language bar with a labelled legend, technology
  chips that open to show their evidence, and a **Start here** panel: entry points, the
  most-imported files, and the top HTTP endpoints, with links on to Graph, Setup and Ask.
- **Graph and diagrams:**
  - Node colors come from the tokens. A colored left edge shows the language, and the language
    name is also written on the node.
  - Role markers (`entry`, `cycle n`) come first, so truncation never hides them.
  - Zoomed out, labels are counter-scaled and keep a readable size instead of disappearing. Very
    far out, only key nodes (entry, focus, cycle, selected) stay labelled.
  - The legend is drawn with the same tokens.
  - Filters fold behind a **Filters** button (with an active count) below 1024px, so the graph is
    visible on phones.
  - Details panels share one component (title, Esc or button to close, scrolling body).
- **Ask:**
  - Chat bubbles, with an avatar on the answer side.
  - Validation badges explain themselves in one line, on hover (tooltip) or on tap (the text opens
    under the badge).
  - Sources are compact numbered chips, and example questions are clickable cards.
  - **Stop generating** shows inside the streaming answer, and **Stop** replaces **Ask** in the
    composer.
- **Micro-details:**
  - Skeletons match each layout (dashboard, diagram, chat, document, cards).
  - Toasts confirm copy and download/export actions.
  - Each tab sets the page title (`Graph · owner/name · Codebase Onboarder`).
  - Focus rings are global, and reduced motion is respected.
- **Keyboard shortcuts:**
  - `/` focuses the page's search, filter, URL or question box (or opens Search).
  - `g` then a letter switches tabs: o Overview, f Files, s Search, d Dependencies, r Graph,
    a Ask, u Setup, i Interview.
  - `?` opens the list. The keyboard icon in the header opens it too.

## Accessibility checks

- `e2e/a11y.spec.ts` runs axe (WCAG 2.1 A/AA) on Home and all 12 tabs, in light and dark, on the
  desktop and phone (Pixel 7) projects. All pass with no violations.
- The same spec checks that at 375px the page has no horizontal scroll, the shortcuts dialog
  opens and closes by keyboard, `g f` switches tabs, and the page title updates.
- Fixes this found:
  - Code blocks, tables and excerpts that scroll sideways on phones are now keyboard-focusable.
  - The diagram zoom controls are a labelled group.
  - Dimmed diagram nodes use a tested muted color instead of opacity.
- Information isn't carried by color alone: stages, validation, roles, languages and legend
  entries all have text.

## Screenshots

Taken with `node apps/web/scripts/screenshots.mjs <dir>` against the demo (DEMO_MODE, fake
providers). The script needs the API on port 3199 and `vite preview` on port 4199.

### Home

|                     | Before                                                                         | After                                                                        |
| ------------------- | ------------------------------------------------------------------------------ | ---------------------------------------------------------------------------- |
| Desktop 1440, light | ![Home before, Desktop 1440, light](screenshots/before/home-desktop-light.jpg) | ![Home after, Desktop 1440, light](screenshots/after/home-desktop-light.jpg) |
| Desktop 1440, dark  | ![Home before, Desktop 1440, dark](screenshots/before/home-desktop-dark.jpg)   | ![Home after, Desktop 1440, dark](screenshots/after/home-desktop-dark.jpg)   |
| Tablet 820, light   | ![Home before, Tablet 820, light](screenshots/before/home-tablet-light.jpg)    | ![Home after, Tablet 820, light](screenshots/after/home-tablet-light.jpg)    |
| Phone 375, dark     | ![Home before, Phone 375, dark](screenshots/before/home-phone-dark.jpg)        | ![Home after, Phone 375, dark](screenshots/after/home-phone-dark.jpg)        |

### Overview

|                     | Before                                                                                 | After                                                                                |
| ------------------- | -------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------ |
| Desktop 1440, light | ![Overview before, Desktop 1440, light](screenshots/before/overview-desktop-light.jpg) | ![Overview after, Desktop 1440, light](screenshots/after/overview-desktop-light.jpg) |
| Desktop 1440, dark  | ![Overview before, Desktop 1440, dark](screenshots/before/overview-desktop-dark.jpg)   | ![Overview after, Desktop 1440, dark](screenshots/after/overview-desktop-dark.jpg)   |
| Tablet 820, light   | ![Overview before, Tablet 820, light](screenshots/before/overview-tablet-light.jpg)    | ![Overview after, Tablet 820, light](screenshots/after/overview-tablet-light.jpg)    |
| Phone 375, dark     | ![Overview before, Phone 375, dark](screenshots/before/overview-phone-dark.jpg)        | ![Overview after, Phone 375, dark](screenshots/after/overview-phone-dark.jpg)        |

### Graph

|                     | Before                                                                           | After                                                                          |
| ------------------- | -------------------------------------------------------------------------------- | ------------------------------------------------------------------------------ |
| Desktop 1440, light | ![Graph before, Desktop 1440, light](screenshots/before/graph-desktop-light.jpg) | ![Graph after, Desktop 1440, light](screenshots/after/graph-desktop-light.jpg) |
| Desktop 1440, dark  | ![Graph before, Desktop 1440, dark](screenshots/before/graph-desktop-dark.jpg)   | ![Graph after, Desktop 1440, dark](screenshots/after/graph-desktop-dark.jpg)   |
| Tablet 820, light   | ![Graph before, Tablet 820, light](screenshots/before/graph-tablet-light.jpg)    | ![Graph after, Tablet 820, light](screenshots/after/graph-tablet-light.jpg)    |
| Phone 375, dark     | ![Graph before, Phone 375, dark](screenshots/before/graph-phone-dark.jpg)        | ![Graph after, Phone 375, dark](screenshots/after/graph-phone-dark.jpg)        |

### Ask

|                     | Before                                                                       | After                                                                      |
| ------------------- | ---------------------------------------------------------------------------- | -------------------------------------------------------------------------- |
| Desktop 1440, light | ![Ask before, Desktop 1440, light](screenshots/before/ask-desktop-light.jpg) | ![Ask after, Desktop 1440, light](screenshots/after/ask-desktop-light.jpg) |
| Desktop 1440, dark  | ![Ask before, Desktop 1440, dark](screenshots/before/ask-desktop-dark.jpg)   | ![Ask after, Desktop 1440, dark](screenshots/after/ask-desktop-dark.jpg)   |
| Tablet 820, light   | ![Ask before, Tablet 820, light](screenshots/before/ask-tablet-light.jpg)    | ![Ask after, Tablet 820, light](screenshots/after/ask-tablet-light.jpg)    |
| Phone 375, dark     | ![Ask before, Phone 375, dark](screenshots/before/ask-phone-dark.jpg)        | ![Ask after, Phone 375, dark](screenshots/after/ask-phone-dark.jpg)        |

### Interview

|                     | Before                                                                                   | After                                                                                  |
| ------------------- | ---------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------- |
| Desktop 1440, light | ![Interview before, Desktop 1440, light](screenshots/before/interview-desktop-light.jpg) | ![Interview after, Desktop 1440, light](screenshots/after/interview-desktop-light.jpg) |
| Desktop 1440, dark  | ![Interview before, Desktop 1440, dark](screenshots/before/interview-desktop-dark.jpg)   | ![Interview after, Desktop 1440, dark](screenshots/after/interview-desktop-dark.jpg)   |
| Tablet 820, light   | ![Interview before, Tablet 820, light](screenshots/before/interview-tablet-light.jpg)    | ![Interview after, Tablet 820, light](screenshots/after/interview-tablet-light.jpg)    |
| Phone 375, dark     | ![Interview before, Phone 375, dark](screenshots/before/interview-phone-dark.jpg)        | ![Interview after, Phone 375, dark](screenshots/after/interview-phone-dark.jpg)        |
