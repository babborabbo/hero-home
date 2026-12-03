# Hero Home

A Decky plugin that gives Steam's Home screen a console-style layout: a compact
carousel over full-screen banner art, with the focused game's logo, X for Quick
Play, achievement progress and your most recent unlocks.

It pairs with the Clearwater CSS Loader theme and picks up its glass colors, but
works without it.

## Install

1. Decky → Settings → General → turn on **Developer mode**.
2. Decky → Settings → Developer → **Install plugin from ZIP** → choose `HeroHome.zip`.
3. Go to Home. Options are in the Quick Access menu under Decky → Hero Home.

Manual alternative: unzip so the files sit in `~/homebrew/plugins/HeroHome/`
(that folder is owned by root, so use `sudo`), then restart Steam.

## Updating

Open Decky → Hero Home in the Quick Access menu and scroll to **Updates**.
The plugin checks this repository for a newer version; press **Update** and
confirm Decky's install prompt. No URL needed after the first install.

## Options

**Home layout**: master switch, carousel size, logo and info size,
quick launch button (X launches / A launches with X for details / off), stay
on Home when launching, button hint in Steam's footer.

**Logo**: on/off, position preset, horizontal and vertical offset, size.

**Achievements**: on/off, position (under the logo, bottom right, right side,
bottom center), layout (row of cards, stacked list, icons only), how many
recent unlocks to show, progress card, size.

**Banner art**: on/off, transition style, transition length, delay before
switching, logo fade, size, horizontal and vertical position, opacity, blend
mode, blur, darken, left shade, top fade, bottom fade, side fade, rounded vignette, vignette
softness, reset. Size 100% shows
the banner's full width; from there the vertical position slides it up or down.

The panel always fills the rest of the first screen, so the What's New /
Friends / Recommended tabs stay below the fold at any carousel size.

## Known limits

- Non-Steam shortcuts show their name only: no logo art, banner or
  achievements unless Steam has artwork for them.
- Banner art and logos come from Steam's own artwork, including custom images
  set through Steam or SteamGridDB. Changed artwork is picked up when you
  return to Home, or straight away with **Reload artwork** in the Logo settings. Games with no hero image show the theme backdrop.

## If nothing changes on Home

Turn on **Log to console**, open the CEF debugger
(`http://<machine-ip>:8081`, after enabling remote debugging in Decky's
developer settings), pick the SharedJSContext tab and look for `[HeroHome]`
lines. "carousel found" and "panel inserted" should each appear once.
