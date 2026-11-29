---
name: ui-motion-polish
description: Apply to all interactive UI design, implementation and critique in Flyd Design Mate. Audit motion, perceived latency, gestures, accessibility, and performance before approving.
---

# UI Motion & Interaction Polish

Based on Emil Kowalski's (ex-Linear) motion and polish principles, adapted as a practical design-team standard. **Goal: interfaces that feel immediate, intentional, tactile, and calm.** Motion is not a reward for clicking.

## Decision gate: should this move?
1. Is this interaction keyboard-triggered or repeated dozens/hundreds of times daily? Default to **no animation**, especially for power-user navigation, commands, selection and toggles. Immediate feedback still matters.
2. Does movement communicate feedback, spatial continuity, or a state transition? If not, remove it.
3. Would animation delay the next action or make the interface feel slower? Remove it.
4. Does reduced-motion mode preserve meaning and clear state? If not, redesign.

## Timing defaults (guidelines, not unconditional laws)
| Interaction | Target |
| --- | --- |
| Button press feedback | 100–160ms or immediate |
| Tooltip | 125–200ms |
| Dropdown / popover | 150–250ms |
| Standard UI transition | Under 300ms |
| Keyboard actions / high-frequency commands | Instant; no entrance/exit animation |

Scale duration to distance, size and context; never add delay solely to show polish. For tooltips, delay the initial hover to avoid accidental triggers; allow immediate movement between related tooltip targets.

## Easing
- Avoid ease-in for responsive UI starts: it appears to hesitate.
- Use strong ease-out for entering and leaving surfaces; a starting reference is `cubic-bezier(0.23, 1, 0.32, 1)`, but verify perceptually.
- Use ease-in-out for movement or morphing of elements already on screen.
- Test reversals and rapid repeated input; choose interruptible transitions or velocity-preserving springs where appropriate, not uninterruptible keyframe choreography.

## Spatial and tactile details
- Do not reveal popovers from `scale(0)`. If scaling is warranted, begin near `scale(0.95)`; opacity-only may be better.
- Buttons may use `:active { transform: scale(0.97) }` for tactile feedback, provided layout, touch targets and accessibility remain sound.
- Anchor popover `transform-origin` to its trigger; keep modal scaling centered.
- A subtle ~2px blur can conceal difficult crossfades, but only when it improves clarity and remains performant. Never blur essential text during interaction.

## Gesture contract
- Gestures must reverse smoothly when the user changes direction or presses Escape.
- Dismiss drawers using velocity and/or distance thresholds; `0.11` is a reference from the source, **not a portable unitless threshold**. Define velocity units, sampling and device scaling before implementation.
- Use pointer capture during drag, track the active pointer ID, ignore unrelated touches, and apply resistance beyond bounds.
- Test canceled pointers, lost capture, second fingers, fast flicks, interrupted transitions and focus restoration.

## Performance and accessibility
- Prefer animating `transform` and `opacity`; avoid layout-affecting properties on hot paths. These properties are *often* compositor-friendly, not guaranteed GPU/off-main-thread.
- Never mutate a broadly inherited CSS variable every drag frame if it forces subtree style recalculation; use isolated transforms or narrowly scoped state.
- Test under CPU throttling and real device load. Watch frame drops, layout shifts, long tasks and paint costs.
- Gate hover-only behavior with `@media (hover: hover) and (pointer: fine)`.
- Honor `prefers-reduced-motion`: remove large movement and parallax; preserve clear, restrained fades or instant state changes.
- Loading indicators must not imply fake progress. Faster spinner rotation may change perceived wait, but prioritize actual latency and honest feedback.
- Pause toast expiry while the document is hidden where appropriate; keep stacked toast spacing visually continuous and announcements accessible.

## Implementation example
```css
:root {
  --motion-out: cubic-bezier(0.23, 1, 0.32, 1);
  --motion-move: ease-in-out;
  --motion-fast: 140ms;
  --motion-popover: 180ms;
}
.button { transition: transform var(--motion-fast) var(--motion-out); }
.button:active { transform: scale(.97); }
.popover {
  transform-origin: var(--trigger-origin, center top);
  transition: opacity var(--motion-popover) var(--motion-out),
              transform var(--motion-popover) var(--motion-out);
}
.popover[data-closed] { opacity: 0; transform: scale(.95); pointer-events: none; }
@media (prefers-reduced-motion: reduce) {
  .popover, .button { transition-duration: 0ms; }
  .popover[data-closed] { transform: none; }
}
```

## Design Mate review protocol (mandatory for interactive work)
1. Inventory all transitions and classify **keep / shorten / remove** with a reason.
2. Audit keyboard and frequent actions for immediate response.
3. Measure representative durations and inspect easing; note justified exceptions.
4. Stress-test interruption: rapid repeat, Escape, reverse gesture, second touch and slow device.
5. Check reduced motion, keyboard focus, touch and hover behavior.
6. Review at 2–5× slow motion, then at real speed; revisit with fresh eyes.
7. Deliver a short motion audit with evidence (screen recording, trace, screenshots where appropriate), issues fixed and remaining exceptions. **Do not claim tests were run without evidence.**

## Critic rejection criteria
Reject motion that is decorative without purpose, slows frequent actions, restarts jarringly when interrupted, breaks reduced-motion expectations, or visibly drops frames. Prefer excellent defaults over exposing dozens of configuration knobs.

## Source and scope
Principles transcribed by the user from Emil Kowalski's UI motion/polish guidance. Numeric timings and easing are starting defaults, not empirical guarantees. This skill complements, rather than replaces, UX Psychology and Flyd's learned taste rules.
