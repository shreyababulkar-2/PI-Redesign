# PI Redesign: working notes

Standing rules for all work in this project. Read before changing UI. Add new rules here as they come.

## Always

1. **Run the `make-interfaces-feel-better` skill whenever UI is touched** (hover, press, enter/exit, motion, shadows, radii, type). Not optional, not only on request.
2. **Icons come only from the Figma file.** Download the real SVG from the node (`get_design_context`), register it in `src/assets/icons/index.ts`, render with `<Icon name size />`. Never draw, redraw or substitute (no Heroicons, never Lucide). Icon sizes: 12/14/16/18/20/24/28/32.
3. **Every icon button has a tooltip.**
4. **Figma-faithful visuals.** Check the frame before building. Colours only from the design library (slate, pine, pastels). No chart colours in UI; charts use pine for the subject, pale pine for estimates, slate for peers.
5. **12px layout grid**, 8px page side margins; floating elements sit 12px in.
6. **Motion is restrained and interruptible.** CSS transitions with named properties (never `all`), press scale 0.96, `cubic-bezier(0.2, 0, 0, 1)`, `tabular-nums` on changing numbers. Skip entrance animation for read-only/duplicate views.
7. **Run `npx tsc --noEmit` and `npx expo lint` before saying done.** Known pre-existing lint error: `VdrScreen.tsx` set-state-in-effect.
8. **Look at it in the browser** (dev server `web`, port 8081) before reporting.
9. **Don't commit, push, open PRs or build `dist` unless asked.** Citation-viewer drawer variants stay local.
10. **Don't spawn Workflow/multi-agent runs unless the user asks.**

## Slide design language (IC memo)

Clean, reference-grade deck slides, not "AI looking".
- No boxed cards for stats or pillars: hairlines (`slate200`) and open columns instead.
- KPIs: a strip between two hairlines with thin vertical dividers, big number in `slate900`.
- Charts: pine/slate only, slim bars, estimates pale with a dashed edge, no grey slabs.
- Callouts: a 2px pine rule and no fill. Tables keep the existing header/row treatment.
- One accent (pine). Muted body copy (`slate600`), titles `slate900`.

## IC memo: assistant model (Figma 2195:14226)

- Only **whole slides** are assistant context ("Slide N - Title" chip). Blocks, tables, rows, columns and cells never are.
- Blocks are for basic text editing only. A table selects whole; its only actions are Delete and text edit in a cell.
- Selection clears on Escape or an outside click. Hovering a slide outlines it in blue.
- Flow: working (blurred, amber pill, ~1 min max in the real product; several slides at once, user keeps editing others; dock counts them) → review container → accept/discard → toast.
- **Review container colour = context state, not view.** Blue when the slide is the assistant context, green by default. It flips green when context is cleared, and blue again when clicked. Original/Updated does not change it.
- Original / Updated is a segmented control with one sliding pill.
- One request can produce **several slides** (for example "split into two slides" or "expand" with a table): the first keeps the id, extras are inserted below, and the toast says a slide was added.
- State: `src/state/memoAssistant.tsx`. UI: `src/components/memo/SlideReview.tsx`. Rewrites are canned: `src/data/memoRewrites.ts`.

## Research note

- Comments are removed (icons stay, inert). Old code is archived outside the repo in `../comments-archive/`.
