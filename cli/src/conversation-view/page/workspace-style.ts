/** The Workspace beside the chat: a two-way switch with Team, the board's frame, and the editor a card opens into. */
export const WORKSPACE_STYLE = `
.side-switch { display: flex; gap: 4px; padding: 12px 0 0; }
.side-switch button { min-height: 32px; padding: 0 12px; border: 1px solid var(--faint); border-radius: 8px; background: none; color: var(--muted); font: 500 13px/1 var(--sans); cursor: pointer; }
.side-switch button[aria-pressed="true"] { color: var(--strong); background: var(--tint); border-color: var(--tint); }
.workspace { display: none; }
.org.side-work { display: flex; flex-direction: column; overflow: hidden; padding-bottom: 0; }
.org.side-work .org-tree { display: none; }
.org.side-work .workspace { display: flex; flex-direction: column; flex: 1; min-height: 0; position: relative; margin: 0 calc(-1 * var(--pad)); }
.ws-bar { display: flex; align-items: center; gap: 8px; min-height: 40px; padding: 4px var(--pad); border-bottom: 1px solid var(--faint); font-size: 13px; color: var(--muted); }
.ws-bar #ws-state { flex: 1; min-width: 0; overflow: hidden; text-overflow: ellipsis; white-space: nowrap; }
.ws-bar #ws-state[data-state="problem"] { color: var(--strong); }
.ws-bar button, .ws-focus button { min-height: 28px; padding: 0 10px; border: 1px solid var(--faint); border-radius: 7px; background: var(--bg); color: var(--fg); font: 500 12px/1 var(--sans); cursor: pointer; }
.ws-bar button:hover, .ws-focus button:hover { background: var(--tint); }
.ws-stage { flex: 1; min-height: 0; background: #fff; }
.ws-stage iframe { display: block; width: 100%; height: 100%; border: 0; }
.ws-focus { position: absolute; inset: 0; z-index: 8; display: flex; flex-direction: column; background: var(--bg); color: var(--fg); }
.ws-focus[hidden] { display: none; }
.ws-focus-head { display: flex; align-items: center; gap: 8px; padding: 10px var(--pad); border-bottom: 1px solid var(--faint); }
.ws-focus-head h2 { flex: 1; margin: 0; font: 600 15px/1.3 var(--sans); color: var(--strong); }
.ws-focus-head .ws-saved { font-size: 12px; color: var(--muted); }
.ws-focus-body { flex: 1; min-height: 0; overflow: auto; padding: 16px var(--pad) 28px; }
.ws-doc { display: block; width: 100%; height: 100%; min-height: 320px; box-sizing: border-box; padding: 0; border: 0; outline: 0; resize: none; background: none; color: var(--fg); font: 16px/1.65 var(--sans); }
.ws-preview { max-width: 68ch; font: 16px/1.65 var(--sans); overflow-wrap: anywhere; }
.ws-field { display: block; width: 100%; box-sizing: border-box; min-height: 34px; padding: 6px 8px; border: 1px solid var(--faint); border-radius: 6px; background: var(--bg); color: var(--fg); font: 14px/1.4 var(--sans); }
.ws-title { margin-bottom: 14px; font-weight: 600; }
.ws-table { border-collapse: collapse; }
.ws-table th, .ws-table td { padding: 2px; }
.ws-table input { width: 140px; }
.ws-table th input { font-weight: 600; }
.ws-row-tools { display: flex; flex-wrap: wrap; gap: 8px; margin: 14px 0 0; }
.ws-vars { display: grid; grid-template-columns: minmax(90px, 1fr) minmax(120px, 2fr) minmax(90px, 1fr) auto; gap: 6px; align-items: center; margin-bottom: 12px; }
.ws-vars span { font-size: 12px; color: var(--muted); }
.ws-result { margin: 16px 0 0; font: 600 28px/1.2 var(--sans); color: var(--strong); }
.ws-result[data-error="true"] { font: 14px/1.4 var(--sans); color: var(--muted); }
@media (max-width: 760px) { .side-switch { display: none; } }
`;
