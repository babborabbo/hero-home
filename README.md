# Hero Home

A Decky plugin that gives Steam's Home screen a console-style layout: a compact
carousel, and under it the focused game's logo, a Play button, achievement
progress and the three most recently unlocked achievements.

It pairs with the Clearwater CSS Loader theme and picks up its glass colors, but
works without it.

## Install

1. Decky → Settings → General → turn on **Developer mode**.
2. Decky → Settings → Developer → **Install plugin from ZIP** → choose `HeroHome.zip`.
3. Go to Home. Options are in the Quick Access menu under Decky → Hero Home.

Manual alternative: unzip so the files sit in `~/homebrew/plugins/HeroHome/`
(that folder is owned by root, so use `sudo`), then restart Steam.

## Options

- Use console-style Home (master switch)
- Carousel size
- Show game logo
- Show recent achievements
- Press X to play
- Log to console

## Known limits

- Not yet tested on a real device.
- The Play button is clickable by touch or mouse. With a controller, use X
  (or A to open the game's page as usual); the button itself cannot take
  controller focus.
- Non-Steam shortcuts show their name and Play, with no achievements.
- Steam's own blurred background stays; the plugin does not replace it.

## If nothing changes on Home

Turn on **Log to console**, open the CEF debugger
(`http://<machine-ip>:8081`, after enabling remote debugging in Decky's
developer settings), pick the SharedJSContext tab and look for `[HeroHome]`
lines. "carousel found" and "panel inserted" should each appear once.
