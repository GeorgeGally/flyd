export const DESIGN_STUDIO_STYLE = `

/* Flyd-native visual decisions; only authenticated screenshots, never untrusted HTML. */
.flyd-design-inline { margin: 12px 0; padding: 14px; border: 1px solid var(--faint); border-radius: 14px; background: var(--bg); }
.flyd-design-inline-status { margin: 0 0 10px; font: 500 12px/1.45 var(--sans); color: var(--muted); }
.flyd-design-inline-grid { display: grid; grid-template-columns: repeat(3,minmax(0,1fr)); gap: 9px; margin: 0 0 12px; }
.flyd-design-inline-item { min-width: 0; display: flex; flex-direction: column; gap: 5px; font: 500 11px/1.35 var(--sans); color: var(--muted); }
.flyd-design-inline-item img { display: block; width: 100%; aspect-ratio: 4/3; object-fit: cover; object-position: top; border: 1px solid var(--faint); border-radius: 7px; background: var(--tint); }
.flyd-design-open { padding: 9px 12px; border-radius: 8px; background: var(--strong); border: 1px solid var(--strong); color: var(--bg); cursor: pointer; font: 500 13px/1.3 var(--sans); }
.flyd-design-open:disabled { opacity: .45; cursor: default; }
.flyd-design-shade { position: fixed; inset: 0; z-index: 100; display: flex; align-items: stretch; justify-content: center; padding: clamp(10px,2.5vw,30px); background: rgba(12,12,12,.68); }
.flyd-design-dialog { width: min(1400px,100%); min-width: 0; display: flex; flex-direction: column; border-radius: 15px; background: var(--bg); color: var(--fg); border: 1px solid var(--faint); overflow: hidden; box-shadow: 0 22px 110px rgba(0,0,0,.25); }
.flyd-design-head { display: flex; align-items: flex-start; justify-content: space-between; gap: 12px; padding: 20px 26px 12px; }
.flyd-design-head h2 { margin: 3px 0 0; font: 500 clamp(20px,2.1vw,27px)/1.18 var(--sans); color: var(--strong); }
.flyd-design-eyebrow { font: 600 10px/1.4 var(--mono); letter-spacing: .07em; color: var(--muted); }
.flyd-design-close { flex: none; cursor: pointer; border: 1px solid var(--faint); border-radius: 8px; padding: 8px 12px; background: transparent; font: 500 13px var(--sans); }
.flyd-design-toolbar { display: flex; justify-content: space-between; align-items: center; flex-wrap: wrap; gap: 12px; padding: 9px 26px 13px; border-bottom: 1px solid var(--faint); }
.flyd-design-tabs { display: flex; flex-wrap: wrap; gap: 5px; }
.flyd-design-tab { cursor: pointer; border: 1px solid transparent; border-radius: 7px; padding: 7px 10px; background: transparent; color: var(--muted); font: 500 13px/1.25 var(--sans); }
.flyd-design-tab[aria-pressed="true"] { background: var(--tint); color: var(--strong); border-color: var(--faint); }
.flyd-design-stage { flex: 1; min-height: 0; overflow: auto; display: block; padding: 18px 26px; text-align: center; background: color-mix(in srgb, var(--bg) 93%, var(--strong) 7%); }
.flyd-design-stage.flyd-design-comparison { display: grid; grid-template-columns: repeat(auto-fit,minmax(min(260px,100%),1fr)); gap: 16px; align-items: start; text-align: left; }
.flyd-design-viewport { min-width: 0; margin: 0 auto; max-width: 100%; }
.flyd-design-comparison .flyd-design-viewport { cursor: pointer; }
.flyd-design-viewport-label { display: flex; justify-content: space-between; gap: 8px; padding: 0 0 10px; font: 400 12px/1.4 var(--sans); color: var(--muted); }
.flyd-design-viewport-label strong { font-weight: 600; color: var(--strong); }
.flyd-design-photo { position: relative; display: inline-block; max-width: 100%; text-align: left; vertical-align: top; line-height: 0; }
.flyd-design-photo img { display: block; max-width: 100%; height: auto; width: auto; max-height: none; border-radius: 3px; border: 1px solid var(--faint); }
.flyd-design-photo .flyd-design-pin-source { cursor: crosshair; }
.flyd-design-pin { position: absolute; display: grid; place-items: center; width: 24px; height: 24px; transform: translate(-50%,-50%); border-radius: 50%; background: var(--strong); color: var(--bg); font: 600 11px/1 var(--sans); pointer-events: none; box-shadow: 0 0 0 2px var(--bg); }
.flyd-design-loading, .flyd-design-empty { padding: 30px; font: 400 13px var(--sans); color: var(--muted); }
.flyd-design-hint { margin: 9px 0 0; font: 400 12px/1.5 var(--sans); color: var(--muted); }
.flyd-design-footer { display: grid; grid-template-columns: minmax(0,1fr) auto; gap: 20px; padding: 15px 26px 20px; border-top: 1px solid var(--faint); max-height: 38%; overflow: auto; }
.flyd-design-feedback { min-width: 0; }
.flyd-design-pin-entry { display: flex; align-items: center; flex-wrap: wrap; gap: 8px; margin-bottom: 6px; font: 500 12px var(--sans); color: var(--muted); }
.flyd-design-pin-entry:empty { display: none; }
.flyd-design-pin-entry textarea { flex: 1; min-width: 160px; }
.flyd-design-feedback textarea { display: block; width: 100%; box-sizing: border-box; border: 1px solid var(--faint); border-radius: 8px; padding: 10px; min-height: 54px; max-height: 130px; background: var(--bg); color: var(--strong); font: 400 13px/1.5 var(--sans); resize: vertical; }
.flyd-design-notes { margin: 0 0 7px; padding: 0 0 0 19px; font: 400 12px/1.4 var(--sans); color: var(--fg); }
.flyd-design-notes li { margin-bottom: 3px; }
.flyd-design-notes button, .flyd-design-pin-add, .flyd-design-pin-cancel { margin-left: 6px; padding: 4px 6px; border: 0; background: none; color: var(--muted); text-decoration: underline; cursor: pointer; font: 500 12px var(--sans); }
.flyd-design-actions { display: flex; flex-direction: column; align-items: stretch; gap: 8px; min-width: 185px; max-width: 280px; }
.flyd-design-choose, .flyd-design-revise { border-radius: 8px; border: 1px solid var(--strong); padding: 10px 14px; cursor: pointer; font: 550 13px/1.3 var(--sans); }
.flyd-design-choose { background: var(--strong); color: var(--bg); }
.flyd-design-revise { background: transparent; color: var(--strong); }
.flyd-design-choose:disabled, .flyd-design-revise:disabled { opacity: .42; cursor: default; }
.flyd-design-notice { min-height: 1.3em; margin: 3px 0 0; font: 400 12px/1.45 var(--sans); color: var(--muted); }
@media (max-width: 720px) {
  .flyd-design-shade { padding: 0; }
  .flyd-design-dialog { border-radius: 0; }
  .flyd-design-head, .flyd-design-toolbar { padding-inline: 14px; }
  .flyd-design-stage { padding: 12px 14px; }
  .flyd-design-footer { grid-template-columns: 1fr; max-height: 48%; padding: 12px 14px; gap: 10px; }
  .flyd-design-actions { max-width: none; }
  .flyd-design-inline-grid { gap: 5px; }
}
@media (prefers-reduced-motion: reduce) {
  .flyd-design-dialog, .flyd-design-tab, .flyd-design-open { animation: none; transition: none; }
}

`;
