# Tablescape

<p align="center">
  Living battle maps on the TV in your gaming table.<br>
  Free and open source, for Windows.
</p>

<p align="center">
  <a href="https://github.com/glinnbo/tablescape/releases/latest"><b>Download for Windows</b></a>
  &nbsp;·&nbsp;
  <a href="https://discord.gg/T99DRNKaSM">Discord</a>
  &nbsp;·&nbsp;
  <a href="https://youtu.be/YbSXBKNqB-c">Trailer</a>
</p>

<p align="center">
  <a href="https://youtu.be/7nKd-Ipn_W0"><img src="docs/at-the-table.jpg" alt="Watch what Tablescape does, 38 seconds" width="49%"></a>
  <a href="https://youtu.be/YbSXBKNqB-c"><img src="docs/trailer.jpg" alt="Watch the trailer, three minutes" width="49%"></a>
</p>
<p align="center"><sub>Left: what it does, in 38 seconds. Right: the trailer, three minutes, with flashing lights.</sub></p>

## The short version

Tablescape's goal is to make battle maps dynamic and immersive for in-person play. It is not a full virtual tabletop. Think PowerPoint on crack, for battle maps.

<img src="docs/milk-alley.webp" alt="A rainy neon alley from above: signs flicker, steam rises, people walk by under umbrellas" width="100%">

<img src="docs/town-square.webp" alt="A town square in the rain: a fountain, cloud shadows, people with umbrellas crossing" width="100%">

![The laptop and the tablet remote at the table](docs/setup-laptop-tablet.jpg)

## What's in the box

Plays by D&amp;D 5e (2014 or 2024), Pathfinder 2e / Starfinder 2e or Cyberpunk RED.

**On the TV**

- Animated maps: water, lava, grass, trees, birds, bats. Works on drawn maps and on your own map pictures.
- Drop and Rise: pits, cliffs and plateaus seen from above, a city or the sea far below.
- Floors: maps stacked as the floors of one place, the floor below showing through.
- Travel maps: the ground slides under a still table. Boats with a wake, carts, ships flying high above the clouds, scenery that comes in ahead.
- Fog of war with line of sight. Walls and doors.
- Spell areas for D&amp;D and Pathfinder; grenades, autofire and gas for Cyberpunk RED.
- Weather, time of day, light sources, neon signs, wet streets, crowds and traffic.
- Sounds with a place on the map: a campfire or a river gets louder as the heroes come closer, and walls muffle it.
- Cyberpunk RED: netrunning on the map, security, vehicles.
- Handouts, on the table and on the players' phones.
- JRPG inspired Conversation feature: NPC portraits on the TV.
- World and regional maps (Cartographer).

**For you**

- Draw your own dungeons, on squares or on hexes. 201 floor tiles, 91 of them hexes, 28 wall types, walls for line of sight included. Or draw over a map with walls (Universal VTT): a click fills a whole room.
- Triggers: one click runs a prepared scene, a second click resets it.
- Initiative, conditions, character cards (with a token for the fight), dice, soundboard, Spotify, snapshots.

**Around the table**

- Phone or tablet as a remote.
- Players move their tokens from their phones: in a fight they plan the move with a ghost, aim, and end their own turn.
- IKEA and Govee room lights follow the map. Philips Hue (with the square Hue Bridge) is experimental: not everything may work yet.
- Grid calibrated to real inches, once.
- 29 table styles.

![A dungeon drawn on the grid: stone rooms, dirt corridors, the next room on its way](docs/draw.jpg)

<img src="docs/cartographer.gif" alt="The Cartographer: a region, a coast and a town, each with its places and routes" width="100%">

![The Handouts window with the Party bag, and the three handouts as the players see them on the TV](docs/handouts-tool.jpg)

![The GM screen with a map, a Fireball and the tool rail](docs/gm-screen-fireball.jpg)

![A Conversation on the table in the Necrotic style](docs/conversation-necrotic.jpg)

## Get started

1. Download **Tablescape-Setup-….exe** from the [latest release](https://github.com/glinnbo/tablescape/releases/latest) (under **Assets**).
2. Run it. The installer isn't signed yet, so Windows may say *"Windows protected your PC"*. Click **More info → Run anyway**.
3. Tablescape opens on its home screen with two demo campaigns. Under **Tablescape settings → TV**, pick the TV and hold a bank card against it once, so the grid fits your miniatures. Then **Prepare the maps**, pick one and press **T**. It's on the table.

![The home screen: the campaign, its players, Play, Prepare the maps, the latest maps](docs/home.jpg)

**What you need:** Windows 10 or 11 and about 700 MB of disk space (the download is about 400 MB). Try it on one screen, play on two: with a single screen the table opens as a small window. A graphics card of its own helps with the big effects; on a weaker PC pick **Light**, **Low** or **Potato PC** under **Tablescape settings → Performance**.

New versions come by themselves; Tablescape asks before it installs one. Phones and tablets join over your own Wi-Fi, no app to install.

![A game night with Tablescape: the laptop runs the map, the TV in the table shows it under the miniatures, a tablet works as the remote](docs/setup-table.jpg)

## Your files stay yours

Campaigns, maps, tokens and sounds are plain folders on your PC. A whole campaign exports as one file. No account, no cloud, no ads, no tracking.

## Help, bugs and ideas

Come to the [Tablescape Discord](https://discord.gg/T99DRNKaSM): **#help** for questions, **#bug-reports** for problems (Guide → Report a problem makes the file to attach), **#ideas** for wishes. Inside the app, **?** opens the Guide.

Something wrong or rough? Tell me where.

## Support

Tablescape is free and made by a forever GM. If it makes your table a little more magical, [toss a coin on Ko-fi](https://ko-fi.com/tablescape).

## Open source

Tablescape is open source under the [GNU General Public License, version 3](LICENSE.txt): use it at any table, share it, change it. A changed version you pass on stays open source under the same license. The code of every version is right here, next to its download.

**The download matches the code.** The installer is built by this repo's own GitHub Actions from the tagged code, so the build log is public, and each file carries a provenance statement signed by GitHub. To check a download: `gh attestation verify Tablescape-Setup-<version>.exe -R glinnbo/tablescape`. (From Beta 3.73 on.)

**Your own version:** the license covers the code, not the name. Please give your version its own name and logo, so nobody mistakes it for the original (saying it's based on Tablescape is welcome). Details in [NOTICE.txt](NOTICE.txt).

**Ideas and bug reports:** on [Discord](https://discord.gg/T99DRNKaSM). For now Tablescape takes ideas, not code from others.

### Build it yourself

You need Windows 10 or 11, [Node.js](https://nodejs.org) 22 and git.

```
npm ci
npm start          # run it
npm test           # the self-test
npm run dist:win   # the installer, in release/
```

## Credits

Icons: Tabler Icons (MIT). Display font: Alegreya (SIL Open Font License). Table-style pictures: made with Midjourney and Grok. Sound effects and the demo's music: made with Suno. Built with Electron.

This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.

This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.

The Pathfinder 2e ruleset (spell names, areas, ranks, condition names) is licensed under the ORC License. The full ORC Notice is in [NOTICE.txt](NOTICE.txt) and in the app under Guide → About.

The Cyberpunk RED ruleset is unofficial content provided under the Homebrew Content Policy of R. Talsorian Games and is not approved or endorsed by R. Talsorian Games. It refers to a game that is the property of R. Talsorian Games and its licensees; nothing in it is copied from their books.

Tablescape is an unofficial fan product, not made or endorsed by Wizards of the Coast, Paizo or R. Talsorian Games. Dungeons &amp; Dragons and D&amp;D are trademarks of Wizards of the Coast. Pathfinder and Starfinder are trademarks of Paizo Inc. Cyberpunk RED is a trademark of R. Talsorian Games.
