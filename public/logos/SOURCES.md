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

No logo of their own was found (checked 2026-12-02), so these show their
initial instead:

- **Solana** (slot 8): github.com/octobocto/sol-drivechain has no images.
- **Elements+** (slot 24): github.com/freewillydev/Elements-plus-node has only
  the stock Bitcoin/Elements pixmaps.
- **Shuttle** (slot 47): no repository or website found.
- **Sidepot** (slot 88): https://szats.world/sidepot is a spec page with no
  logo (the site's favicon belongs to szats.world, not Sidepot).
- **Tally** (slot 131): github.com/mbdrivechains/tally is spec only.

To add one: put a square PNG (96×96 is plenty) here, add it to
`CHAIN_LOGOS` in components/ChainNav.tsx, and list its source above.
