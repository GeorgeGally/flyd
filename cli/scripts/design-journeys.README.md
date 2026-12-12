# Design Mate browser journeys (opt-in proof, not a simulation of actual users)

This runner executes **real Chrome** against one local self-contained HTML lab from the existing Design Mate pipeline. It is not a new design agent, autonomous personal-source browser, or substitute for native Mac/iPhone acceptance. It does not add Playwright or Chromium as a production dependency.

## Run

```sh
cd cli
PLAYWRIGHT=/path/to/node_modules/playwright CHROME=/path/to/chrome \
  node scripts/design-journeys.mjs /absolute/path/to/v1.html --out /tmp/flyd-design-journey
```

Optional, explicitly supplied test journeys:

```sh
node scripts/design-journeys.mjs /absolute/path/to/v1.html \
  --journeys /absolute/path/to/journeys.json --out /tmp/flyd-design-journey
```

Example local `journeys.json`:

```json
{
  "journeys": [
    {
      "id": "primary-action",
      "persona": "small-phone",
      "steps": [
        {"action": "assert_visible", "selector": "main button.primary"},
        {"action": "click", "selector": "main button.primary"},
        {"action": "assert_text", "selector": "[role=status]", "text": "Ready"}
      ]
    },
    {
      "id": "keyboard-search",
      "persona": "keyboard-reduced-motion",
      "steps": [
        {"action": "assert_visible", "selector": "input[type=search]"},
        {"action": "type", "selector": "input[type=search]", "text": "example"}
      ]
    }
  ]
}
```

Accepted action types: `assert_visible`, `assert_text`, `click`, `type`. Maximum five journeys and twelve steps each, selector length 180 and text length 200. A failure in an actual asserted journey is `fail`; missing browser, invalid manifest, no focusable controls or unrun sections are not called passing.

The runner blocks HTTP(S), WebSocket and out-of-lab local-file access, including popup requests, and disables service workers; request-blocking is a defense-in-depth test boundary **not a general isolation sandbox** for arbitrary HTML. Do not run untrusted malicious pages or permit agents to choose paths to unrelated private files. The source must be a user-approved local lab file. Do not point it at a production site, private inbox or OAuth page.

Outputs are local `journey.json` and optional screenshot PNG files. The JSON stores a basename and SHA-256 of the source and manifest, a bounded check record, and no raw full HTML. Treat screenshots as potentially sensitive. The only accepted claims are what Chrome actually checked, never native WKWebView, app delivery, or real-person usability.

Exit codes: **0** all checks passed; **2** actual findings; **1** unavailable/partial/not-run. These are deliberately distinct, as in Impeccable Detector. The calling CoS/Design Mate should attach the result to its **existing** quality/acceptance record, never open a second quality queue or mark an Objective verified merely because this runner exits 0.

## Before turning it into an autonomous Design Mate gate

Prove actual browser isolation on the Mac, invoke with a bounded local user-selected lab, run real focus/touch/gesture cases, and attach the check receipt to the source revision. An independent reviewer must inspect unknown egress paths and ensure that an action click cannot send anything externally. This feature is **not automatically enabled** by these files.
