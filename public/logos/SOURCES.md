# Sidechain logos

Each logo is the project's own mark, taken from its own repository or website
on 2026-12-02 and resized to 96×96 PNG. They identify the sidechain in the
navigation row; each remains its project's property.

| Slot | Chain | File | Source |
|---|---|---|---|
| 9 | Thunder | thunder.png | https://raw.githubusercontent.com/LayerTwo-Labs/bitwindow/master/thunder/macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_1024.png (LayerTwo Labs, github.com/LayerTwo-Labs/bitwindow) |
| 46 | Flush | flush.png | https://raw.githubusercontent.com/block-fabric/backbone-flush/main/src/webui/app/public/icon-256.png (same mark as https://flush.markets/favicon.svg) |
| 98 | zSide | zside.png | https://raw.githubusercontent.com/LayerTwo-Labs/bitwindow/master/zside/macos/Runner/Assets.xcassets/AppIcon.appiconset/app_icon_1024.png (LayerTwo Labs, github.com/LayerTwo-Labs/bitwindow) |
| 130 | FreeBank | freebank.png | https://raw.githubusercontent.com/mbdrivechains/freebank-app/main/src-tauri/icons/src/freebank-1024.png (github.com/mbdrivechains/freebank-app) |

## Placeholders

No logo of their own was found (checked 2026-12-02) for these, so the site shows a
placeholder drawn for ECX Signer (github.com/vake21/ecx-signer-lvgl-screens,
scripts/draw_placeholder_logos.py). They are not the projects' marks; replace each
with the project's own logo once it publishes one.

| Slot | Chain | File | Drawn as |
|---|---|---|---|
| 8 | Solana | solana-placeholder.png | A sun ("sol"): the sidechain runs a Solana execution layer |
| 24 | Elements+ | elementsplus-placeholder.png | A periodic-table tile "E+", atomic number 24 (its slot): it runs Elements |
| 47 | Shuttle | shuttle-placeholder.png | A shuttle lifting off, from the name (no repository or website found) |
| 88 | Sidepot | sidepot-placeholder.png | Two poker chips, a pot and a side pot, from the name (https://szats.world/sidepot is a spec page with no logo) |

**Tally** (slot 131): github.com/mbdrivechains/tally is spec only, so it shows its
initial instead.

To add one: put a square PNG (96×96 is plenty) here, add it to
`CHAIN_LOGOS` in components/ChainNav.tsx, and list its source above.
