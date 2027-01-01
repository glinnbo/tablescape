// The Guide (Beta 1): one sheet with what a new GM needs: the first evening, where files go, the keys, what is
// new in this version, and how to report a problem. Opened with ? on any screen, the Guide button on the start
// screen and the Keys button in the rail.
'use strict';

const Guide = (() => {
  const { h, iconEl } = UI;
  const ts = window.ts;
  let el = null;
  let tab = 'start';
  let noteDraft = ''; // 4.0.1: what was typed for a problem report stays when the Guide closes

  const KEYS = () => { const R = FXDATA.current(); const A = R.areas; const one = A.one === 'spell' ? 'a spell' : 'an area'; const Verb = A.verb.charAt(0).toUpperCase() + A.verb.slice(1); return [ // (5 Dec 2026, the review: the ruleset's words)
    ['Build', [['M', 'The map\'s brightness, contrast and colours (also while Build is folded)'], ['S', 'Assets: trees, rocks, furniture'], ['E', 'Effects, lights and weather'], ['W', 'Walls and doors (W again: next mode)'], ['Y', 'Draw, on a drawn map (Y again: next tool)'], ['K', 'Layers'], ['G', 'Grid on or off'], ['Shift G', 'The Grid panel']]],
    ['Play', [['V', 'Select and move tokens'], ['N', 'Tokens: click to drop NPCs'], ['U', 'Party marker: where it is (arrow keys: one square)'], ['R / C', 'Reveal / cover fog'], ['A', A.tool], ['P', 'Point: ping, laser, ruler (P again: next)'], ['Shift P', 'Ruler'], ['D', 'Sketch: chalk, pen, eraser (D again: next)'], ['X', 'Marks: pins, numbers, labels, counters'], ['J', 'Marks: a note only you see'], ['O', 'Conversation: NPC portraits on the table'], ['Shift O', 'Handouts'], ['Shift J', 'Session log'], ['Q', 'Toolbox: map tools and panels'], ['I', 'Initiative'], ['Enter', 'Next turn / next round']]], // Third Builder (third-marks-tool): D, X, J
    [`${A.tool} and assets`, [['Click', `${Verb} or stamp`], ['Drag', `Aim a cone, line${R.shapes && !R.shapes.includes('cube') ? '' : ' or cube'} / scatter assets`], ['Ctrl + wheel', 'Turn by 15° (Shift: 5°), also placed areas and assets'], ['Shift while aiming', 'Snap to 15°'], ['+  −', `${A.one === 'spell' ? 'Spell' : 'Area'} size in ${Geom.dist(R.grid.sizes[0])} steps`], ['[  ]', 'Asset size'], ['A picked asset\'s frame', 'Sides: flat or long · corners: size · knob: turn'], ['Shift + drag', 'Select several assets'], ['Alt', 'Place or measure without snapping']]],
    ['Draw (drawn maps)', [['Drag', 'A room, a round room, a wall, stairs (Shift: square, circle, straight)'], ['Click', 'A shape or walls corner by corner; Enter, double-click or right-click ends it, a click on the first corner closes it'], ['Drag a door', 'Along its wall'], ['Click a wall', 'With Wall in hand: pick it, or its room; drag it, a corner or a side; the panel changes it, Delete removes it. Pillars and stairs the same with their own tool'], ['Shift Y', 'Pick up a floor\'s look with a click'], ['Alt while drawing', 'Erase instead'], ['Backspace / Esc', 'Take the last corner back / drop the shape']]],
    ['Walls', [['Click', 'Wall corner by corner (Alt: no snapping)'], ['Double-click / Enter', 'End the line of walls'], ['Click a door', 'Open or close it (also with V)'], ['Delete', 'Remove the selected wall']]],
    ['Table', [['T', 'Send this map to the table'], ['Shift T', 'Send it with a quick fade'], ['B', 'Blackout on or off'], ['PageUp / PageDown', 'A floor up or down'], ['Shift B', 'Mute the table, or bring its sound back'], ['1 – 0', 'Use the hotbar (3 pages: the mouse wheel over it)'], ['Alt 1 – 9', 'Open a map of this chapter'], ['Ctrl Shift 1 – 9', 'Play a starred Soundboard sound'], ['F1 – F8', 'Play snapshot 1 to 8 of the map on the table'], ['Shift 1 – 9', 'Play a starred screen effect'], ['Ctrl 1 – 9', 'Play a Spotify mood'], ['F', 'Fit the view to the table'], ['Shift F', 'Show everything, also off the table'], ['Esc in the table window', 'Closes it, when it is a window on this screen']]],
    ['Panels', [['Ctrl K or /', `Find or do anything: a token, a map, ${one}, a sound, a panel, a setting; d${R.turn.die}, 5 min`], ['L', 'Library'], ['Shift L', 'Library full screen'], ['Tab', 'Map thumbnails on or off'], ['Shift I', 'Character cards: the party at a glance (only for you)'], ['?', 'This guide'], ['Ctrl ,', 'Tablescape settings: the TV, picture, sound, performance'], ['Ctrl + / Ctrl − / Ctrl 0', 'Size of everything on your screen (not the TV)']]],
    ['Editing', [['Ctrl Z', 'Undo (also the arrows on top of the tools)'], ['Ctrl Y', 'Redo'], ['H', 'Hide or show what is selected'], ['Ctrl D', 'Duplicate the selected token'], ['Ctrl V', 'Paste a picture: as a map, handout, token or asset'], ['Delete / Backspace', 'Remove what is selected'], ['[  ]', 'Brush size']]],
    ['Mouse', [['Right-click', 'Radial menu'], ['Left-drag with Select', 'Pick all in the box: tokens, doors, lights (Shift adds)'], ['Right-drag or Space-drag', 'Pan the view'], ['Wheel', 'Zoom the view'], ['Alt + wheel', 'With the Map tool: scale the map (with everything on it)'], ['Double-click', 'Ping'], ['Alt while dragging a token', 'Place it without snapping']]],
    ['Cartographer', [['V P R D W E', 'Move, Place, Route, Draw, Write, Erase'], ['T', 'Show this map on the TV or take it off'], ['M', 'How far: measure from the pointer (a click adds a bend)'], ['Enter / Esc', 'End a route or a measuring line'], ['Delete', 'Remove what is picked']]], // Second Builder (second-cartographer-polish)
  ]; };

  // what changed, newest first (the start screen's badge names the version)
  const NEWS = [
    ['4.2', [
      'Map sounds (Effects → Sounds): place a campfire, a river, a tavern on the map, 17 come with the app, or a file of yours. Louder the closer the heroes are; walls and doors muffle it. Fires, water and crowds can have their own sound',
      'Select: drag a box round tokens, doors and lights, and one card changes them all at once: hide, conditions, size, open, lock, put out. Shift adds; the right button or Space moves the view',
      'Doors can be locked: a click asks before it opens one, and only a locked door wears the padlock. See-through doors, new: a grid gate or a fence door stops feet, not sight. Draw has them too: Portcullis and Wire',
      'Explored rooms no longer show the tokens in them while nobody sees them (Fog, Sight, Tokens out of sight brings them back), and Explored, out of sight goes up to fully hidden',
      'Draw: a Bucket. Point at a room and its walls say how far the floor goes; small openings count as shut (Fill gaps), and it ends in any edge Box has: a cave in rock, rooms in walls. Fill all does every room at once',
      'Draw: walls, rooms, pillars, stairs and doors that are there can be changed. Click one with its tool in hand, then drag it, a corner or a side, or give it another look. The size shows beside the pointer',
      'Draw: thin or thick walls and rock, a pipette (Shift Y) for a floor\'s look, walls corner by corner, Erase with Box, Round, Shape and Brush, and a picture as the Ground is matched to the grid',
      'Map, Draw over it: a map with walls from a file becomes a drawn one, its picture underneath, ready for the Bucket. While you draw, the map\'s own walls and doors show on your screen',
      'Hexes: a Brush that fills whole hexes, walls that snap to them, auras that count them, and tokens sharing a hex stay inside it',
      'The volume sliders for the table\'s sounds have more room at the quiet end: a third of the way is 10 %',
      'Campaign settings, Cover picture: any picture of your Library can be the campaign\'s background',
      'A token shows above its own aura, also on a travelling map, and its waves run out after it leaves the water',
      'Room lights: Philips Hue, with the square Hue Bridge. This is experimental: it was built without a real Hue lamp at hand, so things may not work yet. Tell us on Discord how it goes',
    ], [
      'Sounds on the map: louder the closer the heroes are',
      'Drag a box round tokens, doors and lights to change them at once',
      'Draw: fill whole rooms, and move walls that are there',
    ]],
    ['4.1', [
      'Draw on hexes: rooms, walls and doors snap to the hexes, with 91 hex floors and a button for whole hexes at sharp edges',
      'Phones and big tokens follow the hexes: six ways on the stick, and Large, Huge and Gargantuan take 3, 7 and 12',
      'Performance: Balanced, the default, is much lighter and everything still moves. If you are on Balanced yours changes with it; Best shows everything in full',
      'New: Potato PC, for very weak PCs. The Performance page shows live how fast both screens draw',
      'Fog: the brush stops at walls and closed doors, and a Lasso opens or closes exactly what you draw round',
      'Spell areas: the players see the effect, the affected squares, or both, and an area marks the same squares whichever way it points',
      'Plain tokens: pick a colour, and each click on the map places the next number. Tokens on the same square stand beside each other',
      'Ctrl V pastes a picture from a browser, a screenshot or the Explorer: as a map, handout, token or asset',
      'Turning a drawn map turns everything on it, by quarter turns',
      'Turn order: 12.5 goes between 12 and 13, and a prepared fight is still there after a look at another map',
      'Report a problem and Copy log leave out names of people, campaigns, maps and files',
      'Maps and backups take less room, large libraries open without a stop, and many small faults are put right',
    ], [
      'Draw, tokens and phones on hexes, with 91 hex floors',
      'Much lighter: heavy maps run smoothly, also on weaker PCs',
      'The Fog brush stops at walls, and there is a Lasso',
    ]],
    ['4.0', [
      'The first stable Tablescape: the whole app was gone through panel by panel, on big screens and small ones, and what was found wrong was put right',
      'Your work is safer: one file that cannot be written no longer stops the others from being saved, a restored backup is put in place in one step, and moving the library leaves nothing behind',
      'If the graphics card is reset in mid-evening, both screens come back by themselves within seconds, and the fog stays closed the whole time',
      'Two demo campaigns: the maid\'s cottage has a flying map now, and the milk alley is new, a rainy alley and two towers for Cyberpunk RED. Settings, Library, Add the demo campaigns brings them in',
      'Updates install without questions: Restart now closes Tablescape, and a little later it opens again as the new version',
      'A token moved from a phone goes its way in one smooth motion, and its light and the light\'s reflection go with it',
      'What the players may not see stays unseen: an enemy under the fog is not named in the turn order, and gives itself away to no phone',
      'Performance (Settings): four choices with a picture, Best, Balanced, Light and Low, a slider each for the GM screen and the TV, and a limit for a single map. If you come from 3.77 yours shows as Custom: Balanced is one click',
      'Low is lighter and shows more: painted effects that were missing on the TV are there as a still tint',
      'Assets, Effects, Spells, Grid, Travel and Floors: shorter panels; a row opens its settings beside the panel',
      'Under the TV preview: a row with mute and a small volume slider for every sound on the table (map, music, video, crowd, traffic, loops), the areas with their rounds left, and Go or Halt for a travelling map',
      'Icons of its own, two-tone, with other pictures under Cyberpunk RED. Settings, This screen, Icons: Plain brings the old ones back',
      'Handouts: a click adds one to the table, another click puts it away; the small button on its picture shows only that one',
      'Text handouts fit their datapad: the text finds its own size, wide tables shrink instead of being cut off, and A− A+ sets another. A note\'s own header, hidden comments and link marks stay out of the players\' sight',
      'Conversation: only the figure itself can be grabbed, and only that one moves; Shift + drag moves the whole group',
      'Layers: the groups start closed, and the one of what you picked on the map opens by itself. Walls: the panel is laid out like the others',
      'Smoother over a travelling map: the party marker, a brush, an asset or a window you drag. Zooming a map with a big picture or big assets no longer stops the GM screen for a moment',
      'Travel: Edit route shows the whole strip, to place scenery along the way. Spawning: rate, size, variation, density and a look for what passes by',
      'Floors: Ascend, Fade or Instant, with Drop height, Edge shadow and an Atmospheric tint; both screens move at the same time',
      'Cliffs: veins in the rock, more light on the faces',
      'Crowd: walking people go smoothly round every bend, they twitched on a line painted by hand',
      'A new map opens on the TV once its water, grass and cliffs are drawn',
      'Undo: tokens sent to another floor come back one by one, a fight\'s round stays with the turn order, several picked tokens are hidden or removed together',
      'A door between two rooms side by side opens both walls; a room drawn on a tilted grid follows the grid',
      'A new map finds its printed grid more often at the right size, and says when a file is damaged or cannot be used instead of calling it missing',
      'Pathfinder: AC and Perception over 40, enemies before players on a tie. Cyberpunk RED: whole condition names, metres and rounds everywhere',
      'Exported campaigns carry the sounds of their cues and snapshots with them, and no folder names of your PC',
      'Phones: a phone that comes back lets go of a token it was handed, and the tablet deck fits a phone held sideways',
      'A campaign file can be dropped anywhere on the window, a zipped asset pack on the map too; a second map picture dropped on a map can become a new map',
      'Grid opens on Match, never with the eraser in hand; M opens only the map\'s brightness and colours. A new installation on a PC with 8 GB of memory or less starts at Light',
    ], [
      'Stable: saving, backups and the fog hold when something goes wrong',
      'Four Performance choices, from Best to Low for a weak PC',
      'Shorter panels: a row opens its settings beside it',
    ]],
    ['Beta 3.77', [
      'A click only looks: maps, handouts, portraits and overlays open big first, and only a named button such as Show on the table sends them to the TV',
      'The tool stays in your hand after you place something: tokens, portals, neon signs, security pieces',
      'A right-click opens that thing\'s own menu or sheet and never takes anything away',
      'Every slider works the same: click its number to type it, and a small arrow after the number puts it back to its default',
      'Every pick-one list opens the app\'s own dark menu with the current choice checked, instead of the grey Windows list',
      'Colours are picked in the app\'s own colour panel: swatches, a shade square, a hue strip, a hex field and a pipette. The lamp, grass or grid changes while you drag',
      '"On" looks the same in every panel, and every menu marks its current line with the same orange check',
      'Panels, menus, the Library and dialogs come and go at the same few speeds. Submenus slide out, panels glide when a fold opens, and dialogs fade out',
      'A pressed button darkens and dips. Greyed buttons look greyed everywhere, and their tip says why',
      'With Windows animations off, nothing on the GM screen\'s menus and panels or on the phones flashes or slides. The map and the TV keep their life',
      'Every question\'s way out says Cancel, and the safe button sits on the left. Every close button says Close (Esc)',
      'Tips show when you Tab onto a button, flip above when there is no room below, and come at once from one button to the next',
      'Hold − or + on a counter and it keeps counting. Click the number of a counter, the Dice bonus, the Countdown or a trigger\'s wait to type it',
      'Tab steps through a panel\'s buttons, and the keyboard goes back to its button after a menu or dialog closes',
      'Messages slide together. The same message no longer piles up, and an error message has a close ✕',
      'Pictures in lists no longer blink when a panel refreshes',
      'The folds in the panels are rows like buttons now: a click slides their settings out as a card beside the panel, and Esc or ✕ slides it back',
      'The short question ("Delete …?") has its own look: in the middle, an orange icon by the title, two big buttons',
      'Holding a button down no longer makes a scroll bar flash up, in dialogs, the map strip, the Library, Conversation, Tokens or the Soundboard',
      'With Sharp corners, a closing window stays square to the end',
      'A message\'s Undo takes back exactly the step it names. If something else happened since, it says so',
      'Ctrl Z and Ctrl Y say what they took back, or "Nothing to undo on this map"',
      'Dragging the map is no longer an undo step: Ctrl Z goes straight to your last real change, and the TV view stays put',
      'A deleted map or chapter comes back with Ctrl Z, or from Deleted maps in the chapter menu',
      'Undo names what it brings back: "Goblin moved", Door, the map you are working on',
      'Turn order, conditions, handouts, Conversation, the deck editor, wheel entries, settings resets and picture removals all have Undo now',
      'Every Undo message stays at least 5 seconds',
      'Library: a click on a map, handout, portrait or overlay shows it big, with buttons like Show on the table or New map from this. Space shows any card big',
      'Library: a click on a token picks it up, and the next click on the map places it. Clicked several times, tokens land side by side',
      'Library: while you pick something (fight music, a tile), what does not fit is dimmed',
      'Library: Search puts the best match first, and Enter takes it. A search with no results offers the whole library and Clear search',
      'Library: a whole folder or a zipped asset pack goes into Packs as it comes. A new Packs shelf shows each pack',
      'Library: Move to … can move a file to another kind, and sounds you add ask whether they are Ambience, Music or a Sound effect',
      'A picture dropped on the map says what it became, with chips to make it a token, asset, overlay or map picture instead',
      'A picture dropped with no map open becomes a new map',
      'Library: deleting a file warns when the hotbar, a character card or a spell sound uses it, and has Undo, star included',
      'Library: Missing shows in the side list when files have moved. Use all found fixes every file found again in one click',
      'L opens the Library and a second L closes it. The arrow keys move between cards. Shift L toggles full screen',
      'Library: the overview starts with Recent, Starred, This campaign and Fits this map. Kinds with no files are dimmed',
      'Library: it opens again where you left it. Typing and starring no longer make the pictures flicker',
      'Library: animated maps start their preview after a short rest and fade in. A picture that cannot be shown says so',
      'Library: files copied in with the Explorer show up when you come back to Tablescape',
      'Library: Tiles and Party show their pictures in a grid. A Party picture can go to a character as their map token',
      'Tokens, portraits and handouts can be dragged from the panels\' All lists onto the map',
      'Ctrl K finds library maps and your party too. What needs a map is greyed instead of hidden',
      'Moving the library shows how far it is and can be stopped',
      'The search bar (Ctrl K) opens empty: just a search bar',
      'A hotbar key acts exactly like the thing it stands for: a Soundboard pad plays and loops like its pad, a countdown starts as set up, a fog area reveals and covers',
      'Elements, Tactical pieces, countdowns and Pause phones can go on the hotbar',
      'A new campaign\'s hotbar has all ten slots filled, and the hotbar is there before the first map',
      'A click on an empty hotbar slot opens the list to fill it. A slot dragged only a little off the bar stays',
      'TV box: a click on the preview opens the big preview, and a right-click opens TV settings',
      'Fight row: End sits apart as a red cross, and Next shows its key, Enter. The countdown\'s Stop is a red cross too',
      'The rows under the preview stay put on each turn. A looping pad and a lost speaker each show as a row there',
      'The first map with water or grass of the evening opens at once, without the GM screen standing still',
      'A floating panel that grows moves up above the map bar and scrolls when it is too tall. A panel opened for the first time sits beside the open one',
      'The map bar no longer blinks when you open, send or black out a map',
      'Initiative can be pinned to the rail. The house button says Home',
      'With the Library open, B and the number keys still fire',
      'G says Grid on or Grid off, and H on a token says shown or hidden, with Undo',
      'Shift + 7 on a Swiss keyboard plays starred effect 7',
      'Travel maps: the Travel button under Floors lets the ground slide under a still table, west, east, north or south, at a speed a round. A boat or cart set to Goes with the map stays put, and so does whoever stands on it; the rest falls behind. In a fight each round slides it on while the party is on the way; Go and Halt work in the fight too',
      'Travel maps: on the GM screen a thin dashed line shows where the map picture repeats. Lights, fires and assets near the join show on both sides, so nothing pops in. A video map repeats as it travels too',
      'Travel maps: Repeat sideways (off by default) repeats the map across the way as well, with its lights, assets and trees',
      'Travel maps: Reset to normal in the Travel card puts the map, its effects, assets and tokens back as before the first Go, with Undo',
      'Travel maps: a token left behind gets a slim arrow at the table\'s edge with its picture and its distance, grey or in the player\'s colour. Its menu has Catch up by so many feet and Move to the edge',
      'Travel maps: the players\' phones step freely while the map travels',
      'Travel maps: the Travel card stays small. A strip for each feature (Repeat sideways, Flying high, Spawning) and for each travel asset says what it is set to and has its switch; a click puts its settings out beside the card, Esc or a second click puts them back',
      'Travel assets: every boat, cart or flyer is a strip in the Travel card. Add, then click the asset on the map. Over or under the effects, an own speed, and its settings in three parts, one open at a time: Motion, Wake (Dust on land, Trail in the air) and Glow. Hiding a boat keeps its riders aboard',
      'Travel assets: motions for water (Drift, Row, Rapids, Sail, Swim), land (Walk, Trot, Gallop, Lumber, Skitter) and air (Wingbeat, Hover, Sway), each with a Strength. Riders go with the whole motion. Land motions raise dust; flyers cast a shadow and can leave sparkles, embers or mist',
      'Travel assets: the wake is real waves on the graphics card, made by the boat\'s shape, its way and its speed: rings round one that only bobs, a strong V with crest lines behind one under way. The water is uneven, foam forms behind and fizzles out, the waves bend the map under them and follow the map\'s light. Size, Height, Foam and Width, and Fine-tune its place. On Low and on weaker graphics cards the wake is drawn the plain way',
      'Travel assets: at a Halt on River current or Rapids the water runs past the boat and its wake turns downstream',
      'Flying high in the Travel card shows the map from far above. Two layers of cloud hang below the ship and fall away as Height goes up, their shadows lie on the land, haze pales it, and the ship\'s small shadow lies far below and catches on the clouds. Ground: the map\'s own picture, or a land the app draws: five landmasses (Sea, Islands, Coast, Inland, Mountains) in five biomes (Green, Desert, Snow, Jungle, Volcanic with lava veins), and a button for another land. Chips for Haze, Far shadow, Wisps (a thin cloud over the deck) and Dark clouds (bad weather). The light follows the map\'s light. No wake or dust while flying',
      'Spawning in the Travel card scatters assets over the ground of a travel map, and new ones come in ahead as the party travels. A row for each asset with how many a minute: that many come past at the set Speed. Library picks assets from the library; Living adds living trees, bushes and mushrooms, which sway in the wind (about 60 on the table at the most). Look: Size, Mixed sizes, Random turn, Shadow, and Shuffle for another scatter. Where: everywhere on the map\'s picture, or only in an area painted on it (Paint, Erase, Clear). The TV and the GM screen show the same things at the same places, and a place looks the same on the way back',
      'Magic glow: any travel asset can glow as if held up by magic. Glow in its settings: five colours, Strength, Reach and Pulse, rings that leave the hull, a shimmer that bends what lies below, or both, motes, and a light on the hull\'s edge. The glow hugs the asset\'s own outline, goes with its motion, shows in the dark, and works with or without Flying high',
      'A double-click on a map only opens it. Sending is Send to table or T',
      'Deleting the map on the table, a map with snapshots or a chapter with maps asks first',
      'A map whose picture is missing says so on the map, with Find missing files and Pick another picture',
      'Replace the picture keeps the new one where the old one lay, so walls and tokens still line up',
      'A new picture for the map on the table fades in on the TV',
      'A new chapter\'s empty map takes the first picture you add, and a New map takes that picture\'s name',
      'A new map gets a plain black grid, 1 px wide',
      'Drag a map onto the chapter button to move it to another chapter. Moving says where it went, with Undo',
      'Grid on the rail puts the grid tool in your hand. A new map\'s Grid opens on Match, ready to drag across the printed grid',
      'Grid: Fit is called Match, Cell size on the table is Grid size, and By itself is No grid on',
      'Grid: a Box to erase or paint the grid lies exactly where the mouse is, off the half squares',
      'Loading walls onto a map with walls asks: Replace them, Add to them or Cancel',
      'Walls → Edit: a picked wall can become a window or invisible. Arrow keys nudge it half a square',
      'Erase on a door leaves a wall, and a second click erases the wall too',
      'W cycles Walls, Room, Door and Edit, never Erase',
      'Layers: tokens and lights come first, sliders take typed numbers, assets have To front and To back',
      'A placed asset\'s card has a Special effects row. Its Motion Bob rocks a boat gently on the water, each one out of step with the others, on the TV too',
      'Snapshots: a click on the picture shows its details, and only Play plays. The first snapshot gets the full dialog',
      'Deleting a map always asks first. Ctrl Z still brings it back',
      'Grid: One square is gone. Every map counts the game\'s square (2 m in Cyberpunk RED, 5 ft in D&D and Pathfinder), so security pieces, cars and crowds have their usual size',
      'Floors: maps can be stacked over each other as the floors of one place. The floor below shows through the see-through parts of the map picture, and through the undrawn part of a drawn floor. The floor buttons stand in a grey column left of the table preview: they add a floor above or below, and the arrows (PageUp / PageDown) go up and down while the table zooms from one floor to the next. Smaller, Dimmer and Blur in the Floors card set how the floor below shows; Zoom sets how long the move takes',
      'Floors: a stack of floors is one tile in the map row, has one place on the table, one snapshot for all its floors, and one fight across them. Each floor keeps its own grid, weather and darkness, and its own size and place; a floor can be lined up with the one below',
      'Floors: moving the table\'s frame moves the floors below with the map, each at its own depth; the Map tool still moves one floor alone',
      'Floors: a move only moves and fades the floors\' pictures, on the GM screen and the TV alike, with no black or blinking at its end; the effects and the grid of the floor you arrive on fade in softly. A double-click on a floor several away goes there floor by floor',
      'Floors: right-click a floor to Rename, Move or Take out; drag a floor onto another to reorder. Remove this floor in the Floors card: Take out (it becomes a map of its own) or Delete. Reset puts the look of the floor below back',
      'Floors: a hero has one token on a stack: placing them (or the party) on another floor brings theirs along. A token or a picked group goes to the floor above or below, or to any floor of the stack, from its right-click list; Ctrl Z sends it back',
      'Floors: when the floor the table went to has no party tokens, a note offers Place the party',
      'A click on a token shows two rows: its name, and its parts (Sight, Light, Vision, Conditions, Size, Turn); a click on a part folds out its choices. A right-click opens a list of big tiles: Turn order, Conditions, Light, Ping, Spotlight, Size, Middle and ring, Duplicate, Remove and more',
      'Hit points and AC are no longer on the token sheet; the turn order keeps them',
      'Death saves can be ticked on a downed player\'s card',
      'The Tokens tool places a row of goblins click after click. The sheet waits until you click a token',
      'Shift + click picks several tokens without opening a sheet; they drag and nudge together, with one Undo',
      'Arrow keys step a token to the next hex on a hex grid. A Large token\'s copy lands beside it',
      'A token from the Library, a drop or the Ready ring follows the Tokens panel: size, Place hidden and numbers',
      'The Tokens panel remembers each token\'s size, so an ogre stays Large',
      'Every condition has its own colour, and the conditions picker works by keyboard and has Clear',
      'Duplicate gives a fresh copy without conditions',
      'On the TV, tokens fade in and out when shown, hidden or removed. Condition markers fade in, and Prone tips over',
      'Hidden tokens are faded on your screen, so you see at a glance what the players cannot',
      'An eye on the Tokens banner places the next token hidden',
      'The party marker has the same two rows as a token (its name; Light, Vision, Grid) with fold-outs, and a list of big tiles on right-click. Parties can be renamed',
      'Removing a token that carries a light offers to remove the light too',
      'A hidden token no longer stops cars or parts crowds',
      'When only one of a kind is left on the map, it loses its number: a lone Goblin 3 is just Goblin again',
      'Condition marks on tokens (flames, hearts, smoke, Z\'s) rise outward from the table\'s middle. Drops fall inward',
      'Conditions are split into Debuffs and Buffs. D&D gets Burning, Cursed, Hexed, Marked and Slowed, and the buffs Blessed, Dodging, Enlarged, Flying, Hasted, Heroic, Hidden, Inspired, Protected and Shielded, each with its own look on the token and icon on the phones. Burning (and Cyberpunk RED\'s On fire) is a fire burning up the token from its bottom, as the map\'s Fire, with embers and a little smoke',
      'Enlarged makes a token one size bigger while it is on, whether you, the turn order or a player\'s phone set it: a Medium goblin stands 2 × 2. Off, it is its own size on its own square again. Growing never puts it past a wall or a closed door',
      'Many token looks redrawn: painted pictures for Blinded, Grappled and Cyberpunk RED\'s injuries, a honeycomb shield, real fog, bubbling poison, a scarier Doomed skull and more. D&D gets Sleeping; Unconscious is now knocked out and bloodied (greyed under Cyberpunk RED and Pathfinder)',
      'Exhaustion is one thing: the character card\'s level shows as "Exhausted 2" on the hero\'s token, and taking it off the token sets the level to 0',
      'On the TV a hidden or removed token\'s name and condition marks fade out with it; a new condition fades in without the others blinking',
      'A token can have its own middle and ring: right-click its picture in the Library (or the token\'s right-click list, or the small ring button on a character card\'s Normal and Fight pictures) → Middle and ring, drag the dashed ring onto the token\'s ring or press Find the ring, then Done or Enter. The ring then fills the token\'s square, what sticks out (an axe, spikes) hangs over the neighbours, and the select ring, conditions and looks sit on the ring. Every copy of that token follows',
      'Condition marks darken with their token in the dark; only the name tag stays above the darkness',
      'End the fight stands apart in red. Start the fight names the players who have no number yet',
      'Turn order Undo brings back exactly what it names: sort, drag, rolls, groups and removals',
      'Turn order: rows glide to their new place, and on the TV the turn order slides on to the next fighter',
      'Shift + Enter goes back one turn, and Undo after a new round puts the round back',
      'Enemy names: one setting for the TV and the phones, Shown or Hidden until you reveal one in the turn order',
      'Remove an enemy\'s tokens and it drops out like a defeated one. A token\'s Turn order part has Never joins a fight by itself',
      'On a downed player\'s turn the fight row offers Death save. A 20 and a 1 are called out',
      'ROUND 1 sweeps across the TV at Start. A long turn order ends with +3 instead of a cut name',
      'When a hidden monster has the turn, the TV shows a nameless "…" in front',
      'Start the fight during a fight no longer resets to round 1. Enter outside a fight asks before Round 1',
      '+ Enemy stays open for the next kind of monster, with Used before on top',
      'Spell areas fade in and out. One cast in a fight ends on its caster\'s turn',
      'Spells: Place it hidden, Burst or Stays everywhere, one Rounds setting, and + and − on a picked area',
      'After a Burst you are back on Select. Areas that stay keep Spells in hand',
      'The D&D spell list goes by level, and Up and Down move through the search',
      'Shift + P is the ruler. It counts diagonals the way your game does, and fades out when let go',
      'Ending a fight offers to clear the spell areas still on the map',
      'Switching the fog off or Reveal all on the table asks first, and a stray Enter keeps the fog',
      'A Box or circle of fog grows from its middle on the TV, and Reveal all and Cover all fade',
      'Covered fog is a cool blue on your screen',
      'Revealing a spot on a map without fog no longer covers the rest. A note offers Fog on',
      'A map whose fog is off says so above the map before you send it',
      'When a phone moves a token, the fog opens with it as it glides',
      'The Fog panel has a Sight fold with every sight setting. A right-click on a marked area opens its menu',
      'A marked area lights up in its list and on the hotbar while it is open',
      'New weather and a new light always come in over 2 seconds',
      'Remember lit areas and Forget lit areas are together in Fog → Sight. On a drawn map, "Rock in sight" is now called "Rock behind walls"',
      'Colour of the dark has three more colours: Blood red, Deep sea, Ash grey',
      'The Darkness slider glides the table to the new dark and marks 50 %. Darkvision comes in with the dark',
      'A light\'s reach reads "20 ft bright, 20 ft dim" everywhere. Its rings stop at the walls',
      'A torch that goes out fades. Flicker is one choice: Steady, Flicker, Pulse or Sputter',
      'Dawn and Dusk colours for the dark. Darkvision 30 and 90 ft for the party',
      'Party tool on the live map: a stray click shows where the party would go, and a second click moves it',
      'The map\'s light (time of day, Darkness, the colour of the dark) moved from Effects → Scene to the top of Effects → Lights',
      'The colour of the dark can be any colour',
      'Daylight has five new kinds: Dappled light, God rays, Lens flare, Stained glass and Sun patch. They brighten the map in its own colours; four of them have a Hue slider, Dappled light a Blur',
      'Sun through leaves: a new Daylight kind, the shadow of a canopy of branches that sway and bend in the wind, with a wave through the leaves when the wind is strong',
      'Daylight\'s settings are on a card beside the panel; the panel shows only the kinds. The tiles for wall torches, lanterns and lamps show the object itself',
      'Rain, hail, snow, ash, leaves and petals fall straight in toward the middle of the table until you turn their Direction; a double click on the dial takes the wind away again',
      'Every colour row in Effects is one line, with Any colour at its end',
      'Cards beside a panel stand level with their row and never hang below the panel',
      'Turning parts: Strength is now Opacity (up to 100 %); a Box has Soft edges for its two ends',
      'Effects fade in and out on the TV, and so does weather you hide or show',
      'Hidden weather and hidden effects (smoke, fire, areas, Rise, lights) no longer show on your screen either; their handle and the eye in the lists still show them. Hidden spells stay faint',
      'Smoke, Sparkles and other elements clicked onto a token ride along with it',
      'A Portal, Smoke or any click effect in hand shows a ring where and how big it lands',
      'Effects: two pools of the same kind in different rooms are two areas',
      'A Blood box looks like blood, and Web and Grease look like webs and an oil slick',
      'Effects has one column of side tabs. On this map slides out beside Elements too',
      'Effects → On this map: a double-click on an effect opens its settings',
      '[ and ] size the effect in hand or the one you picked. Arrow keys nudge it',
      'Each effect remembers its colour and size after a restart',
      'Effects that need the graphics card or a still picture stay in the gallery, greyed, and say why',
      'The wind compass says in words which way the wind blows. Rise heights show in your game\'s unit',
      'In D&D and Pathfinder, Traffic and Neon sign wait under More',
      'Lasting screen effects can be dragged to a new spot. With many at once, the oldest burst fades first',
      'Shift + click a spot effect like Explosion, then click the map, and it goes off right there',
      'Embers, sparks, smoke and steam rise outward from the middle of the table, as seen from above, instead of drifting toward one side',
      'Flames no longer lean one way: a fire near the edge leans a little outward, one in the middle not at all',
      'Elements: Box, Round and Shape of a painted effect land exactly where the mouse is, off the grid. Shift still makes a square or a circle',
      'Light: a Flame or a Just light is always placed lit. Unlit is there for a Holder, and for a light that is already on the map',
      'Turning parts: a Box really rolls. What lies in it travels from one end to the other and comes in again at the start. A new Blend slider sets how the end meets the start, from a hard cut to a two-square blend',
      'A spell picked in the open panel after a Burst is in your hand again',
      'Five new effects that bring the map picture\'s own lights to life, painted like Ember glow: Glow smoke (smoke in the glow\'s colour rises off what glows and drifts with the wind), Wisps (little lights drift up from glowing crystals), Firelight (painted fires flicker and throw a warm pool of light), Neon flicker (bright signs stutter and go out now and then, each as one piece, with a soft halo) and Void tendrils (many small, hazy dark tendrils creep out of everything that glows, writhe and pull back; now and then a small eye opens)',
      'Glow smoke, Wisps and Void tendrils find the map\'s strongest glowing colour by themselves; Colour picks another',
      'The glowing effects are real light: on a dark map Shimmer, Pulse, Ripple, Ember glow, Firelight, Wisps, Neon flicker and Glow smoke throw a soft light round what glows in the map picture, in the glow\'s own colour, with no edge, as a placed light does, on the players\' screen as on yours. Each has two sliders for it: Light for how bright, Reach for how far. Firelight\'s light flickers',
      'Live wires is a new effect you place (Elements): a loose cable or a broken machine. Now and then a small discharge, its sparks fly a little way, lie on the floor for a second and glow away; on a dark map it flashes',
      'Glow smoke has a Wind switch: on, the wind carries the smoke off as a plume, longer the harder it blows, with nothing left upwind in a strong wind; off, the smoke rises toward you in one steady stream',
      'Shimmer has Glints: star glints and a slow sheen run over what shines. Ripple has Floor light: the glow lights the floor round it, travelling with the rings. Both at 0 look as before',
      'Tokens on painted Water, River current or Rapids make waves too; the water\'s card has Wake of tokens (Height, Foam, Width)',
      'Draw: Alt erases in every tab, also with Wall, Door, Pillar, Stairs, Window and Light',
      'Draw has its own key, Y. Pressing Y again steps through the tools',
      'Draw: Erase has Box, Round and Brush in every group, and shows in orange what will go',
      'Water and grass can be erased from Draw or from Effects, whichever drew them',
      'Walls you change by hand on a drawn map stay that way when you keep drawing',
      'Draw: doors and windows go only on a wall. Painting over empty space says No floor here',
      'Draw: door and window kinds are picked from small pictures',
      'Draw: Texture → Fill can change a floor\'s edge or height after it is drawn',
      'Draw: turning the sun shows a sun arrow and the shadows while you turn',
      'Draw fits a laptop screen, opens ready to draw and no longer jumps when you pick something',
      'Draw: every slider shows its number. Texture and Style brushes paint a clean edge',
      'When a drawing cannot be painted, the maid looks worried and offers Try again',
      'New drawn maps are numbered: Drawn map, Drawn map 2',
      'Draw → Stairs: the arrow follows the mouse, so even a 2 × 2 stair can point up or down',
      'Draw → Style: the seven effects sit on two rows, with bigger pictures and every name readable',
      'A double-click on Roll rolls once. Advantage goes back to Normal after every roll',
      'Dice: the hand shows chips, and a click takes a die out. d8, d10 and d100 have their own shapes',
      'A roll from the hotbar or the search tells you its result',
      'The countdown fades onto the TV and off. A running one can lose time, and Stop can be undone',
      'Death save: a 20 says up with 1 HP, a 1 says two failures',
      'Turning a token big on the TV is called Spotlight',
      'A trigger step shows what it picked on the map. A waiting trigger shows Stop',
      'A trigger\'s sound or handout is picked in the library. Add step is grouped by task',
      'A trigger\'s mark on the map runs only in Select. In other tools a click goes to the token under it',
      'Conversation: drag its corner wider or taller on its own; a lower window makes the small TV smaller, the row of portraits always stays in view',
      'Conversation: a click on a portrait standing behind picks it. Speaks or a double-click brings it forward',
      'A portrait key on the hotbar, the Library and Ctrl K act like a click in Conversation',
      'Conversation: End, Take out and "five at most" can be undone, and the same portraits come back',
      'Conversation: a portrait brought in Hidden shows no name on the TV until you switch Hidden off',
      'Conversation: As it came puts size, place, blood, shade and Hidden back in one click',
      'Handouts has its own rail button (Shift + O). The Session log opens with Shift + J',
      'Showing a handout alone, Clear the table and a spread can be undone',
      'A thing in the Party bag can get a name for the players. They never see the file\'s name',
      'Handouts: a long letter as a hologram lies on the TV in readable pages',
      'Handouts glide on the TV when turned or sized. Ctrl + wheel sizes and Shift + wheel turns',
      'The session log writes the date, exports only tonight\'s part, and saves to Session logs',
      'Conversation: a portrait moved sideways, or taken out, no longer shows through the band at the bottom of the TV while it glides',
      'A looping pad shows as a row under the preview, with a stop button',
      'A click on a pad that still plays stops it. Shift + click plays it on top',
      'Pads come first on the Soundboard, glow green while they play and stay stoppable',
      'Shift + B mutes the table from anywhere. A crossed-out speaker means muted everywhere',
      'Fades and looping ambience sound even, with no dip at the loop point',
      'Ambience shows the sounds of the map on the table while you prepare another map',
      'A chapter\'s ambience can be muted for the evening. Muting a map\'s own sound brings it back',
      'A ▶ on each ambience track plays it on your PC only',
      'After a fight with Spotify fight music, the music from before comes back',
      'A lost Spotify link says so and links again in one click. Moods move down as well as up',
      'If the TV or a speaker is not connected, a red row under the preview says so, with Test',
      'Room lights: No flashing switch, one-line mode buttons, a warning when the lamps cannot be reached',
      'Room lights: the scene maker asks before throwing changes away',
      'Every phone shows whose turn it is, who comes next and "Next: you"',
      'Player phones: hold the stick and the token keeps walking. The ghost glides from square to square',
      'A hidden token never shows its place on the TV through its phone',
      'Player phones: the join card shows who has joined and leaves by itself once everyone is in',
      'A player\'s seat goes with the character to a new phone and a new evening',
      'Player phones: something new in the Party bag keeps a dot until they look',
      'Player phones: text handouts have A− and A+, and a swipe down closes them',
      'Phones cannot move tokens during a blackout, a break or the title, and they say why',
      'The GM screen says when a phone joins or drops off',
      'Player phones: Your turn shows over an open handout or menu',
      'Player phones: screens, menus and the Party bag open and close with one short motion',
      'Undo after Forget brings a phone back without a new scan',
      'Players switch only what they do themselves, like Rage, Concentrating or Hidden. What the GM puts on them shows on their phone as a chip they cannot switch off',
      'Player phones: Move checks the path again (a door shut or a monster stepped in: "No way there"), and a walk stops when the GM pauses. Ping, Aim, the turn and own conditions wait while the table is paused. A token left on another floor says which',
      'Player phones: one word, Leave, everywhere (a second tap within 3 s). The Settings panel has an X. A character on a phone that went to sleep a moment ago is marked, and a second tap takes it over',
      'The Player phones panel: one tile per character (green dot: phone on, yellow: away, dim: no phone); a click opens its card beside the panel. Pace and the switches fold under Phone rules; a chip says Fight: turns, Paused or Hex',
      'GM remote: a key that could not do its job shakes and says why',
      'GM remote: the deck editor has Undo, and adding a button never overwrites another',
      'GM remote: Arrange the deck greys keys that work only on the PC',
      'GM remote: a new phone deck starts with the fight keys, Blackout, Mute and Stop effects',
      'GM remote: the deck offers Countdown, Break, Darkness, portraits, handouts, overlays and Triggers',
      'GM remote: one line above the keys says what is on the table',
      'GM remote: Prepare the fight and End (tap twice) right on the strip. Next turn slides the names',
      'GM remote: the PC\'s messages for you show on your phone too',
      'GM remote: a phone can switch between GM deck and Player without a new scan',
      'A map sent during a blackout stays hidden. B shows it',
      'Every way of sending a map says "On the table" with Undo',
      'Shift + T sends a map with a quick fade',
      'The turn order leaves the TV while another map or the title is on it',
      'Looks: each style card has a small play button. A style asks whether every part should follow it',
      'The break screen, join card and blackout picture fade in and out',
      'The first map after Start session comes in with the table\'s cover',
      'The TV status says "Loading on the table …" while a map is slow',
      'When the TV goes away, a red note says so at once, with Open here',
      'Calibration: arrow keys fine-tune the frame, and the words on the TV are bigger and readable from both sides',
      'A new world map opens in dark mist',
      'A recorded loop of a lit map no longer jumps where it starts over',
      'Blackout, Next turn, the hotbar keys, L and Ctrl K work while the Cartographer is open',
      'Cartographer: T shows the map on the TV or takes it off. Write is W',
      'Cartographer: with the map on the TV, a new place, route or label starts hidden until you show it',
      'Cartographer: places, notes and labels fade in and out on the TV',
      'Cartographer: the party\'s marker walks along the road to the next day',
      'Cartographer: a place picked in the list glides there. Flat and As on the TV fade over',
      'Cartographer: the Maps list shows the world map first, with the maps its places lead to under it',
      'Cartographer: hidden places wear the dashed yellow edge, as Marks do',
      'Cartographer: every tool has its word under the icon, and opening the window the first time stalls much less',
      'Cartographer: drop a map picture from the library onto the window to add it as a new map',
      'Folding the Cartographer while the world map still loads no longer leaves the map too small',
      'New campaign asks which game it plays. Each campaign card shows its game',
      'Switching the game keeps every placed area the same size and says "Now playing …" with Undo',
      'Each game keeps its own spell in hand and its own dice',
      'Pathfinder: Shift + click lowers a condition by one. Six size names, and the turn order asks for Perception',
      'Cyberpunk RED: pieces sit on the squares (Alt for free), and a right-click opens their sheet',
      'Cyberpunk RED: Fire on a hidden turret shows it. A piece shot to 0 HP is Broken',
      'Cyberpunk RED: a piece\'s hit points are typed right in its HP bar',
      'Cyberpunk RED: an EMP knocks out cameras and turrets. The darkness effect is called Power cut',
      'Cyberpunk RED: the NET grows in without a stutter. Jacking out keeps the run',
      'A Flashbang whites out the TV, not your own map',
      'End the session: a line under Back to the table ends the evening and offers the session log export',
      'Players marked not here today are back when you press Play on a new day',
      'With one screen, the table window opens small at the right side and remembers its place',
      'Restoring a backup asks first and has Undo. Backups say what each copy is',
      'Closing Tablescape during a session asks first',
      'A failed save keeps a red dot on the Campaign button and tries again every 30 seconds',
      'Renaming a campaign renames its folder. A name already taken gets "(2)"',
      'The home screen: the campaign row scrolls with the wheel, Tab and Enter work, the running campaign has a live dot',
      'The Players list shows each token and a green dot for a connected phone',
      'One picture is enough for a character: it also becomes the map token and the cut-out',
      'Settings on the maps opens the panel you used there last',
      'Table check: every warning has its button, including the players\' phones',
      'Switches that do nothing right now are greyed with the reason',
      'The round settings have clearer names',
      'Settings → Sound names both effect volumes, has a Spotify line, and Test says which speaker played',
      'Guide: First evening walks you through players, phones and a first fight',
      'Guide: What\'s new shows the last ten versions, and the Guide opens where you left it',
      'A download that breaks off says so, with Try again',
    ], [
      'Floors: stack maps as the floors of one place',
      'Travel maps: the ground slides, boats leave a wake, ships fly high',
      'A click only looks: only a named button sends to the TV',
    ]],
    ['Beta 3.76', [
      'Tokens → Party → All here: the next click puts the whole party on the map in a tight cluster of free squares, one Undo takes it back. The map\'s right-click → Place → The party does the same where you clicked',
      'A hero goes on the map once: the Party tray marks who is already there, and picking them again moves their token to your click instead of adding a second one. All here places only the ones missing',
      'Send to table says "no party tokens here" when the phones move and none of the party is on that map, with a Place the party button',
      'Conversation: a party token clicked again takes their cut-out off the TV',
    ], [
      'All here: the whole party onto the map with one click',
      'A hero goes on the map once; the Party tray shows who is there',
      'Send to table offers "Place the party" when none is on the map',
    ]],
    ['Beta 3.75', [
      'Player phones, a new fight screen: four corners round the stick (End turn, Aim, Cursor, Ping), your conditions under your name, and three tabs at the edge: Character, Party bag and Settings',
      'In a fight the stick steers a see-through ghost of your token along a dotted path on the table; Undo takes a step back, Move walks the token along it. Players pass through players, but can\'t stop on one',
      'Cursor: the stick becomes a touchpad and the ghost finds its own way to the cursor round walls, closed doors and monsters, only through what the table has seen. A tap pins the way',
      'Aim: a line from your token to the cursor on the TV, with its length as the ruler measures',
      'End turn on the phone: tap twice and the turn order moves on. "You\'re next" while the one before you is on turn',
      'No movement limits any more: the phone and the TV count the turn\'s feet against the character\'s speed ("25 / 30 ft"), amber past the speed, red past twice that. No Dash or extra-move buttons, no Movement pace, no rest between steps',
      'The Character tab on the phone: Fight picture switches the token to the character\'s fight picture and back, Turn token gives it a quarter turn, and players set their own conditions. Ending the turn and setting conditions can each be switched off in the Player phones panel',
      'Left-handed phones: the corners and tabs swap sides',
      'Moving by phone: a step into a wall, a door, another token or the map\'s edge makes the token bump into it on the TV and spring back',
      'Settings → Tokens on the table: "Tokens pass through each other" (every token, always) and Diagonals (5-10-5 or every square 5 ft)',
      'A new condition, Rage (D&D and Pathfinder): a pulsing red glow and a band of flickering fire that licks out from under the token\'s rim, sparks; the token turns red',
      'Christmas, reworked as a frosted window: frost with ice flowers grows in from the corners over the table, a warm light behind the glass, then it melts from the middle; a decorated spruce in two corners; Conversation with frost and ice flowers along both sides; the turn order and the round on frosted plates with a sprig and a red bauble',
    ], [
      'Phones in a fight: plan the move with a ghost, then walk it',
      'A touchpad cursor finds the way; Aim, End turn, own conditions',
      'Christmas as a frosted window, and a new Rage condition',
    ]],
    ['Beta 3.74', [
      'Campaign settings → Rules: a campaign plays by D&D 5e (2014, as before), D&D 5e (2024), Pathfinder 2e / Starfinder 2e or Cyberpunk RED. Switching keeps the maps, tokens and placed areas',
      'D&D 5e (2024): the Spells tool lists the SRD 5.2.1 spells, the aura on a token is an Emanation, inspiration is Heroic Inspiration',
      'Pathfinder 2e: the Player Core spells with their ranks, diagonals 5-10-5, Stride three times on the phones, Hero Points, the 32 conditions with values (Frightened 1 …), Gargantuan 6 × 6. The ORC Notice is in About',
      'Cyberpunk RED: a square is 2 m, MOVE and Run on the phones, an Areas tool instead of Spells, SP instead of AC, an exploding d10, 19 conditions with their own markers, and light in metres with phones, headlamps, floodlights and burning barrels. Unofficial content under the Homebrew Content Policy',
      'Cyberpunk RED: netrunning. Right-click → Netrun here… makes a jack-in point with its floors; on the runner\'s turn the TV turns into the NET. On floors 1–4 it is a growing bubble round the runner, the map outside it untouched; from floor 5 it is the whole map. The colour turns from cyan to magenta to red part by part; from floor 7 whole squares glitch away; 10–12 go dark with flowing shapes, and at the bottom huge skulls, error messages and strands of 0s and 1s. Black ICE shatters. The Netrun menu has Meatspace and Netspace (what the table shows), a lift, up to four runners each on a floor of their own, and every floor\'s room folding out beside it: its DV, what a Control Node runs, a file\'s handout, a Black ICE\'s numbers and REZ. Folded, the menu is Meatspace and Netspace alone. A placed area (fire, smoke) is a dashed outline with a small warning sign in the NET. The table\'s music and sounds sink behind a wall as the runner goes deeper, dark techno takes over, and whispers at the bottom',
      'Cyberpunk RED: a Security marker (Camera, Turret, Sensor) on the map wheel. Hidden from the players. A Control Node runs every door, light and camera on the map, or only the ones you pick: once the runner knows that floor, the NET shows a line to each and the camera or turret in red. Closed doors show red, the players\' tokens get a green badge',
      'Cyberpunk RED: going down a floor sends a ring out from the jack-in point and the NET changes behind it, without going dark first. Jack out is a button of its own in the Netrun menu and takes out the picked runner only',
      'Cyberpunk RED: the GM screen\'s accents are cyan and purple instead of orange and green, in the main menu too, as soon as you pick the campaign',
      'The main menu wears the game of the picked campaign: Cyberpunk RED in neon capitals with rain and a scan line, D&D and Pathfinder by torchlight with embers and dust. The colours fade when you switch between campaigns of different games. The motion stops on the maps, when the window is minimised and under Animated assets: Still',
      'Cyberpunk RED on the TV: the round badge, the turn glow, the name tags, the timer and the ruler shine in the NET\'s cyan; table styles keep their own colours. On the players\' phones: a dark blue hologram, cyan light on navy, thin glowing edges and faint scan lines',
      'Cyberpunk RED grenades: Frag, Flashbang (a soft whiteout), Smoke and EMP each have their own look, and each lands with a bang, a flash and a shock ring. An EMP knocks out the lights and neon signs it reaches; they flicker back',
      'Cyberpunk RED: a grenade, an explosive charge or a sonic blast that goes off jolts the TV\'s picture for a moment, little and short; the gas canisters only twitch it. The GM\'s view stays calm',
      'Cyberpunk RED: Autofire, Suppressive fire, Shotgun, Flamethrower, Burning ground, Incendiary, Explosive charge, Tear gas, Poison gas, Acid spill and Sonic blast have looks of their own: a short arrival, then what stays. After a burst a dashed outline shows where it was. Each has a sound of its own and a small picture on its tile in Looks; areas placed before show their new look by themselves',
      'Table styles: six Cyberpunk looks (Neon rain, Glitch, Data stream, Lockdown, Crime scene, Corporate). The Settings button on the map screen opens Campaign settings',
      'Neon sign: paint a glowing tube, Steady or Flickering, that lights the map in its colour. Neon fog, a weather mix: thin fog in which every light glows, with a soft haze, a faint streak below it and a lens flare, up to the next wall. Haze, Streaks and Lens flare each have a slider on its card (Effects → Scene → On this map)',
      'Neon sign: a Text tool. Click the map, type, and the words stand there as neon tubes. Pull one of the four corners to lay the sign on a wall in perspective, drag it to move it, type it again on its card. Flickering drops out whole letters',
      'Crowd: dark silhouettes of people come and go where you paint, Walking or Ink (small groups walking together), make room for tokens and murmur, as loud as you set each crowd. Walking people differ from above: coats that flare, backpacks, bags and cases, tall and short, children, and umbrellas, many more when it rains on the map',
      'Condition markers redrawn: each a small drawing over the token with its own motion (a blindfold, chains, ice, stars …). Charmed is a light pink wash, no longer a pink token',
      'Draw: 48 futuristic floors, twelve sci-fi wall kits, and four fences seen from above (chain-link, palisade, razor wire, spiked palisade). The screen no longer drags behind the mouse when zoomed in',
      'Draw: Wet floor, a tile beside Water. The water stands in the joints between the tiles and floods a few of them; Amount sets how much. Lights mirror in it. Four presets (Damp, Puddles, Flooded, Mirror) and four sliders: Water, Reflection, Glow and Drops. The small arrow beside each opens its details: Ripples under Water; Transparency and what it mirrors (the map, only the lights, or a colour) under Reflection',
      'Wet floor: a fifth preset, Asphalt: a black, damp street where every light glitters in the grain of the ground. Its details: Damp film under Water, Dark ground under Reflection; under Glow, Moving bands, Grain, Broken, Streak length and width, and which way the mirror runs (Down, Both ways or Round); under Drops, Drop size and Drop strength',
      'Wet floor can be painted on picture maps too (Effects → Paint, beside Water): the water follows the map\'s grid, in its lines and some of its squares, as on a drawn floor; under Water, Layout: Puddles for caves and earth. The lights mirror in it',
      'Rain starts at 50 % opacity (Thunderstorm keeps its full rain; maps you have keep theirs). Wet floor: the bands in the lights\' mirror are a bit wavy, not dead straight',
      'Wet floor has Drops of its own, whatever the weather: from a few spots that drip again and again (a leaking pipe, a cave) up to heavy rain. Moving bands sets how strongly the bright bands travel down each light\'s mirror, at Ripple speed',
      'Wet floor mirrors the map\'s own lights: the bright, colourful spots of a map picture (a neon sign, a lamp, a lit doorway) stand in the water in their colours, with no light placed. With Reflects Map and Lights; under Asphalt they glitter in the grain',
      'Many lights on a wet street no longer drop frames, with Neon fog on too: a street with 39 lights runs twice as smoothly',
      'Wet floor: keep a look of your own. "+" under the presets saves the card\'s settings under a name, for any map; right-click it to rename or delete it',
      'A text file (.md or .txt) can be a handout: on the TV as a hologram, or on a datapad: upright, wide or a scavenger\'s nomad pad with a green terminal. Pick the look under the small TV in Handouts. Long texts turn pages with the arrows or the arrow keys. On the phones the Party bag shows the text itself, never the file\'s name',
      'Windows get a lit sill inside and a lip outside. The party marker has a sheet like a token\'s; the Party panel is shorter. A drag shuts a token\'s sheet',
      'Ember glow, Shimmer, Pulse, Ripple and Water work on a turned map picture and with the map\'s colours, and come back by themselves if the graphics card drops them',
      'Cyberpunk RED security on the map (right-click → Security): cameras, turrets, laser grids, motion sensors, mines, tripwires, cover with its hit points (concrete, steel, glass, wood …) and three drone tokens, and 18 vehicles seen from above (cars, a nomad pickup, a van, a motorcycle, an armoured transport, a landed AV, and wrecks: burned out, crashed, flipped, shot up). Hidden from the players until you reveal them; cones stop at walls; a click opens a sheet like a token\'s: on, off, hacked or broken, HP, Fire',
      'Cyberpunk RED: the Areas tool is now Tactical, right below Tokens (it moved there under every game). Chips on top: Areas, Devices, Traps, Cover, Vehicles, Drones and NET. Pick a piece\'s picture and click the map, as often as you like; the search finds pieces across all of them. Right-click → Netrun here… and Security still work',
      'Traffic: paint a road and cars from the vehicle pictures drive along it, one way or both ways. A token on the road stops them and they queue behind it; at night they drive with head and tail lights; the engines hum. Settings for Speed, Size, Headlights, Lens flare, how dark the cars are, and whether tokens stop them. The cars fade in and out at the ends of the road; at night the headlights throw a soft pool of light just ahead',
      'Neon sign: a Flickering sign has a Flicker slider, from rare to nearly constant, and What flickers: the Whole sign or its Parts, each tube or letter on its own. Never more than three flashes a second',
      'Tactical: a click places the piece in hand every time, one after another (drones too, and on top of a piece already there). The preview shows the piece as it will lie, with its cone or both laser posts; Ctrl + wheel turns it (Shift: 5°) and the next one keeps that angle. With Select, Ctrl + wheel turns a placed piece',
      'Grid → One square: as the game counts it (2 m in Cyberpunk RED, 5 ft in D&D and Pathfinder) or set for a map painted for another (1.5 m, 3 m …). Security pieces, vehicles, Traffic and Crowd are drawn at their real size by it. Small devices and traps never get smaller than a third of a square and have a blinking lamp',
      'Shadows: security pieces, cover and Traffic\'s cars cast a soft shadow from their outline, the light from the top left; Crowd\'s shadows fall the same way. A see-through token no longer shows a square in a wet floor\'s mirror',
      'Traffic: the cars steer smoothly through bends',
      'Netspace: the wet floor\'s mirror and Neon fog, camera cones, lamps and car lights step aside in the NET like the light',
      'Crowd: in the rain the umbrellas come out again (Rain at 50 % opacity counted as half rain)',
      'Effects → Scene is shorter: On this map shows every effect, weather layer and the lights as tiles; a click opens its settings beside the panel, the eye hides it, Add puts in a weather layer. The weather shows your game\'s presets first, the others and your own mixes under More; Save mix and Indoors sit in its heading, Changes come in is a small dropdown at the foot',
      'Effects → Elements: All, Elements, Nature, Life and Magic',
      'Wet floor: Wobble under Reflection makes the mirrored lights and map colours ripple in waves and soft rings, while the floor seen through the water stays sharp. Ripples stay as they were',
      'Vehicles are drawn 1.3 times their real length, as battle maps draw them: a car is about 3 squares at 2 m a square. Traffic\'s cars, lanes and gaps grow with them',
      'Effects → Scene: On this map is now a small panel beside the Scene, Lights and Elements tabs, its tiles two in a row; a weather tile\'s settings open next to it. ‹ slides it away to a narrow tab with the count, a click on the tab brings it back, and it stays the way you left it',
      'Wet floor: its reflection no longer lies over cars and pieces placed from Tactical, over Traffic\'s cars driving through it or over Crowd\'s people walking in it',
      'Wet floor: Wobble has its own Speed (0.2× to 3×), shown under Wobble while it wobbles; it no longer speeds up with the Ripples',
      'The right-click wheel is a ring: each slice takes the mouse over its whole width, and a slice with more unfolds a second ring beside it while the first stays',
      'Right-click on the map: Reveal (or Cover, where the fog is already open) the room or area, Cast spell (Area in Cyberpunk RED), Ping, Ruler, Place and Light. Ruler measures from that spot to wherever you click next (Esc drops it). Place holds the Ready list and the Library; in Cyberpunk RED also Security and Netrun here…',
      'A token\'s sheet has an eye at the end of its name line: one click hides the token from the players or shows it again (H still does it)',
      'The screens, the phones and About say GM instead of DM; the Diagonals tips no longer name rule books',
      'Traffic: the red Car no longer drives backwards',
      'Drop (Effects → Nature): paint where the ground falls away and the map is seen from high above, on picture maps and drawn maps. Walls go down from the roofs to the map far below, darker and hazier the deeper; fog drifts below. Its card: Height (1 to 40 storeys); Edge (Building with storeys and windows, Wall with arrow slits, Cliff with ledges, Plain); Made of: any tile, the walls, every floor and your own tiles, at the tile\'s own size (water and lava fall down); Below; Fog',
      'Draw: walls, rock, cliffs, wall lines and pillars can be Made of any tile too: every floor and your own tiles, in the list\'s folders Walls, Floors and Your tiles (lava rock, a wall of grass, a pool\'s rim of water)',
      'Ground, for drawn maps (Draw → Ground): what lies around the drawing, a Draw tile or a map picture, repeated, with a Size. It shows wherever the drawing has no floor, on both screens; with Drop it lies far below (Below: Ground)',
      'Drop: walls with depth. Buildings differ from one to the next, with cornices, setbacks, windows, balconies and fire escapes; metal and neon tiles give a cyberpunk street with neon signs, old stone and brick an old town. Cliffs bulge, overhang and have ledges. The sun casts shadows, set on the Drop card (Light from) or by Draw\'s Sun. At Dusk and Night the windows and neon signs light up',
      'Drop: Below is a row of pictures: Map, Ground, Dark, Streets, Sea, Lava, Clouds, Void. The new ones move. Streets run straight along the grid through the gaps you painted, as a city\'s do, at least 14 squares apart: one or two lanes each way (a one-way street where it is narrow), the rest pavement, and where streets meet a crossing with zebra stripes and lights. Opposite streets get green together, cars turn left only where no oncoming traffic crosses, and a car that has waited long is let in first, so the traffic does not jam. Cars drive on the right, stop at red, turn and drive off past the map\'s edge; by day with shadows, at night with headlights, tail lights, street lamps and shop windows. With metal and neon walls the city turns neon at night, and flying cars pass between the fog. Sea: waves roll in, foam at the foot of the cliffs. Lava: crust drifting on the glow, lighting the walls from below. Clouds drift far below. Void: stars and slow nebulae. Each has its own slider: Traffic, Waves, Heat, Wind',
      'Drop: the fog\'s details under its arrow: Colour (Auto, Mist, Smog, Toxic, Ember, Neon), Depth, Layers (1 to 3, each drifting its own way) and Drift. Toxic, Ember and Neon fog glow at night, and so does any fog over lava or a neon city. The gulls are gone (Circling birds are in Life)',
      'Ground: Scene. The same moving scenes round a drawing: Streets (a city of blocks and streets round what is drawn, with its traffic, neon at night), Sea (surf at the map\'s edge), Lava, Clouds (the map\'s shadow on them), Void. Each with its slider',
      'Table styles reworked: Smoke and Purple smoke close in slow swirls (Purple smoke in its own colours, with motes of light) and stay low round the portraits in Conversation. Meadow and Autumn close as a whole field with flowers or fallen leaves; the Jungle with lianas and shade, without seams. Stone, Ice and Sand show the turn order and the round on a dark plate in a frame, easy to read. Ink\'s Conversation band shows on dark maps; Winter\'s and Christmas\'s snow bank is soft snow, no longer blue waves',
      'Draw: Ground is a tab of its own above Terrain. Nine pictures on top say what lies around the drawing and far below a Drop painted on it: Drawing, Dark, Tile, Picture, Streets, Sea, Lava, Clouds, Void. Under them the picked one\'s own settings (the tile and its Size, the picture, Traffic, Waves, Heat or Wind). Ground has left Draw\'s Map settings',
      'Ground: Undo after setting the Ground now takes it back (with Drop\'s Below, when it changed with it)',
      'Drop and Rise: with the Edge Cliff, a painted area\'s rim is uneven like rock: straight runs that step in and out with hard corners, and a few rounded ones. It stays close to the line you painted (about half a square at the most), so the cliff has the shape you drew; a thin strip is never cut through, and two painted apart stay apart. Cliff walls no longer glitter where the rim winds',
      'Weather: rain, hail, snow, ash, leaves and petals now fall down into the table instead of flying across it, as if you looked down from above its middle: high up they are bigger and further out, then they come down toward the middle. Rain splashes where its drops land (with Splashes on), hail bounces, snow and ash lie a moment and melt, leaves lie a while and cast shadows as they fall; the wind and gusts carry what is still in the air',
      'Weather: Fog banks and Cloud shadows have real shapes now: fog lies in banks and wisps at three heights, the higher ones drifting faster, and cloud shadows are ragged clouds with sky between them, in two layers that change their shapes as they pass',
      'Ground scenes: under the scene\'s slider, Time (Auto follows the map\'s light; or Day, Dusk, Night whatever it is), Brightness (darker or lighter, the lights stay bright) and for Streets Night (Neon, or Town with warm lamps and shop windows; Neon by itself in a Cyberpunk RED game). The same in Map settings and in Draw → Ground. Street paint is not so bright at night any more',
      'Streets ground: People (a slider under Traffic, 40 % by itself). The Crowd effect\'s walkers on the pavements: they turn the corners, wait at the kerb and cross at the zebras on their walk light, cars wait for anyone still on the zebra; long shadows by day, dark figures in the lamplight at night. They walk off past the map\'s edge and others come in',
      'Rise (Effects → Nature, beside Drop): paint where the ground stands up, for plateaus, cliffs and hills, on picture maps and drawn maps. Each painted area has its own Height (5 to 50 ft) and walls (Building, Wall, Cliff, Plain, Made of any tile, or Slope, a bank of the map\'s own ground), the Sun as Drop\'s, and casts a shadow on the ground and on lower rises. Seen from above the middle of the TV, as Drop: the ground stays on its squares, each rise\'s top stands up toward you with its walls in view, and moves as the TV is moved or zoomed',
      'Drop and Rise together: on one map, a picture or a drawing, the ground falls away where Drop says and stands up where Rise says. A rise at a drop\'s edge has its walls on down into it',
      'Drop and Rise run smoother. Moving or zooming the TV keeps the full look on both screens (before, a simpler look showed until the view came to rest); painting a cliff is several times quicker; and a Rise, or a Drop without fog, a scene below or falling water, costs the graphics card nothing while nothing changes',
      'The Sea (Drop → Below, and as the Ground) is new: foam as lace, thick where the swell meets rock and torn into threads further out, riding the waves back and forth; two swells with short waves on them, in groups; teal shallows with dark rock under them; whitecaps trailing behind the crests that break when Waves is high; the sun in glints. The rings round a rock and the white sheets are gone',
      'Drop and Rise: more shade where things meet, so heights read as heights. The ground is dark at a wall\'s foot, in a soft band that reaches further the higher the wall; walls darken toward their foot and under their top\'s edge; a Drop\'s rim and a slope\'s bank shade toward their edges; a rise\'s top has an edge that catches the sun on one side and is dark on the other, so it stands out on a dark floor too',
      'Rise on a drawn map: a rise\'s top is as sharp as the ground beside it. It was drawn from the drawing\'s coarse picture, enlarged, and looked blurred; now it takes the drawing\'s sharp tiles',
      'Painting a Rise or a Drop no longer stutters: while you paint, a tint shows where you drew, and when you let go the cliffs are drawn in one go, on both screens. When that takes more than a moment the running maid says "Drawing cliffs". A box or a round keeps its outline until its cliff is there; Erase on a map with cliffs works the same way',
      'Drop and Rise while the view moves: walls no longer come in parts with streaks at the screen\'s edge, and no longer jump into place a moment later. Every frame of a move now has a drawing of its own view, as sharp as at rest where the graphics card draws it in time (it is timed by the card\'s own clock, for each screen\'s frame rate), softer only where the card needs it, and sharp again as soon as the view stands still',
      'Drop and Rise: a Building\'s walls can be made of Cyber fronts (Made of → All tiles → Buildings). Each building takes one of six painted fronts: decks of a megastructure, a concrete bunker, a dark tower with red windows, a wall of pipes and lamps, and two housing fronts with balconies, each building in a tint of its own. At night their screens, neon, lamps and lit windows shine in their own colours, and some windows of the housing fronts are lit, others in every building. With any other Edge the walls are made of one of the fronts as a plain tile',
      'Drop and Rise have Shape beside Round: click the corners of a building, a pit or a plateau one by one, then the first again (or Enter, a double click, a right-click) to close it. Backspace takes the last corner back, Esc lets it go; Alt at the first corner erases',
      'Ctrl + wheel turns a light with a holder (a strip light, a lamp): the one under the pointer, the one picked, or the next one before it is placed (Effects → Lights and Draw\'s Light). Shift turns it in small steps. A wall light still sits as its wall says',
      'Drop, Below Map: Alive. The map far below comes to life: its own lights breathe, windows go on and off, neon buzzes and drops out, signs pulse, a red blinker here and there; warm air ripples over it, it is a little soft the deeper it lies, and at night the lights glow. Each copy round the map lives its own way. Life: how much',
      'Alive: lights on the move. Small craft fly in streams between the roofs and the bottom, the way each street runs, white lights ahead and red behind; cars run on the picture\'s long lit streets; one or two big AVs cross the gaps; at night searchlights sweep up out of the depth. Under Life\'s arrow: Traffic, Speed, Flicker, Glow, Haze, Blur, Beams (Traffic goes down to a few craft: 50 % is a light stream, below it fewer, down to none)',
      'Weather over Drop and Rise lands where the ground is: rain, hail, snow, ash, leaves and petals fall on into a pit and lie or splash at its bottom, land on a rise\'s top, and what a wall or a rise hides is not drawn. Seen from the TV\'s middle on both screens',
      'The Grid panel, new, as you work: Fit, on top beside the panel, sets a new map\'s grid up: drag across the squares printed on the map (again as often as you like), then Squares 1 inch; the kind, One square, size, tilt and shifts are there too, Opacity, and the Look: a card beside the panel with eight looks (Lines, Dashes, Dots, Crosses, Shadow, Every 5th, Hand drawn, Neon), an Auto colour that reads on light and dark ground, the line width, over or under the assets. Brush (Softness for a soft edge), Box, Shape, Room below it paint the grid off where you erase and on where you paint (Alt does the other); Erase all, then Paint, for a grid only where you want it. By itself keeps it off trees, painted Roofs and Drop pits. Your screen shows the grid as the TV does. A new map\'s grid is white Shadow lines, 1.5 px wide; maps from before keep their plain lines',
      'A fight picture for each player token: on the character card the Map token has two looks, Normal and Fight. From Start fight until the fight is over, the tokens on that map turn over like a coin to their fight picture, on the GM screen and the TV, and turn back at the end. A player token\'s sheet has Normal and Fight to switch it by hand (a rage before initiative, a fight without the turn order); Start fight and the fight\'s end set them all again. The map keeps the normal picture; a player without a fight picture stays as they are',
    ], [
      'Play D&D 2024, Pathfinder 2e or Cyberpunk RED',
      'Netrunning, grenades and neon for Cyberpunk RED',
      'Drop and Rise: pits, cliffs and cities far below',
    ]],
    ['Beta 3.73', [
      'The installer is now built in the open: the public repository builds it from the tagged code with its own GitHub Actions, so the build log is public and every download carries a provenance statement signed by GitHub. Check one with gh attestation verify Tablescape-Setup-3.73.0.exe -R glinnbo/tablescape',
      'Nothing changes in the app itself; the update arrives as before',
    ], [
      'The installer is built in public, from the code you can read',
      'Each download carries a provenance statement signed by GitHub',
    ]],
    ['Beta 3.72', [
      'Record a loop: the TV box has Record (10, 20 or 30 s). What the TV shows becomes an MP4 that loops without a jump, in Videos\Tablescape, named after the map. For a wallpaper, a stream, anywhere else',
      'It records two seconds more and blends its end into its start, so the last picture flows into the first. A map change, a blackout or the table closing stops it and keeps nothing',
      'The graphics card encodes it where there is one',
    ], [
      'Record a loop of the TV: an MP4 that loops without a jump',
      'It lands in Videos\Tablescape, named after the map',
    ]],
    ['Beta 3.71', [
      'Handouts: one window instead of three. On top the small TV to lay handouts out on, under it your handouts in four groups at the window\'s side: Ready, Party bag, Shown today and All',
      'The Party bag: the handouts the party has, kept for the whole campaign. Players see it on their phones: the party\'s things on every phone, a character\'s own only on that player\'s phone',
      'A click on a handout always shows it alone; + adds it to what lies on the table. A handout stays unseen until its fire starts',
      'Conversation: the groups stand at the window\'s side, as in Handouts: Ready, Spoke today and All',
      'A map change closes, loads and then opens on a finished map, in every style, without a pause before it opens',
      'Stone and Ice break along a new crack every time; Ink sweeps in with a brush\'s ragged front; Sand shows its dunes, Winter its frost; Rockfall brings boulders down all over the table',
      'Deep dungeon, Conversation: thin chains run across the whole screen',
      'A new Tablescape starts with Embers for map changes, the turn order and the round, and Dirty parchment for Conversation (yours stays as you set it)',
      'The hotbar can be fixed in the bottom strip, left or right of the maps: right-click its grip, or drag it onto the strip',
      'Effects → Select: Shift-click picks several lights or effects, Shift and a box picks the lights in it. Change, move, hide or remove them all at once',
      'Overlapping lights are worked out by the graphics card: lighter on maps with many lights',
      'A big drawn map takes less memory: each screen loads only the sharp tiles near what it shows, and Draw lets go of what it keeps a minute after you leave the drawn maps',
      'About 90 fixes from a bug hunt, among them: quitting no longer loses changes when saving fails; a map whose file is missing stays in the campaign; a trigger or snapshot runs once on a double-click; Previous takes the round back too; a token standing on a wall sees the side it came from; a Party light put out closes the fog; spells keep their fine detail for hours; Spotify stays linked after the laptop sleeps; Govee lamps come back after a Wi-Fi drop; you are told when a character moves to another phone',
    ], [
      'Handouts in one window, with the Party bag on the phones',
      'Map changes open on a finished map',
      'Pick several lights on the map and change them at once',
    ]],
    ['Beta 3.70', [
      'Pulse, Ripple and Shimmer also light up white and pale crystals in the map picture, not only bright colours. On a picture map they lit almost nothing unless a spot was pure white',
      'A floor that is pale all over, and its edge, stays as it is; plain stone floors look as before',
    ], [
      'Pulse, Ripple and Shimmer light up white crystals too',
      'Plain stone floors stay as they were',
    ]],
    ['Beta 3.69', [
      'Spells on the TV are drawn by the graphics card whenever they are on your screen. On a laptop the TV could fall back to the old drawing, because it was timed while it painted the table',
      'Export: a second bar under the ring shows what has really reached the drive. On a USB stick the dialog no longer stands still at the end for a minute',
      'Export: the dialog always shows the file being packed, says "Writing to the drive" at the end, and Cancel works up to the last step',
    ], [
      'Spells look the same on the TV as on your screen',
      'Exports show what has reached the drive',
    ]],
    ['Beta 3.68', [
      'Triggers (Toolbox): one click runs a list of steps: a conversation, handouts, a snapshot, the time of day, the weather, a screen effect, a group of lights, doors, hidden tokens, a fight, a countdown. A trigger can stand on the map as a mark only you see, and on the Hotbar. A second click takes back what it did; its mark is lit meanwhile',
      'Find or do anything: the Command search is always at the top of your screen (Ctrl K). It finds single settings too',
      'Click a token: its sheet slides out beside it, with More for the rest',
      'Screen effects and the Soundboard are pads. The screen effects are redone with real textures',
      'New sounds: twelve sound effects for the screen effects and the Soundboard, and the demo\'s music, were made with Suno; fifteen spells and nine screen effects got new sounds of their own',
      'Draw: fifteen more walls to build with (fieldstone, brick, sandstone, marble, mossy ruin, rune stone, dwarven, obsidian, wood, timber frame, palisade, iron, ice, crystal, bone). Rock and cliffs can be made of them too',
      'Draw: the Brush has an Edge slider, from smooth to jagged as a cave\'s wall. A pillar\'s size goes in half squares. Made of and Floor show the four used last and a "+" for all of them',
      'Fog of war on a drawn map: the party sees the rock (or the wall\'s top) behind the walls it can see. Draw → Map settings → Rock in sight sets how deep, or turns it off',
      'Draw is much faster: a room at the edge of a big drawing no longer makes the whole picture again, the picture waits until your hand rests, more things on a map no longer slow every edit, and grass and water no longer stutter at every edit',
      'A drawn map can be 300 × 300 squares at most; a faint frame shows how far it may reach',
      'Dragging, turning and sizing assets, lights, effects and spell areas is much lighter on big maps, and editing another map than the one on the table no longer slows the table',
      'Layers: sections fold, and two or more of a kind are one row. Open it and change the colour, reach or brightness of all of them at once',
      'Effects: Rapids, Circling birds and Webs are new, with Size of the animals. Effects → Lights shows where the next light goes; a light on a wall lights only its own side',
      'What moves keeps moving right: dust devils, tumbleweeds, birds, butterflies, bats, drifting sand and webs no longer jump when you change the wind, Size or Speed; leaves no longer flicker while the wind turns; water, lava and grass keep their fine movement however long a map is on the table',
      'Grass: Length, Thickness and Colour variety go twice as far',
      'Clicks on the map do one thing: closing a menu no longer paints fog, casts or moves the party; a click on a token is not a move; right-click keeps your tool. Esc puts back what you are dragging',
      'Panels no longer open on top of each other; toasts wait under the mouse and keep their Undo; menus take the arrow keys; a slider\'s number can be typed',
      'Easier to read and to hit: no text under 11 px, bigger small buttons, and you see which panels are open. Corners are sharp (Tablescape settings → This screen → Corners: Sharp or Round)',
      'Library: right-click a file to rename it, move it or delete it; the search finds two letters and numbers; "Add from PC" asks what the files are; copying big files no longer freezes the window',
      'Phones keep their character after a restart, show "Reconnecting …" within seconds, and can be renamed or forgotten; the phone\'s Back button closes what is open',
      'Select: drag the map to move your view; arrow keys nudge the picked token; a dragged token shows where it lands and how far. Ctrl Z, Backspace and Delete take back the last corner of a half-drawn area, line of walls or shape',
      'Conversation: a portrait can sink below its band and grow to 500 %. The demo campaign has new maps, music and a drawn map',
      'A graphics card that was busy when the table opened is no longer taken for too slow for the spells: it is timed again',
    ], [
      'Triggers: one click runs a scene, a second takes it back',
      'Caves: jagged edges, fifteen new walls, rock seen under the fog',
      'Much faster drawing and dragging on big maps',
    ]],
    ['Beta 3.67', [
      'Right-click a token: Conditions and Turn order. Poisoned, Prone, Stunned and the rest show as small animations on the token, on the TV too (bubbles, stars, lying down …). They stay on the token, in a fight or not; Campaign settings → Tokens on the table can turn them off',
      'Every right-click wheel has six slots: the five that matter for what you clicked, and More … with the rest (Rename, size, light …)',
      'The GM screen no longer stalls while effects play: painted effects, explored ground and colours make no new pictures every frame',
      'Phones: Gamemaster remote and Player phones are two panels. The join card is dark with an orange glow, shows no address and can carry a message (the Wi-Fi name, say); Join code can go on the hotbar. The party screen is gone',
      'A player\'s speed is on their character card (30 ft without one). Start the fight asks whether to roll the enemies that have no number yet',
      'One Ready list per chapter, with the same tick in Tokens, Conversation, Handouts and the Library',
      'A row under the table preview says what sounds on the table; its ✕ stops a map\'s own sound. The Soundboard follows its folder by itself',
      'Snapshots get names that say what the map shows; a new campaign\'s hotbar comes filled; Guide → Keys prints a cheat sheet; a map\'s thumbnail menu has Replace the picture',
      'Tablescape settings → Performance: one Quality choice (Best, Balanced, Light); the single settings are under Advanced',
      'More things have Undo: removing weather, a lamp scene, a spread, a turn-order column, a phone that was forgotten. Undo in a message undoes the map it was done on',
      'Saving: a campaign whose changes can\'t be saved stays open (quitting asks first); backups are kept for about three months; the turn order is kept with the campaign; Recently deleted moved to Campaigns/.trash',
      'Phones: a handout taken back closes and can\'t be fetched again; a double tap runs once; on bad Wi-Fi a phone says so after a few seconds',
      'Speed sliders, the geyser and windmills in Time Stop no longer jump; a light a token carries shows its marker on the token\'s rim',
      'Token Bigger and Smaller step through the D&D sizes and stay on the grid; Esc goes back to Select',
      'Help and messages use today\'s names (Tablescape settings, Campaign settings); explanation lines in panels became tips',
      'What\'s new shows each version\'s highlights first; after an update they show once',
    ], [
      'Conditions on tokens: bubbles, stars and more',
      'Right-click wheels: the five that matter, the rest under More',
      'A smooth GM screen, and nothing lost when a save fails',
    ]],
    ['Beta 3.66', [
      'Effects has a Select tool, first among the side tools of Elements and Lights. Only with it do painted areas show their outline and placed effects their marker, and a click picks one. With any other tool a click or a drag always places or paints. Outlines also stay in place when the map is zoomed',
      'Scene: one Wind slider. Follow the weather, the direction, Storm, Lean, Branches and Leaves are under Advanced wind',
      'New in Animals: Bats, painted over an area, fly in calm wide bends. The old Bats is called Bat stream (a stream first, Flutter round a spot second)',
      'Circling birds fly high and wide now, each at its own height, gliding, with a soft shadow far below',
      'What turns, turns smoothly now: a whirlpool, a dust devil, Turning parts and a windmill stood still for some seconds and then jumped most of a turn. The whirlpool is one steady spiral, the dust devil soft',
      'Fish, eels and critters slow down and come round in a bend instead of flipping at the end of their way; an eel is one body again',
    ]],
    ['Beta 3.65', [
      'Effects → Elements → Water is now drawn by the graphics card and moves the map itself: a pond in the map picture ripples, a plain floor becomes a dark pool with a bright shore. Painted water on your maps changes its look. It lies under placed assets. Video maps, and PCs without a graphics card, keep the water as it was',
      'Its settings are Transparency and Speed, for all the water of a map; each area keeps its own colour. A whirlpool with Swirl the water turns this water too',
      'New in Elements: Ember glow (Fire) makes lava and fire in the map picture glow and throw embers; Shimmer, Pulse and Ripple (Magic) make crystals, runes and other bright colours shine. They light up what is in the picture and show nothing on a plain floor',
      'Draw → Style shows the same pictures for these effects, and Lava is called Ember glow there too',
    ]],
    ['Beta 3.64', [
      'Effects → Elements: painted areas show a thin outline, and with Box or Round in hand a click inside an area picks it (a drag still draws). Where areas overlap, a second click takes the one under it',
      'The picture on top of Elements plays the effect in hand, or the one under the pointer',
      'Lights has a fourth kind, Daylight: Window light and Light shaft moved there from Elements',
    ]],
    ['Beta 3.63', [
      'Animals: a Birds weather layer (small birds, crows, gulls, doves, geese or bats cross now and then), Circling birds (vultures, an eagle, gulls, crows) and the moment Birds take flight. They fly above the trees, under the fog',
      'Animals: Bats (fluttering, or a stream pouring out of a cave now and then), Insects (butterflies, bees, dragonflies, moths, flies), the moment Bat swarm, and Scene → Time of day → More → Moths round the lights',
      'Animals: paint Fish where the water is (small fish, koi, trout, eels, a big shadow in the sea). Critters scurry in an area or run along a thin stroke (rats, mice, roaches, spiders, lizards)',
      'Nature: Drifting sand, a Dust devil, Tumbleweeds (a weather layer) that roll with the wind, and Turning parts: draw a round over windmill sails or a gear and the map turns there (a windmill follows the wind)',
    ]],
    ['Beta 3.62', [
      'Water: Rapids, a Whirlpool (Whirlpool or Maelstrom, either way round; it can swirl the map\'s own water), a Bubbling pool (mud, bog, hot spring, tar) and a Geyser that erupts now and then',
    ]],
    ['Beta 3.61', [
      'Eight more panels are built like Effects and Draw: tools and groups stand at the panel\'s side, a banner shows what is in hand, the rare settings fold away, and every panel fits the screen. Saved maps stay as they are',
      'Spells: the six shapes by name at the side, a banner with the spell in hand, every look with its name. What you set once (the screen effect, the squares, counting rounds, the sounds) is on the card "When it is cast". Clear is in the foot',
      'Assets: Library and Living at the side, Stamp and Scatter beside them. The look of the next one is the card "Look"; a picked asset turns the panel into its card. The wind box is gone from here: the wind is in Effects → Scene',
      'Map: a banner with the map and its size on the table, the six colour looks as pictures of your own map. The colour sliders and the turning are folded; Original (hold) and Reset are in the foot',
      'Walls and doors: Walls, Room, Door, Edit and Erase at the side, the kind as tiles, Load and Remove all in the foot. Fog of war: Brush, Box and Room at the side, Reveal and Cover as two tiles, Marked areas folded until there are some',
      'Grid: Show, the kind and the cell size on top, with "Match the print" and "Squares 1 inch" side by side; tilt and shift are under "Nudge it", colour and opacity under "Look"',
      'Ambience: one screen instead of three tabs. Chapter, This map and Fight are three cards; the one that sounds on the table says Playing. Mute all is in the foot, and "Start with Initiative" is a switch right there',
      'Tokens: Ready, Party, Recent and Starred at the side; the panel opens on the first that has tokens. A banner shows the token in hand, the sizes have their names, and List … is called All tokens (your folders are there)',
    ]],
    ['Beta 3.60', [
      'Effects is sorted anew, in three groups at its side (as in Draw): Scene, Lights, Elements',
      'Scene: the whole map on one screen: time of day, darkness, the weather mixes, Lightning, the wind. The rare settings are folded under More and Fine-tune the weather, where "Add a layer" replaces the single-layer tiles. Indoors is the Roof of before',
      'Elements: every effect as a picture tile, sorted by family (Water, Fire, Nature, Magic, Battle); the chips narrow them. The effect knows whether it is clicked or painted: Box, Round, Brush and Erase come out at the side only for painted ones',
      'Each effect remembers its own colour and size. Painting in another colour starts a new area by itself ("Start a new area" is gone). A click beside a picked effect lets go of it and places nothing',
      'A picked effect: the panel becomes its card, with hide, copy and remove. Strength, Amount and Speed are behind its settings button',
    ]],
    ['Beta 3.59', [
      'Conversation: the sliders under the small TV are smooth: the small TV follows at once, the TV once you let go',
      'Conversation: new Height and Size sliders for the picked portrait, beside Blood and Shade; Blood is free from 0 to 100 %, and the notch names and percentages are gone',
      'Conversation: Library is as tall as the chips beside it',
    ]],
    ['Beta 3.58', [
      'Effects → Paint → Grass: living blades on every map, picture maps too. They wave in the map\'s wind, in the colour of the map under them or one you pick (without a graphics card: the waves of light as before)',
      'Grass has one card per map, in Paint and in Draw: Amount, Length, the new Thickness (50 to 300 %), Between gusts, Colour variety, Grows on',
    ]],
    ['Beta 3.57', [
      'Marks (X): pins, crosses, numbers, labels and counters in one tool. A pin or number can say something ("Old well", "3 · Trap"), shown under it on the TV too',
      'Marks: On the table or Only me for every mark; J starts a note only you see. One list of everything on the map, with an eye and a bin, and one Clear with Undo',
      'A label hidden from the table becomes a note, and a note can go on the table as a label (the eye in Marks)',
      'Draw (chalk, pen, eraser) is now called Sketch; Text moved to Marks. The rail calls the Party marker Party again',
    ]],
    ['Beta 3.56', [
      'Conversation: the small TV turns green while a conversation runs, with End in its corner; the count under it is gone',
      'Conversation: the party\'s tokens sit on the small TV\'s edge: a click brings in their cut-out; a greyed one has none yet (set it on the character card)',
      'Conversation: under the small TV, for the picked portrait: Take out, Mirror, Hidden, and two small upright sliders: Blood in four steps (Clean, Light, Heavy, Soaked) and Shade up to 100 %, where the head is black',
      'Conversation: Ctrl + wheel on the small TV sizes the picked portrait; the TV follows once the wheel rests',
      'Conversation: the portraits in one row that scrolls sideways (the wheel too); chips pick Ready, All or one of your Portraits folders; Library beside them has them all',
    ]],
    ['Beta 3.55', [
      'Conversation: the small TV now draws only the map (blurred), the bands and the portraits with their looks: no effects, and it no longer costs the TV pictures',
      'Conversation: sizing and moving portraits happen on the small TV first; when you let go the TV glides there',
      'Conversation: the window\'s corner sizes it; the small TV grows with it, the portraits below keep their size',
      'Conversation: portraits may be as big as you like (up to 400 %), run off the top and the sides, and overlap the far side; never below their band. Five can stand there now',
      'Conversation: no right-click any more: the eye on a portrait brings it in Hidden, and on the TV a big ✕ on its picture takes it off',
    ]],
    ['Beta 3.54', [
      'A light is one thing now: a wall torch, a lamp post or a cooking fire moves, hides and goes away together with its holder. Removing its flame in Effects no longer leaves the empty holder behind; maps from before are put right when they open',
      'One Light panel, the same in Effects → Light → Light sources and in Draw → Structure → Light: Holder (the six lights with what holds them), Flame (Torch, Campfire, Candles, for a torch painted on the map) or Just light (which a token can carry). Then Lit or Unlit, the colour, the reach, and under More how it lives',
      'Click a light to pick it, in Draw and in Effects: the same rows change it, drag moves it, Delete removes it. Torch, Campfire and Candles moved from Effects → Place to Light sources → Flame',
      'Lit and hidden are two things: a light put out still shows its holder, a hidden light is gone from the TV. Layers lists every light once under Lights, with a bulb to light it or put it out',
      'Only the Select tool asks before a light is lit or put out, now for every light; a fog stroke or a spell that starts on a torch does its own job',
      'On a drawn map a wall light goes with its wall: cut a room back and the torches on the wall that went go too (Undo brings both back)',
    ]],
    ['Beta 3.53', [
      'Cartographer: a route\'s name moves to where it covers no place on its road; drag it along the road to put it elsewhere',
      'Cartographer: How far from here (right-click, or M) measures in days of travel and keeps nothing; − and + under Travelled walk the party on a day at a time',
      'Cartographer: the Move tool lists the places and routes of the map; a click shows one in the middle, the TV button makes the TV look there',
      'Cartographer: a picked place shows Leads to and its note first, its look folded; a place that leads to another map wears a small door on your screen; off the TV it opens without asking',
      'Cartographer: keys V P R D T E for the tools, drag assets from the library onto the map, Undo after removing something; without a map the window only offers Add a map',
    ]],
    ['Beta 3.52', [
      'Clearer labels: Layers has + Token, + Effect and Ambience …; Walls has a labelled Remove all walls; the Tokens row is called Name tags; Spells names the picked look',
      'One name each: the Cartographer is called Cartographer everywhere (no more Map table or Atlas), and the Map and Grid panels both say Make grid squares 1 inch',
      'Grid: Match the map\'s printed grid and Make grid squares 1 inch now sit at the top of the panel',
      'Options → TV: Video on the TV is under Advanced, as Best picture, Smoothest or Safest; the Blackout switch is gone from there (B and the preview still have it)',
      'The rail calls the Party marker Marker',
    ]],
    ['Beta 3.51', [
      'By day a light in its own colour no longer lays its colour over the floor: only the flame burns. Its colour comes in as the map gets dark (all of it from 40 % darkness). A light you gave a colour keeps colouring the map by day, for the mood. This goes for every light: torches, campfires, candles, Light sources and the lights with a holder',
      'Draw → Structure → Light: click a light that is there and it is picked. Drag it (a wall light keeps to the wall and turns to it), change Lit, its colour and its reach in the panel; Remove or Delete takes it away; a click beside it lets go',
      'New for these lights: Reach, for the next one or the picked one (bright and dim light together)',
    ]],
    ['Beta 3.50', [
      'Conversation is a window of its own with a small TV: click a portrait and it speaks, drag one to move it, pull a corner to size one, ✕ takes it out (a click never does)',
      'The picked portrait\'s Bloodied, Shaded and Hidden sit right under the small TV; ⚙ holds the size, the blur and a new switch: the speaker\'s name on the band',
      'Tall portraits may reach over the far side\'s band, away from the players looking at them; portraits without transparency fade out at the top edge too',
      'Bloodied at 100 % now covers the figure: a second spray, splats and drips down the body',
    ]],
    ['Beta 3.49', [
      'Draw has four groups now, each with its colour: Terrain (floors and rooms), Structure (walls, pillars, stairs, doors, windows, lights), Texture (it was called Tile) and Style (the living effects). The tabs beside the groups are the painting tools: Box, Round, Shape, Brush, Erase, and Fill where it fits',
      'Texture paints with every tool: a box, a round, a shape or the brush lay the tile onto the floors under them; Fill gives the whole floor you click the tile (it was Whole floor); Erase takes painted textures away',
      'Style: what you paint (Grass, Water, Lava, Shimmer, Pulse, Ripple) is picked in the panel, how you paint it are the tabs',
      'New, Structure → Light: a wall torch, a wall lantern, a lamp post, a street lamp, candles and a cooking fire. A torch or a lantern sits on the wall you click and shines into the room; walls stop its light. Pick the colour of its light, and whether it is lit',
      'The same six lights for any map: Effects → Light → Light sources → With its holder',
      'In the Play tools a click on one of these lights asks before it is lit or put out, as doors do; the TV follows',
    ]],
    ['Beta 3.48', [
      'Conversation → Bloodied looks soaked in now, not stuck on: new splats and a spray, blended like paint (Darken)',
      'The Bloodied slider builds up: a wound at the neck first, then blood running down the body, then more',
    ]],
    ['Beta 3.47', [
      'The first spell no longer freezes the GM window: the spell effects get ready while the start screen shows (a thin bar under the name)',
      'Computers without a graphics card, or too slow for the realistic spell areas, get the simple ones on their own; Options → Performance → Realistic spell areas switches them off by hand',
    ]],
    ['Beta 3.46', [
      'Draw → Tile now has a blue block of its own with the living effects: Grass, Water, Lava, Shimmer (it was called Glow), Pulse and Ripple. Pick one and draw it with a Box, Round, a Shape or a Brush; Erase brushes effects away and leaves the floor (Alt does the same with the other shapes)',
      'Fill pours an effect over all the floor that lies at one height and is joined to the spot you click: water fills a pit and stops at its rim',
      'Every effect has its own card of sliders, for all of it on the map (the button under its choices). Map settings keeps only the switch Living effects',
      'Grass: it no longer vanishes between the gusts (Between gusts sets how much stays). Grows on lets it stand everywhere, on the bright or the dark parts of the floor, or on a colour you pick from the floor; where it fits best it is thickest and longest. Its blades can have any colour, and Colour variety mixes lighter, darker, yellower and bluer ones',
      'Lava glows more where the floor is bright, throws embers that drift with the wind, and has a heat shimmer of light; the floor under it stays sharp. Sliders: Glow, Embers, Heat shimmer, Speed, Pick-up range',
      'Water: a Transparency slider, and every pond can have its own colour',
      'Shimmer, Pulse and Ripple: Intensity, Speed and Pick-up range each (how bright and strong a colour must be to shine)',
      'Moving an effect\'s slider is no longer an empty step for Undo',
    ]],
    ['Beta 3.45', [
      'Spell areas look new: every damage type has its own realistic look, drawn by the graphics card. Flames pour out of a Fireball, frost spreads along a Cone of Cold, bolts fork, gas rolls, vines tangle, water whirls, the ground breaks and insects swarm',
      'Each spell has its own moment when it is cast (the Fireball blooms, frost spreads, vines grow in), and a colour you pick for a spell still colours it',
      'Without a graphics card the spells look as before; Effects quality Medium and Low draw them a little coarser',
    ]],
    ['Beta 3.44', [
      'Living trees: Hue now gives the colour the preview shows while placing (the trees used to turn the other way round). Trees you already recoloured may look different once: set their Hue again',
      'Tree tops, roofs and everything else Above the tokens are solid on your screen too, and open round a token under them as on the table (also round tokens hidden from the players). Use Opacity if you want one see-through',
      'Placing an asset: its preview is no longer half see-through',
    ]],
    ['Beta 3.43', [
      'Living effects are now drawn, not built into tiles. Under Draw → Effects pick Grass, Water, Lava, Glow, Pulse or Ripple and draw it over any floor with Room, Shape, Round, Brush or Tile, like a tile that cannot be seen. What is laid over it later (a bridge) covers it; Alt with the same tool takes effects away there and leaves the floor',
      'Grass takes the colour of the floor under it, or one you pick: green, dry, wheat, autumn. A field in a colour of its own always shows; blades in the floor\'s own colour show with the wind, as before. Any floor can carry grass',
      'Water makes any floor its bed: a flooded cellar, a ford. Lava and the glows are light only now, so the floor under them stays as sharp as the tiles around it (lava had gone blurry in 3.42)',
      'Glow lets the bright colours of a floor shine, each spot in its own rhythm; Pulse lets them breathe together all over the map; Ripple sends rings out from the middle of what you draw. They work on any hue: mushrooms, runes, embers',
      'No tile moves by itself any more: the river beds, lava and grass tiles of 3.42 are plain floors again. A map drawn in 3.42 stands still until effects are drawn on it',
      'Draw → Map settings: Living effects (before: Living tiles), with two new sliders, Glow and Glow speed',
      'Conversation: right-click a portrait for its looks: Bloodied (with an amount), Shaded (darker from the top of the head) and Hidden (only a black silhouette). They stack, and each portrait keeps its own',
      'A hidden portrait never shows uncovered on the TV; switch Hidden off while it stands there and the figure slowly comes out of the dark',
    ]],
    ['Beta 3.42', [
      'Living tiles on Oldschool maps: some tiles now move by themselves. Water ripples and glints over its bed, lava glows and pulses, grass waves as fine blades in the map\'s wind (the same wind as the living trees, a storm included). The effect belongs to the tile: it shows exactly where the tile shows, so a bridge laid over a river covers it, and floors at other heights stay as they are',
      'Living so far: River pebbles, River stones, Sandy shallows, Deep water, Bath mosaic and Bog (water); Lava flow, Lava crust, Lava field and Lava veins (lava); Tall grass and Meadow (grass). Maps drawn before come alive when they are opened',
      'Draw → Map settings: Living tiles turns them off for a map; Grass, Grass length and Grass in a breeze tune the blades (how many, how long, how well they show when the wind is light)',
      '13 new floors under Draw → Tiles: River pebbles, River stones, Sandy shallows, Deep water, Bath mosaic, Bog, Lava flow, Lava crust, Rune floor, Glowing cave, Frozen lake, Tall grass and Dune sand',
      'Living tiles need a graphics card (as the living trees do); without one the map shows as a still picture. With your screen set to still they stand still on the GM screen; with Effects quality on Low the TV shows half the blades',
      'Draw menu: the Blending card and Map settings no longer jump or show a cut edge while they slide out and in',
    ]],
    ['Beta 3.41', [
      'Effects → Paint: four ways to put an effect down, in a row under Paint. Brush as before; Box and Round are dragged on the grid and snap to its lines and half squares (Shift: a square or a circle); Erase brushes away any painted effect. Holding Alt with Brush, Box or Round erases with that shape',
      'A box or a round of River current, Surf, Grass in the wind or Sway flows along its longer side, the way you dragged it. An area with nothing left after erasing goes; one stroke of Erase is one step for undo',
      'Draw menu: Room\'s parts (Wall, Pillar, Stairs, Door, Window) stand close together as one block that is filled up to the tools, so nothing of the map shows between the two columns',
      'Draw menu: the Blending card and Map settings line up with the panel: joined to its edge at the bottom, they slide out from behind it like a drawer and back when closed',
      'Draw menu: the scroll bar is gone (its grey line stood beside the tabs); the wheel scrolls the panel as before',
    ]],
    ['Beta 3.40', [
      'Oldschool maps: stairs follow the heights. They climb every level between the floor at their foot and the floor at their top, with more steps the higher they go (before, they always climbed one level and ended in a step). Maps drawn before are made anew with it',
      'Blending on raised and lowered floors: a floor blends with the floors at its own height, on a platform or in a pit as on floor level. Where a higher or lower floor begins, the step stays sharp',
      'Doors and windows on any wall: the slanted side of a Shape, a round room, a slanted wall line, a room drawn off the grid. The mark snaps to the nearest wall; a click gives one square, a drag a longer one, a click on it takes it away again. On a round room a door is never longer than fits in the wall',
    ]],
    ['Beta 3.39', [
      'Oldschool maps: a step between floors of different height now shows on every side, not only where the sun\'s shadow falls. A soft dark lies at the foot of every step; the upper edge is bevelled, lighter where it looks at the sun and darker where it looks away; higher floors are a touch lighter, lower ones darker. Maps drawn before are made anew with it',
    ]],
    ['Beta 3.38', [
      'Draw menu: Wall, Pillar, Stairs, Door and Window now come out in a second column, in blue, when Room is picked, and stay while one of them is in use. The other tools show one column of six',
      'Floor heights stack: Lower and Higher step one level a click, from three down to three up. The button between them shows the level and puts it back to floor level',
      'Blending replaces the sliders on the left: pick how a floor runs into its neighbours from four looks (Sharp, Soft, Natural, Tiled). The small button beside it opens the three sliders for fine-tuning',
      'Tile tool: it blends too. A whole floor takes the tile together with the look; a painted tile has a soft edge as wide as the look says (Sharp gives a clean edge)',
      'Draw → Tiles → List …: a switch to sort by Name, Colour (greys first, then round the colour wheel) or Newest. The choice is kept',
      'Draw menu: the tool tabs slide out from behind the panel when it opens, one after the other; Room\'s parts slide out from behind the tools when you pick Room',
      'Tablescape settings, Campaign settings and the home screen\'s panels slide in more slowly, and slide out again when you close them (before, they just vanished). Going from Campaign settings to Tablescape settings and back, the panel stays where it is',
    ]],
    ['Beta 3.37', [
      'The Draw menu made new: the tools are tabs along the panel\'s right edge; at the top a picture of what is about to be drawn; height and edge are little drawings to pick from; the sliders for where floors meet stand upright beside the panel with words at their ends (the number shows as you hover); Map settings (light, shadows, walls for sight, Clear) open from one button at the bottom',
      'Draw → Tile, a new tool that changes a floor\'s tile and nothing else (not its height, edge or shape): click a floor for the whole of it, or paint the tile on with the brush',
      'Draw → Tiles → List … is as wide as the Tokens list: rows of five, twenty tiles at a glance',
      'Stairs: the lowest step goes over into the floor softly (no line where they meet); the shadows between the steps are stronger',
      'Oldschool maps: the shadow at the foot of wall lines and pillars is soft now. Before, it was a hard band that showed as a grey box around them on light floors such as ice',
      'Oldschool maps: the walls for sight snap. They run straight through the middle of the drawn walls with square corners; a door or window lies on that line where its leaves hang and joins the walls at both ends; a wall line drawn up to a room meets its wall. No more gaps or stubs beside doors',
    ]],
    ['Beta 3.36', [
      'Oldschool maps, walls with details, made from the drawing: a pillar at every corner of a room and every bend of a wall line, a thicker block each side of a door or portcullis, a low sill under a window on the room side',
      'Stone and Dark stone walls are now built from wall kits: capstones laid along every wall (also round rooms and wall lines), a capstone on each corner pillar, door blocks, sills and finished wall ends, lit by the map\'s light. Other wall materials look as before',
    ]],
    ['Beta 3.35', [
      'Draw panel in a new order: the tool\'s choices first (each tool shows only what it uses), then its tiles, the last 8 used in two rows with List … for all of them (folders, On this map, Recent), then its sliders; the map\'s own settings at the bottom',
      'Map settings: where the light comes from on a dial (drag the sun round it), Shadow length on a slider (instead of Short / Long / Off), and Shadows all around: every wall and pillar darkens the floor near it, for caves',
      'Doors and windows: twice as thick; Window is a tool of its own; picking Wood, Iron, Stone or Portcullis works again (the choices did not follow Door / Window before)',
      'Pillars up to 8 squares; 2, 4, 6 and 8 squares sit on a grid corner so they cover whole squares',
    ]],
    ['Beta 3.34', [
      'Oldschool maps, doors without a frame: just the door. Where a door lies on a wall the wall opens, the floor runs through and the cut ends of the wall shade the doorway, so an open door or a raised portcullis shows the way through. A window sits in a niche of the wall: the wall\'s own stone, deeper where the window sits, with a stop at each end. Wall lines stay whole under windows and secret doors',
    ]],
    ['Beta 3.33', [
      'Oldschool maps, doors and windows made new: drag along a wall with the Door tool for any length (two squares or more make a pair of leaves); a click still makes one square. Doors in wood, iron, stone or a portcullis; windows in glass, leaded, stained glass, shutters or bars. The frame is the wall\'s own stone, sits on the wall\'s middle and takes the map\'s light and shadow; the leaves swing into the room, a portcullis is raised',
      'Drawing an Oldschool map: when painting the picture takes a moment, a pill at the top shows how far along it is (the maid runs along, as when animations are prepared). The Draw panel no longer says "Making the picture"',
    ]],
    ['Beta 3.31', [
      'Drawing an Oldschool map is faster: a change re-makes only the picture tiles it can really reach (and they are smaller), each floor\'s mixing is worked out once and remembered, the picture underneath is made at half size from the start, and tiles are saved faster',
    ]],
    ['Beta 3.30', [
      'Oldschool maps, mixing made new (Tiled): near the line every square keeps the old floor as a soft patch of its own, some reaching further, some see-through, some already gone, and the floor you draw runs along the joints between them. No more ring of dotted tiles; away from the line both floors stay whole',
      'Oldschool maps: 37 new floor tiles in Library → Tiles and the Draw panel: stone and cobbles, mossy and grassy flagstones, marble, checkerboards, bone, teal glass, wood and parquet panels, iron and rusted plates, meadow, sand, snow and ice, clear water, a pool, a lagoon, the deep sea, three kinds of lava and five bloodstained floors',
    ]],
    ['Beta 3.29', [
      'Oldschool maps: Fade goes outward: what you draw stays whole, and its floor carries on for a square and a half beyond your line, fading softly into the dark',
      'Floors mix in three steps: a soft blend, made uneven, then (Tiled) whole squares near the line that fill with the other floor, and soft glows of the other floor along the joints, stronger where they meet',
      'Stairs are of the floor you picked, two steps a square, dark at the bottom and bright at the top, each step with its shadow and a light edge',
      'Ground is gone from Draw (pools drawn before leave with their effects); water, lava and the rest stay in Effects',
    ]],
    ['Beta 3.28', [
      'Oldschool maps: a new edge, Fade: the floor fades into the dark over a square and a half, a little unevenly. One can see across it',
      'Cliffs show: a rough rock face falls away from the floor, bright at its top, then into darkness',
      'Floors mix along the grid in two ways (the Tiled slider): some squares change inside, elsewhere the joints between the squares take the other floor',
      'Brush, Erase (brush) and Wall show what you draw while you drag, at its real width with an orange rim',
      'Living trees take the map\'s colours (Natural, Vivid, Muted and the rest) like the picture does',
      'The Draw panel is simpler: Corridor, Floor and Pieces are gone (what you drew with them stays and can be erased)',
    ]],
    ['Beta 3.27', [
      'Oldschool maps: floors mix by opacity alone, as three rules: a soft line where the floors meet (Mix width, ½ to 3 squares; 0 is off), the line made uneven (Uneven), and near it squares that show more or less of the new floor along the grid (Tiled). A new floor starts at 1½ squares, uneven and tiled at a half; floors from 3.26 take that too',
      'Floor → Paint uses the same rules (Uneven, Tiled) with the brush\'s size',
    ]],
    ['Beta 3.26', [
      'Oldschool maps: floors mix. Where a new floor meets one that is already there, they change stone by stone (the squares near the edge are one or the other, a few half overgrown, the rougher texture on top), over one square by default. In the Draw panel: Mix Stones, Soft (a fade) or Off, and its width (½ to 3 squares)',
      'Floor → Paint: paint the picked floor into the floors under the brush (stone by stone or soft), for patches of grass, sand or rubble; it adds no floor and changes no walls',
    ]],
    ['Beta 3.25', [
      'Oldschool maps are sharp: on top of the picture lie tiles with as many dots a square as the TV shows (the picture had 80 and looked blurry), and the floor tiles come in their full size. When you draw, only the tiles near the change are made again',
      'No more flash on the table while you draw: a new picture is ready before it takes over',
      'The Depth view is gone: drawn maps stay clear and flat',
      'A clearer 2D look: short, soft shadows (Draw → Shadows: Short, Long or Off), walls with a dark outline and a lit top edge, a shadow where floor meets wall, wall lines and pillars outlined, floors with gentle patches and some grime along the walls (no more stamped look)',
      'A cliff now drops away as a dark rock face into the dark (it glowed before); doors are bigger, with a dark outline',
      'Draw → Ground: water, lava, acid, magical darkness or swamp, as a box, a round or painted. The picture shows the pool, the effect of the same name moves on it (Effects can make it stronger, tint or hide it); Erase takes it away',
      'Doors on drawn maps open on the table: when you open a door, its leaf swings open, on the TV and on your screen',
      'Oldschool maps: the walls for sight lie in the middle of the walls, so under the fog the players see the near half of each wall (the fog\'s soft edge shows a little more): between two rooms the middle of the wall that parts them, wall lines along their middle. A shut door also closes the wall beside it',
      'A small hole in a drawn floor (a lump of rock) blocks sight like a pillar instead of walls all round',
      'New tiles: Desert sand (made new) and Desert stone',
      'Draw: before you draw, the squares show around the pointer, with where it would start: the corner of a room, the corridor\'s width, the brush, the floor that would change',
    ]],
    ['Beta 3.24', [
      'Oldschool maps: the tiles are the grid. The joints of the tiles that come with Tablescape now lie on the squares, and new drawn maps start with the grid line hidden (it is still there for snapping, tokens and measuring)',
      'Right-click a floor in the Draw panel → Adjust grid: squares across, shift sideways and up/down (or drag the lines onto the joints), Find the joints; As it came puts a tile of Tablescape back. Your own tiles open the same window the first time',
      'A test: the TV frame on your screen can be grabbed by its tab and moved over the map, as in the Atlas. The map stays where it is, the TV shows the new part',
    ]],
    ['Beta 3.23', [
      'Oldschool maps: Depth view (Draw panel, per map). The walls, pillars and rock lean away from the middle of the table, so their inner faces show on every side, on the TV and on your screen. Tokens, grid and fog stay on the floor',
      'The TV inks what you draw: a pen traces each new room, its tile fills in, a corridor is painted along, then the finished picture takes over. Secret doors never show',
      'Pieces: eight ready-made rooms in the Draw panel (tavern room, pillared hall, crossroads, round tower, crypt with alcoves, shrine, cave pocket, chasm with a bridge). Click to stamp, Turn or Ctrl + wheel for a quarter turn; their floors take your floor and edge',
      'Drawing a big map needs less of the graphics card',
    ]],
    ['Beta 3.22', [
      'Oldschool maps: Add map → Oldschool map, and draw the map on the grid like on the big squared paper of old. Rooms, round rooms, shapes, corridors, caves with the brush, wall lines, pillars, stairs, doors, secret doors and windows',
      'Every floor gets a tile and an edge: built walls, rock, a ledge or a cliff into darkness. Platforms raised and pits lowered. The light falls from one side, walls cast shadows; Light from turns it',
      'Sixteen tiles come with Tablescape: eleven floors (cobblestone, slate, wood, sand, ice, glowing and lava stones …) and five materials for walls and rock (stone, dark stone, hedge, rock, mossy rock)',
      'Your own tiles go into the new Tiles section of the library; the first time you use one, you say how many squares it spans. Drag one onto a floor to give it that tile',
      'The walls for line of sight follow the drawing (ledges and cliffs block nothing); doors open and close as usual. Ctrl + Z takes anything back',
    ]],
    ['Beta 3.21', [
      'Assets has two tabs: Library (your own pictures and animations) and Living (trees, bushes and mushrooms that move in the wind)',
      'Living shows every kind as a picture: Trees, Bushes, Mushrooms. Pick Small, Medium, Large or Mixed; each one you stamp is turned a little differently',
      'Nine new kinds: cherry, palm, three dead trees, a feathery shrub and three mushrooms',
      'The wind in the trees and the Storm moved from Effects → Weather to the bottom of Assets → Living',
    ]],
    ['Beta 3.20', [
      'Living trees: trees that move in the wind. Library → Assets → Living trees has seven kinds in three sizes; stamp them like any asset, or paint a forest with Scatter. Every tree looks a little different, and the shuffle button on its card gives it another look',
      'They start above the tokens: on the table a crown opens where a token stands under it',
      'Their wind follows the weather (a thunderstorm bends them, snow barely moves them). Effects → Scene → Wind sets your own, and Storm (under Advanced wind, also a hotbar button) blows until you click it again',
      'They are drawn by the graphics card. A PC without one shows them as still pictures; Effects quality Medium and Low make them lighter',
    ]],
    ['Beta 3.19', [
      'The home screen menu is one list: Play (glowing), Prepare the maps, Players, Campaign settings, Tablescape settings. One marker: the mouse moves it, the arrow keys go on from there, Enter starts what is marked',
      'TV ready, Speakers and Calibrated left the home screen: they are in Tablescape settings → Table check. While something needs a look, Tablescape settings has an orange dot',
      'In a tall window the campaign sits in the middle, between the top and the campaigns along the bottom',
      'The arrow keys go through the sections of Campaign settings and Tablescape settings',
      'Conversation with players on both sides: both portraits show the same way. A portrait taller than the room between the two bands is made smaller, so no head goes under the other side\'s band',
    ]],
    ['Beta 3.18', [
      'Campaign settings and Tablescape settings. Campaign settings (on the home screen, or the link under the sections of Settings) has the campaign itself, Screens on the table, Looks, Initiative, Players at the table and Tokens on the table. Tablescape settings (the old Options; Settings on the map screen) has the TV, its picture, tokens, sound, performance, this screen and the library',
      'Each campaign keeps its own look, how initiative and the round show, where the players sit, the phones\' rules, how tokens look on the table and the remote\'s buttons. Your campaigns keep what they had; a new campaign starts like the one played last',
      'An export takes them along. As an adventure only the looks go: your remote, the phones\' rules and the seating stay at your table',
    ]],
    ['Beta 3.17', [
      'A new home screen, like a game\'s main menu: your campaigns along the bottom, the one you pick in big letters with its party, Play, Prepare the maps, Continue and its latest maps. Players, Screens on the table, Campaign settings (now with a cover picture) and the table check slide in from the right',
      'Options slide in from the right too, the same panel everywhere',
      'Tablescape starts with a short, still title. A key or a click skips it',
      'A new demo: the maid\'s cottage now comes with a world, a region and a city in the Cartographer, and a busy map to see what your computer can do. New installs start with it; anyone can add it in Options → Library → Add the demo campaign (your campaigns stay as they are, an older demo too)',
    ]],
    ['Beta 3.16', [
      'Handouts lie under a conversation: the portraits on both sides of the table, their band, the turn order and the other screens on the TV now stay in front of them (on the far side the portraits used to disappear behind a handout)',
      'The page on GitHub tells more about what Tablescape does, with pictures of the Cartographer, handouts and initiative',
    ]],
    ['Beta 3.15', [
      'The rows under the table preview stand out: each has a colour with a light at its edge. Red is combat, green is what lies on the TV (a world map, handouts, a conversation), pale orange is the rest. They are sorted by colour, and a row that has just come is brighter for a moment',
      'New rows under the preview, each with a button to end it: the fight (its round, whose turn it is, Next, and End the fight), a world map on the TV (take it off; Zoom out on a regional map), several handouts ("3 handouts": open the Handout table, or put them all away), the spotlight, the join code on the TV with the time it has left, and tokens shown to the table',
      'Map table: the round menu closes easily. A right-click while it is open only closes it (it used to open a new one at once), so do Esc and a click on its middle. A click beside it closes it and does nothing else',
      'Map table: a right-click ends the route you are drawing (Enter and a double click still do). A route with a single point is taken away again',
      'Map table: Move is the tool you come back to. After a place is set, a route ended or a label written it is back by itself; the window always opens with it. Draw and Erase stay until you pick another tool or press Esc',
      'Map table: markers, routes and labels can be picked with any tool but Route, Draw and Erase (with Maps, Grid, On the TV or Weather open, a click on a marker used to move the view instead). A route is picked by a click on its line too',
      'Map table: only what is painted of a marker can be clicked (its plate, its shape, its icon), no longer the empty box round it',
      'Map table: try to drag a locked marker or route and its lock flashes to say why it stays',
    ]],
    ['Beta 3.14', [
      'Cartographer (still in early development): routes are drawn anew. A slim line with a dark edge instead of the string of big dots: dashed, dotted or solid, thin, medium or bold, with an arrow at its end and rounded bends if you like, chosen for each route',
      'Routes snap to the grid: with the grid shown, every point lands on the middle of a cell (hold Alt for a free point). While you draw, the pointer shows what the next leg adds and what the route comes to',
      'A picked route glows. With Lock routes open, its points show as handles: drag one to move it, click the line to add one, right-click one to take it out',
      'Travelled: a slider for each route. The part the party has walked is drawn solid, with a marker where they are',
      'A route\'s name and length stand on a small plate at its middle',
      'Fixed: an animated asset on a world map had its shadow on your screen but not on the TV',
      'Fixed: an animated asset on a world map flickered each time its animation started over',
    ]],
    ['Beta 3.13', [
      'Cartographer (still in early development): double click a place that leads to another map (Move tool) and you are asked whether to open it. On the TV the camera dives into the place, the mist closes, and the other map opens. "Zoom out", top right on every regional map, goes back the same way: the region shrinks away, the mist closes, and the world map opens at that place and pulls back to the view it had',
      'Map table: the TV\'s frame has a round handle at its corner to move it (it pulses until you have used it once). It stays in the picture when the frame\'s corner does not',
      'Map table: right-click the map for a round menu. On empty map: a place, a route, a label or an asset right there, or "TV looks here". On a place, a route or an asset: what can be done with it',
      'Map table: two locks at the top right, Lock markers and Lock routes. They are on at first: markers and routes can be picked and changed, but not dragged by accident. Open a lock to move them',
      'Map table: the tools are sorted. At the top what you use all the time (Move, Place, Route, Draw, Write, Erase), at the bottom what is set once for a map (Maps, Assets, Grid, On the TV, Weather)',
      'Weather on a world map is now the battlemap\'s: the same mixes (Rain, Thunderstorm, Blizzard, Foggy morning …) and single layers, falling over the map; each world map keeps its own. Sunshine stays as a slider of its own. The rain, snow, cloud shadows and storm sliders of Beta 3.12 are gone',
      'Fixed: an animated asset on a world map that reached below the edge of the TV was drawn as long streaks across the screen',
      'A route in the Map table really ends with a double click now (it only ended with Enter)',
    ]],
    ['Beta 3.12', [
      'The Cartographer has been built anew (it is still in early development: tell me what you run into). It now has a window of its own, the Map table (Toolbox → Cartographer): the map as a picture, every tool at its side, as big as you drag it. World maps no longer open in the battlemap editor',
      'Map table: the picture is the whole map, flat, with the TV\'s frame on it (drag its tab to move it, its corner to size it). "As on the TV" shows it the way the players see it; there, dragging and the mouse wheel move the TV\'s camera',
      'Map table, the tools: Maps, Move, Place, Route, Draw, Write, Erase, Assets, Grid (with what one cell stands for), On the TV (tilt, bulge, blur, which side it faces) and Weather. Ctrl + Z takes back the last change to this map, Delete removes what is picked',
      'Places have new markers: a medallion, a diamond or a pin, each with an icon (city, castle, harbour, camp, ruin, danger and more) and a colour of its own',
      'The mist at the edges of a world map is new. It hides where the map ends, with soft bays instead of a line, as wide at the far edge as at the near one: white cloud or dark mist, kept with each map. Reach and Screen edge set how far it comes in',
      'Weather on a world map (each map has its own): cloud shadows drifting over the land, rain, snow, sunshine, and a storm with lightning',
      'Animated assets lie on a world map and move there, tilted and bulged with it (up to 20 at once; more than that stand still)',
      'A world map comes onto the TV, changes and leaves with the table style\'s map change (ink, smoke, parchment …) instead of clouds',
      'Easier on the computer: while a world map is on the TV, the battlemap under it rests; while the Map table is open, the battlemap on your screen rests too',
    ]],
    ['Beta 3.11', [
      'The Cartographer is in early development: it works, but expect rough edges, and it will change. Tell me what you run into',
      'New: the Cartographer (Toolbox). World and regional maps that belong to the campaign, not to a chapter. On the TV such a map lies over the battlemap as an immersive view: tilted, bulged like a globe, sharp in the middle, clouds round the edge. Take it off and the battlemap is there again as it was',
      'A world map is worked on like any map, with the same tools: the picture, the grid (squares or hexes), assets, tokens, drawing and writing. The TV shows the part inside the table frame and flies there when you move it',
      'Places (Mark tool, on a world or regional map): a name and a line under it, standing upright on the map. A place can lead to a regional map (the TV changes to it through the clouds) and bring a note or a handout',
      'Routes (Mark tool): click from point to point, double click to end. A route shows how far it is, counted in grid cells',
      'What one grid cell stands for (Cartographer): "1 day of travel", "6 miles". Routes and the ruler count in it: 17 hexes are 17 days of travel',
      'The view (Cartographer): tilt, bulge, blur and clouds, and which side of the table it faces. A PC without a usable graphics card draws a simpler version of the same view',
    ]],
    ['Beta 3.10', [
      'Assets can be made flat or long. Pick one in the Assets tool and it gets a frame: pull a side to stretch it (the other side stays where it is), a corner to size it, the knob above it to turn it. The frame lies turned the way the asset does',
      'The asset\'s card has "Back to its own shape" once it is stretched, and the Assets panel has a Height slider: for several picked assets at once, and for the next one you place',
      'Assets panel: a Hue slider turns an asset\'s colours (a red banner made blue, green leaves made autumn), also for several at once and for the next one you place',
    ]],
    ['Beta 3.9', [
      'Turning the map with everything on it: painted effects (water, mist, ice, webs, magical darkness, Sway and the others) away from the middle now turn with it. Before, they kept their old outline and showed nothing, or only a slice, at their new place',
      'Start screen: Check for updates is always there, also while a new version is on offer',
      'A new version on offer: Check on GitHub opens its page (what\'s new, the installer, the code) before you install it',
      'Under the hood: the engine Tablescape runs on (Electron) is up to date again, with its latest security fixes. From now on a release is checked for known security problems in what it ships before it goes out',
    ]],
    ['Beta 3.8', [
      'Players\' phones no longer show a handout\'s file name (it could spoil things): a handout shows without any name, the list shows the pictures only, and the name is not sent to the phone at all',
      'Handout table: Ctrl + mouse wheel turns the picked handout (Shift + wheel still does too)',
    ]],
    ['Beta 3.7', [
      'Handout table: the picture of the TV now cuts a handout off where the TV ends, so you see exactly what the players see. The corners, the knob and the ✕ stay inside the picture, also for a handout bigger than the TV',
      'Handouts can be far bigger than the TV (up to six times its short side), to look closely at a part of a map or a letter: the mouse wheel sizes around the pointer, then drag the part you want into view',
      'Turning with the knob no longer catches at quarter turns; the two quarter buttons below make a handout straight',
      'The burn of a handout is drawn by the graphics card now: sharp at any size and smooth',
      'On the phones: a handout marked for everyone or only for some players is on their phones at once, whether it lies on the table or not',
      'Players pick who they are on their phone also when moving by phone is off and no token is on the map (a table with miniatures): handouts only for one player find the right phone',
      'On the phone a handout is handled like a photo: pinch to zoom, drag to move, double tap to zoom in and out',
    ]],
    ['Beta 3.6', [
      'Handout table: Toolbox → Handouts → Handout table opens a big picture of the TV. Drag a handout to where it should lie, pull a corner to size it, turn it with the knob above it to any angle (it catches when upright or a quarter round). The TV follows while you drag',
      'Up to 10 handouts at once. A new one lands in the middle, a little off and tilted, like a paper tossed on the table; the one you touch lies on top. Each handout remembers how it lay',
      'Handouts burn in and burn away, in the colour of your table style: green for Jungle, blue for Witchfire, and so on',
      'Spreads: save everything that lies on the table, each in its place, under a name (Handout table → Spreads) and bring it back with one click',
      'One copy per handout: the second copy for the other long side is gone. Turn a handout to whoever should read it. Places set before this version are tossed anew',
    ]],
    ['Beta 3.5', [
      'Safer imports: a campaign file from someone else can only put its files into your library and its own campaign folder. Before, a specially prepared file could have written a file somewhere else on the PC. If you got a .tablescape file from a stranger, update before opening it',
    ]],
    ['Beta 3.4', [
      'Tablescape is open source now, under the GNU General Public License (version 3): the code of every version is on GitHub, next to its download. Guide → About has the details',
    ]],
    ['Beta 3.3', [
      'Show to the table: the token stops facing each long side of the table for about two seconds, so everyone gets a good look (only your players\' side when they sit at one side)',
      'The Build tools stay open unless you fold them (the arrow next to Build); folded, they stay folded until you open them again. They no longer fold by themselves while the map is on the table',
      'Fixed: where Sway was painted, the map showed without its colours (Build → Map: brightness, contrast, saturation, warmth)',
    ]],
    ['Beta 3.2', [
      'Right-click a token → Show to the table: it flies to the middle of the table, as big as its picture stays sharp, turns once, slowly, and flies back; the map dims round it like a spotlight. A click on your screen or Esc brings it back at once',
      'While it turns, right-click another token → Add to the show: they line up and turn together',
      'A hidden token: Show to the table (it hides again when it lands) or Show and reveal (it stays on the map)',
      'Effects → Paint → Roof: paint over houses and caves, and rain, snow and the other weather stay off there. The players don\'t see it; on your screen it shows light blue while Effects is open',
      'The demo for new installs: trees and grass sway in the wind, and it rains at night',
    ]],
    ['Beta 3.1', [
      'A new demo for new installs: the maid\'s cottage, by day and by night, and a river scene, with the Little Maid, her big sister and the cat',
      'Effects → Paint → Sway: the map itself moves where you paint it, as if in the wind: tree tops, reeds, banners. Strength, Amount and Speed work as usual, the stroke gives the wind its direction',
      'Windows open and close like doors: click the window icon on your screen. Closed, they stop sight and light; open, they let them through; nobody walks through either way. Your windows start open',
      'Windows no longer show as a line on the TV',
      'Fixed: Walls → Kind (and other rows of buttons) kept showing the old choice after a click',
      'Fixed: a brand-new install greeted you with "Update successful"',
    ]],
    ['Beta 3.0', [
      'The first public version. From now on the name and the number match: Beta 3.0, 3.1, 3.2 …',
      'Discord and Toss a coin on the start screen: help, bug reports, ideas and news on the Tablescape Discord, and Ko-fi if you would like to support Tablescape',
      'Guide → About: the license (freeware), what Tablescape does and doesn\'t do with your data, and the credits',
      'Report a problem: post the report in #bug-reports on the Tablescape Discord (Open Discord is right beside Make the report)',
      'Updates come from the public download page',
      'An update offer has its own line under the title, so the buttons always fit, even in a small window',
      'The installer shows the license before it installs',
    ]],
    ['Prototype 30', [
      'Portraits is now called Conversation (Converse on the rail). The library folder with the pictures is still called Portraits',
      'New tokens come without a name tag. Options → Tokens → New tokens → Name tag changes it',
      'Forest and Jungle: the trees behind the portraits are 30 % lighter',
      'The game icons are gone again: back to the line icons',
    ]],
    ['Prototype 29', [
      'To try: Options → This screen → Icons: Game. About half of the icons become fantasy drawings (a d20 for dice, a pawn for tokens, swords, scrolls, fog); arrows, plus, minus and the like stay as they are. Line brings the old icons back',
      'It applies to this window and the phone app. This window loads again when you switch; a phone takes it the next time it opens Tablescape',
      'The drawings are from game-icons.net (CC BY 3.0, by Lorc, Delapouite and contributors)',
    ]],
    ['Prototype 28', [
      'Deep dungeon: short, thick chains hang from wall plates behind the portraits (the two thin chains across the whole TV are gone)',
      'Necrotic and Blood crypt: the row of skulls has no visible line any more where the picture repeats',
    ]],
    ['Prototype 27', [
      'Five new table styles in Options → Looks, each with its own map change, Portraits band, turn order and round badge',
      'Deep dungeon: iron gates slam shut over the table, with chains, grates and sparks',
      'Necrotic: bones and green mist close over the table, souls rise',
      'Blood crypt: Necrotic in red, for something more evil',
      'Forest: spruce and beech branches close like a canopy, needles and leaves fall. Tall trees stand behind the portraits',
      'Jungle: palm fronds, big leaves and lianas, petals and fireflies. Palms and giants stand behind the portraits',
    ]],
    ['Prototype 26', [
      'Updates ask first: "Prototype X is available. Install now?" Yes downloads it (the maid runs along), then "Restart now?" or Later (it installs when you close Tablescape). Not now leaves a small button on the start screen',
      'Handouts, several at once: a click shows a handout alone, + adds it to what lies on the table',
      'Handouts, placed freely: the Handouts panel shows the TV. Drag a handout to where it should lie, turn it in quarter steps, set its size. Both sides, One direction and Lengthwise set it up with one click; each handout remembers its layout',
      'Handouts on the players\' phones: the phone button on a handout → Everyone or single players. It reaches their phones once it was shown, or at once with Send to the phones now; Take it back removes it. The phone shows a Handouts button; a tap opens one big',
      'One Ready list per chapter for anything from the library (it was Ready for tokens and portraits, and the Tonight tray). Things from an old tray are on the first chapter\'s Ready list',
      'Options → Performance: Load on this computer (Light, Balanced, Full) in one switch; the single settings are under Advanced',
      'Guide → First evening is a checklist that remembers what you ticked',
      'Room lights: shorter texts',
      'Fixed: the word "null" under a counter\'s settings, at the end of the hotbar list, beside a new version without notes and on a break screen without a text',
      'Fixed: the Ruler\'s distance could stay one step behind when the mouse stopped',
    ]],
    ['Prototype 25', [
      'Hotbar: right-click an empty slot → Add … opens one list of everything that can go on the hotbar, with a search field: tools, map tools, panels, actions, screen effects, map light, weather, maps, snapshots, fog, dice, sounds, room lights, and the library\'s tokens, assets, portraits, handouts and overlays. Right-click a filled slot → Change … does the same',
      'Hotbar actions with a value (in that list): Countdown, Break, Darkness and Spotify volume. You type the value once; the slot is then "Countdown 1:30" or "Darkness 60 %"',
      'A door can go on the hotbar: right-click it on the map → Put on the hotbar. The slot opens and closes it',
      'Guide → Help: what every tool and panel can do, in one page with a search field. The "?" of a panel opens it at that panel (instead of a pop-up of its own)',
      'A tool\'s keys show at the top of the map for a few seconds when you pick it (Options → This screen switches that off)',
      'New: Toolbox → Handouts. Click a handout to show it on the table, again to put it away. Each chapter has a Ready list (tick handouts in List …), "Shown so far" keeps what the players saw this session, and you set how big a handout is and at which end of the table it lies. The session log gets a line for each one shown (the panel switches that off)',
    ]],
    ['Prototype 24', [
      'New names. Rail: Sound is now Ambience, Party is Party marker, Talk is Portraits, Keys is Guide. Toolbox: Moments are Screen effects, Phone & tablet is Remote, Players\' phones are Player phones, Characters are Character cards. Options: Players is Seating. Quiet is Mute, Earlier versions are Backups, an asset\'s Layer is its Level, Strike now is Lightning',
      '"Table" now means what the players see (Roll on the table, Round on the table); "TV" only the screen itself (Options → TV, calibration)',
      'The hotbar takes tools: drag a button of the left rail or a map tool of the Toolbox (Ping, Ruler, Chalk, Marker …) onto a slot, or right-click it → Put on the hotbar',
      'The hotbar takes single actions. Right-click an empty slot to pick one: Send to table, Blackout, Mute, Lightning, Stop effects, Grid, Fit the view; Start the fight, Next and Previous turn, Roll enemies, Sort, End the fight, Fight music, Movement again; Hide, Lock or Duplicate what is selected; Spotify play/pause and next song; the next hotbar page. The phone\'s button deck has most of them too (Actions)',
      'Map notes can go on the hotbar as well (Toolbox → right-click)',
      'Less text: long hover tips are shorter, the "?" tips of the panels lost what the buttons already say, Options sections no longer repeat their contents under the title',
      'What\'s new starts at Prototype 1; the older versions are kept in the project\'s files',
    ]],
    ['Prototype 23', [
      'Dragging a player token opens the fog along the way (every half square), not only when you let go',
      'On your screen the dragged token sticks to the mouse; the TV still glides it smoothly',
      'The mouse wheel over the maps at the bottom scrolls them sideways',
      'Assets have three layers (their toolbar\'s stack button, or right-click → Layer): under the effects, in front of them, or above the tokens for tree tops, roofs and bridges. Above the tokens: on the TV it opens softly where a token stands under it; on your screen it is half see-through',
      'After an update the maid gives a thumbs up and asks whether to show what\'s new',
    ]],
    ['Prototype 22', [
      'The same as Prototype 21: its upload on GitHub went wrong (two half entries), so this one comes in its place. Updates on the start screen: Check for updates, the maid running while it downloads, Restart now with the Windows installer\'s progress, then What\'s new',
    ]],
    ['Prototype 21', [
      'Start screen and a campaign\'s page: Check for updates next to the version. While a new version downloads, the maid runs along a progress bar; then "Prototype N ready": Restart now (or it installs when you close Tablescape), and the sparkle shows what\'s new',
      'Installing shows the Windows installer\'s progress, then Tablescape opens again by itself, with What\'s new',
      'Nothing about updates on the map screen any more: no distractions while you prepare or play',
    ]],
    ['Prototype 20', [
      'Updates by themselves: Tablescape looks for a new version a little after it starts and every few hours, downloads it in the background, and shows a small pill at the bottom left: Restart now, or Later (it then installs when you close Tablescape)',
      'Guide → bottom line: your version and Check for updates',
      'New versions are built on GitHub and kept in your private repo; only copies of the app you hand out can fetch them',
    ]],
    ['Prototype 19', [
      'Options → Performance: Effects on your screen: Full speed, 12 fps (the new default, was about 30) or Still (drawn when something changes). Mist, fire, weather, flickering light and spells; the TV always plays them at full speed',
    ]],
    ['Prototype 18', [
      'Assets: "In front of the effects" (the stack button in the asset\'s toolbar, or right-click → Over effects): mist, smoke and the grid no longer cover it; tokens, light and darkness still go over it',
      'The "Not a player token" button shows its icon',
    ]],
    ['Prototype 17', [
      'Player tokens: a token with a party character\'s picture, one a phone holds, or any token you make a player\'s (its name menu → Make this a player token: a familiar, a summon)',
      'Every player token has its own eye, phone or not: it reveals the fog by its own sight, with the character\'s darkvision and the light they carry. While a map has player tokens, the single party marker rests',
      'Sight, darkvision, how far they see and the light they carry (none, candle, torch, lantern, Light, Daylight or their own) belong to the character: they go along to every map, and the phone changes the same',
      'A player token has its own toolbar: the player\'s colour and name, sight on/off, light, darkvision, movement (feet left, click: movement again), HP, size, turn, hide, more',
      'Its name opens the player panel: sight, light, movement and extra moves, HP (12, −7, +5, 12/20), AC and conditions, the phone that holds them, name tag and the character card',
      'Toolbox: Ping, Laser, Spotlight, Ruler, Chalk, Pen, Text, Erase, Marker and Counter are in the one grid too, and can be favourites',
    ]],
    ['Prototype 16', [
      'Name tags along the token\'s rim, centred under it on a thin band; the TV writes the name twice, along the bottom for the near side and upside down along the top for the far side',
      'A tag only you see: blue band, a small crossed-out eye after it; the number badge hides while the name (which carries the number) shows',
      'Lights that overlap no longer add up: each spot gets the light of its strongest source, and light never makes the map brighter than it is',
      'A player\'s eye lights without tinting the map orange',
    ]],
    ['Prototype 15', [
      'Name tags sit above the light: darkness no longer dims them on your screen or the TV; on the TV the line stays thin and the text is a little bigger',
      'Undo no longer takes away the players\' eyes or what they have seen: before, an undo removed the eye from a phone\'s token and it did not come back, so it revealed no more fog',
    ]],
    ['Prototype 14', [
      'Talk only opens while a table is running ("Start the table first")',
      'Undo leaves the players\' moves alone: their phones\' steps are no undo steps, and undoing something keeps their tokens where they are now',
      'Walls: two new kinds, Window (blocks walking, not sight or light; a thin glass line on the TV) and Invisible wall (only blocks walking, never on the TV); a new wall snaps anywhere onto a long wall and splits it there (T-joints)',
      'Smoother TV while you drag a token fast: only its place goes to the TV and it glides there; light, sight and the phones follow when you let go',
      'A player\'s eye can\'t be grabbed off the token any more; the eye light has no player colour; right-click a player\'s token → Player: eye on or off, no light / candle / torch / lantern, movement again, take the character from the phone',
      'Darkvision sees in grey: where only darkvision reaches the map loses its colour and fades dark at the edge; real light keeps its colour',
      'Toolbox: one grid without groups; a star (hover or right-click → Favourite) puts a tile on top; Map notes moved from Build into the Toolbox (J still opens it, it can be pinned to the rail)',
    ]],
    ['Prototype 13', [
      'Talk: the right-click pop-up also moves a portrait up or down and left or right (a double-click on a slider puts it back to 0); Reset puts size and place back',
    ]],
    ['Prototype 12', [
      'Talk: right-click a portrait for its own size (50 to 200 %); a small badge shows it when it isn\'t 100 %',
      'Talk: clicking a portrait that stands behind brings it to the front again; clicking the one in front takes it out',
    ]],
    ['Prototype 11', [
      'Winter, Christmas, Sand, Ash and Ice in real pictures: a snow bank, a Christmas garland, big snowflakes, a dune, a glowing ash heap, snow, sand, ash and ice',
      'Winter: the snow bank grows in from both long sides under the mist; Christmas: the garland lies along it',
      'The turn order and round banner: frost (Winter), sand, ash and ice',
    ]],
    ['Prototype 10', [
      'Two more table styles: Winter (mist and falling snow) with Christmas (a night-blue table, warm lights in the snow), and Sand (a sandstorm sweeps across) with Ash (falling ash, embers)',
      'Stone and Ice: boulders along the broken edge of the slabs and at both ends of the Talk ledge, different every time; Ice sparkles with frost',
      'Meadow and Autumn: the leaves fade in and out; the leaves of the two styles no longer swap right after switching',
    ]],
    ['Prototype 9', [
      'Three region styles in Options → Looks: Stone (mountains, caves), Meadow (open fields) and City (towns, castles), each with a variant: Ice, Autumn, Slums',
      'Stone: rock slabs grind in and meet in dust; Meadow: tall grass grows in and the wind carries leaves; City: banners with a crest slide in on brass rods',
      'Talk portraits now come and go in the colours of Blood, Purple smoke, Dirty parchment and Witchfire (Witchfire glowed orange before)',
    ]],
    ['Prototype 8', [
      'Players\' phones → Pace → Movement: the whole group walks their speed once, then waits; Movement again (or Next round) hands it out anew',
      'Character card → Movement: the character\'s own speed, and extra moves (Cunning Action, Step of the Wind …) as buttons on the phone next to Dash',
      'The phones no longer buzz; a message on the controller sits under the status instead of over the buttons',
    ]],
    ['Prototype 7', [
      'Options → Looks: one table style for a new map, Talk, the turn order and the round\'s banner; any part can have its own',
      'Four new styles: Blood, Purple smoke, Dirty parchment and Witchfire (Ink, Smoke, Parchment and Embers in other colours)',
      'Options → Initiative: everything about the turn order and the round in one place; the Initiative panel has one Options button for it',
      'A token keeps its size and sharpness after a step from a phone; the only animation left is the slide',
    ]],
    ['Prototype 6', [
      'While a turn order runs (shown on the TV or not), only the player whose turn it is moves from the phone',
      'A fight leaves a trace: a dot on every square walked this turn and the feet at the token; every second diagonal step costs 10 ft',
      'Your turn on the phone: the screen\'s edge pulses in your colour, a buzz and "Your turn"',
      'The phone\'s Ping works; turning and doors are gone from the phones; Initiative: a Player button puts players back into the turn order',
    ]],
    ['Prototype 5', [
      'Build tools (Map, Effects, Assets, Walls, Map notes) show the whole map with its light and effects, also beyond the TV\'s edge; only a light veil off the table',
      'Effects off the table move more slowly, and stand still when zoomed far out; Options → Performance switches it off',
    ]],
    ['Prototype 4', [
      'Doors while playing: a lock on the map in every Play tool (Select, Tokens, Fog, Party, Spells); a click asks "Open the door?" Yes / No',
      'The party\'s marker is a badge that shows on any map, and can be dragged in every Play tool',
      'Players\' phones no longer open doors (the GM can allow it in Players\' phones)',
    ]],
    ['Prototype 3', [
      'A phone step really slides now (the TV re-attached every token on every change, which cancelled it)',
      'Players\' phones: switched off is off for everything; doors only on your turn in a fight; a second phone is no second turn; a foe the players have not met is "??" on the phone',
      'A player\'s code can no longer push the GM\'s phone out of the device list; a phone that drops out keeps its character for a minute',
      'Report a problem: keys, tokens and codes are taken out of the settings in the report',
    ]],
    ['Prototype 2', [
      'The phone has a stick: push, let go, one square. While you push, the table shows an arrow in your colour and the square you would land on (red: blocked)',
      'Your seat: the TV\'s top edge glows, push the stick toward it once; "up" on the phone is then away from you on the table (Seat button to do it again)',
      'A phone step slides the token; no emotes, no token file name, no map name on the phones, no Party tab',
    ]],
    ['Prototype 1', [
      'Players\' phones: Toolbox → Players\' phones. A QR code on the TV, the player picks their character, and a D-pad on the phone moves its token: not through walls, closed doors or other tokens',
      'In a fight only on your turn, the speed per turn, Dash once; outside one free, or paused by the GM, or a rest between steps',
      'Each token gets an eye: a carried party light with the character card\'s darkvision (the light you give it); doors next to the token open from the phone; turn, ping and emotes',
      'Built on Beta 4.11.7; square grids only for now',
    ]],
  ];

  const p = (...c) => h('p', {}, ...c);
  const li = (...c) => h('li', {}, ...c);
  const b = (t) => h('b', {}, t);
  const kbd = (t) => h('kbd', {}, t);

  async function startTab() {
    const item = (...c) => h('li', {}, ...c);
    const s = (typeof App === 'object' && App.state) || await ts.state().catch(() => null); // (YQ13: at once, without the loader)
    const v = s && s.view;
    const camps = await ts.cmd('campaign.list').then((r) => (r && r.ok ? r.campaigns : null)).catch(() => null); // (YQ27.5)
    // Prototype 26: a checklist; what is ticked is remembered on this computer
    let done = new Set();
    try { done = new Set(JSON.parse(localStorage.getItem('guideFirstEvening') || '[]')); } catch {}
    const li = (id, ...c) => { // (each step has a name of its own, so a step added later starts unticked)
      const box = h('input', { type: 'checkbox', 'aria-label': 'Done' });
      box.checked = done.has(id);
      const item = h('li', { class: `guide-check${box.checked ? ' done' : ''}` }, h('label', {}, box, h('span', {}, ...c)));
      box.addEventListener('change', () => {
        if (box.checked) done.add(id); else done.delete(id);
        item.classList.toggle('done', box.checked);
        try { localStorage.setItem('guideFirstEvening', JSON.stringify([...done])); } catch {}
      });
      return item;
    };
    return h('div', { class: 'guide-text' },
      h('h3', {}, 'Your first evening'),
      h('ul', { class: 'guide-checks' },
        li('screens', b('Two screens. '), 'Tablescape runs on your laptop; the table shows on a TV lying flat (or a projector). ', b('Tablescape settings → TV'), ' picks the TV and opens the table there. With one screen only, the table opens as a window, so you can try everything.'),
        li('inch', b('One inch is one inch. '), 'Hold a bank card against the TV and match the outline (Tablescape settings → TV → Calibrate). The grid then fits your miniatures: one square is one inch.'),
        li('campaign', b('A campaign has chapters, chapters have maps. '), 'Pick a demo campaign on the home screen, press ', b('Prepare the maps'), ', pick a map, and press ', kbd('T'), ' to send it to the table. What you prepare stays on your screen until you send it.',
          camps && !camps.some((c) => /Demo/.test(c.name || '')) && typeof TransferUI === 'object' ? h('button', { class: 'btn small guide-demo', onclick: (e) => { e.preventDefault(); close(); TransferUI.importDemo(); } }, iconEl('plus'), 'Add the demo campaigns') : null), // (YQ27.5: when the demo was deleted)
        li('players', b('Players and their cards. '), 'Home screen → ', b('Players'), ': one card per player. The card\'s ', b('Map token'), ' is their token on the map.'), // (YV9)
        li('phones', b('Phones. '), 'Toolbox → ', b('Player phones'), ' → ', b('Join code'), '. Each player scans it and picks a character.'),
        li('fight', b('A fight. '), 'Toolbox → ', b('Initiative'), ', give everyone a number, then ', b('Start the fight'), '.'),
        li('rail', b('The rail on the left. '), 'Build tools on top, Play tools below. Hover a button for what it does and its key; right-click anything on the map for its menu.'),
        li('sound', b('Sound. '), 'Tablescape settings → Sound picks the speakers, one for ambience and music, one for effects. Spotify is optional and needs Premium.'),
        li('minis', b('Minis or tokens: both work. '), 'Put your miniatures on the TV, or place tokens on the map, or mix them. The players can move their own tokens from their phones. Everything else is cardboard, dice and people around the TV.')), // (YV9, YU20.1)
      h('h3', {}, 'While you play'),
      h('ul', { class: 'guide-list' },
        item(b('Fog '), '(', kbd('R'), ' / ', kbd('C'), '): reveal with a brush, a rectangle or a whole room (rooms need walls). The party marker (', kbd('U'), ') reveals what it sees by itself.'),
        item(b('Snapshots '), 'keep how a map looks (its picture, assets, effects, lights and weather; not tokens, fog or doors) and play it back with a transition: ', kbd('F1'), ' – ', kbd('F8'), '.'),
        item(b('Screen effects '), 'cover the whole table, with sound (earthquake, explosion, blood, gas): Toolbox → Screen effects, starred ones with ', kbd('Shift'), ' + a number.'),
        item(b('The hotbar '), 'above the map bar: drag tokens, assets, sounds and maps onto it; ', kbd('1'), ' – ', kbd('0'), ' use them.'),
        item(b('Blackout '), '(', kbd('B'), ') hides the table while you move things; Break puts a dial on the table.'),
        item(b('Floors '), 'stack maps over each other: the floor below shows through the see-through parts of the picture. Floors at the top right lists them: a click picks one, a double-click goes there, a drag moves it up or down, a right-click has the rest. The arrows beside the table preview (', kbd('PageUp'), ' / ', kbd('PageDown'), ') go up and down; the table comes along when it shows the floor you are on. Transition & depth sets how the table moves between floors (Ascend, Fade or Instant) and how the floors below look.')), // (Floors)
      v ? h('p', { class: 'hint' }, `Table: ${v.windowed ? 'as a window on this screen (no second screen found)' : `${v.world.w}×${v.world.h} on the TV`}${v.calibrated ? ', calibrated' : ', size from the diagonal: calibrate it'}.`) : null);
  }

  async function filesTab() {
    const s = (typeof App === 'object' && App.state) || await ts.state().catch(() => null); // (YQ13: at once, without the loader)
    const root = s && s.view && s.view.libraryRoot;
    const folders = [
      ['Maps', 'Battle maps: pictures or videos (webm, mp4)'], ['Tokens', 'NPCs and monsters, round or cut out (png with transparency)'],
      ['Assets', 'Trees, rocks, furniture, traps; animated ones (webm with transparency) in Assets/Animated. Living trees come with Tablescape: they move in the wind'], ['Effects/Overlays', 'Rain, fog, embers over the whole table'],
      ['Audio', 'Ambience, Music, SFX'], ['Portraits', 'NPC faces for conversations'], ['Handouts', 'Letters and pictures to show the players'], ['Tiles', 'Seamless floors for drawn maps (Tablescape brings over a hundred)'], ['Campaigns', 'Your campaigns: one folder each, with backups inside'],
    ];
    return h('div', { class: 'guide-text' },
      h('h3', {}, 'The library'),
      p('Everything Tablescape shows lives in one folder, the library. Put your own files into its folders, or drop them onto the map or the library drawer (', kbd('L'), '): they are copied in.'),
      p('A click on a map, a handout, a portrait or an overlay shows it big, with buttons for what to do with it. A token, an asset or a tile is in your hand: the map is next. A sound plays once.'), // (YR41)
      h('ul', { class: 'guide-list' }, // (YR49: the drawer itself)
        li(b('Ctrl-click '), 'tokens and portraits to pick several; put them on the Ready list at once.'),
        li(b('The tick '), 'on a picture puts it on this chapter\'s Ready list, the strip at the bottom of the library.'),
        li(b('The star '), 'keeps a file on the Starred shelf.'),
        li(b('Right-click '), 'a file to rename it, move it to another folder or delete it.')),
      root ? h('p', { class: 'guide-path' }, iconEl('folder'), h('code', {}, root), h('button', { class: 'btn small ghost', onclick: () => ts.library('open') }, 'Open')) : null,
      h('div', { class: 'guide-table' }, ...folders.map(([n, d]) => h('div', { class: 'guide-row' }, h('b', {}, n), h('span', {}, d)))),
      p('Tablescape settings → Library shows where the library is and can ', b('move'), ' it, to another disk for instance. A sync folder (OneDrive, Dropbox) works, but syncing while you play can make files busy for a moment.'),
      h('h3', {}, 'Animated assets'),
      p('An animated asset is prepared the first time a map uses it (the little maid runs along the top meanwhile). Tablescape settings → Performance → Performance checks lists them.'),
      h('h3', {}, 'Safety net'),
      h('ul', { class: 'guide-list' },
        li(b('Backups '), '(right-click a campaign, or Campaign settings → Campaign): a copy is made each time you open a campaign: the last 10 are kept, and one a day for two weeks and one a week for three months.'),
        li(b('Recently deleted '), 'on the home screen keeps deleted campaigns until you empty it.'),
        li(b('Missing files '), 'show in the Library as Missing, and in the chapter menu → Missing files, when a map, token or sound moved: point each at its new file.')));
  }

  const keyCols = () => h('div', { class: 'help-cols' }, ...KEYS().map(([title, rows]) => h('section', {}, h('h3', {}, title),
    ...rows.map(([k, d]) => h('div', { class: 'key-row' }, kbd(k), h('span', {}, d))))));
  // G6 (open point): the keys on one sheet of paper, to lie beside the laptop: a page of its own for the printer only
  function keySheet(on) { // (the sheet the printer gets; the self-test lays it out as a PDF to count its pages)
    const old = document.getElementById('print-sheet'); if (old) old.remove();
    document.body.classList.toggle('printing-keys', !!on);
    if (on) document.body.append(h('div', { id: 'print-sheet' }, h('h1', {}, 'Tablescape: keys'), keyCols()));
  }
  function printKeys() {
    keySheet(true);
    const done = () => { keySheet(false); window.removeEventListener('afterprint', done); };
    window.addEventListener('afterprint', done);
    setTimeout(() => { try { window.print(); } catch { done(); } }, 50);
  }
  function keysTab() {
    return h('div', { class: 'stack' },
      h('div', { class: 'keys-top' }, h('button', { class: 'btn small keys-print', 'data-tip': 'The keys on one page, to lie beside the laptop', onclick: printKeys }, iconEl('file-export'), 'Print')),
      keyCols());
  }

  // Prototype 25: Help: what every tool and panel can do that you cannot guess, in one searchable page (the "?" of a
  // panel opens it at that panel). The lists are the panels' own (Play.helpSections, App.helpSections).
  let helpQuery = ''; let helpAt = null;
  function helpTab() {
    const groups = [];
    try { if (typeof Play !== 'undefined' && Play.helpSections) groups.push(['Map screen', Play.helpSections()]); } catch { /* not on the map screen yet */ }
    try { if (typeof App !== 'undefined' && App.helpSections) groups.push(['Campaign settings', App.helpSections('camp')], ['Tablescape settings', App.helpSections('app')]); } catch { /* */ }
    const q = h('input', { type: 'search', class: 'guide-find', placeholder: 'Find …', value: helpQuery, 'aria-label': 'Find in the help', spellcheck: 'false' });
    const list = h('div', { class: 'guide-help' });
    const draw = () => {
      const t = helpQuery.trim().toLowerCase();
      const out = [];
      for (const [group, secs] of groups) {
        const hit = secs.map((x) => ({ title: x.title, tips: !t || x.title.toLowerCase().includes(t) ? x.tips : x.tips.filter((tip) => tip.toLowerCase().includes(t)) })).filter((x) => x.tips.length);
        if (!hit.length) continue;
        out.push(h('h3', { class: 'guide-help-group' }, group));
        out.push(h('div', { class: 'guide-help-cols' }, ...hit.map((x) => h('section', { dataset: { title: x.title.toLowerCase(), group: group.toLowerCase() } }, h('h4', {}, x.title), h('ul', { class: 'guide-list' }, ...x.tips.map((tip) => h('li', {}, tip)))))));
      }
      list.replaceChildren(...(out.length ? out : [h('p', { class: 'hint' }, t ? 'Nothing found.' : 'Open a campaign to see the help for the map tools.')]));
    };
    q.addEventListener('input', () => { helpQuery = q.value; draw(); });
    draw();
    const at = helpAt; helpAt = null;
    // (YQ11: "Tablescape settings › Tokens" finds its own group's Tokens, not the map's)
    const [atGroup, atTitle] = String(at || '').includes(' › ') ? String(at).toLowerCase().split(' › ') : [null, String(at || '').toLowerCase()];
    if (at) setTimeout(() => { const sec = list.querySelector(`section[data-title="${CSS.escape(atTitle)}"]${atGroup ? `[data-group="${CSS.escape(atGroup)}"]` : ''}`) || list.querySelector(`section[data-title="${CSS.escape(atTitle)}"]`); if (sec) { sec.scrollIntoView({ block: 'start' }); sec.classList.add('flash'); setTimeout(() => sec.classList.remove('flash'), 1700); } }, 30); // (YQ27.4: it glows and fades like other lit rows)
    else setTimeout(() => q.focus(), 30);
    return h('div', { class: 'guide-text guide-help-page' }, q, list); // (YQ27.6: the full width)
  }

  // G5 (open point): the newest version with its two or three highlights (the third part of an entry), every change
  // of it folded below; the older versions folded, one line each
  const newsList = (items) => h('ul', { class: 'guide-list' }, ...items.map((t) => li(t)));
  function newsTab() {
    const [ver, items, top] = NEWS[0];
    const now = h('section', { class: 'news-now' }, h('h3', {}, /^\d/.test(ver) ? `Tablescape ${ver}` : ver),
      ...(top && top.length ? [h('ul', { class: 'guide-list news-top' }, ...top.map((t) => li(t))),
        h('details', { class: 'news-fold' }, h('summary', {}, `All ${items.length} changes`), newsList(items))] : [newsList(items)]));
    const older = NEWS.slice(1).map(([v, its]) => h('details', { class: 'news-fold news-old' },
      h('summary', {}, v, h('span', { class: 'faint' }, ` · ${its.length}`)), newsList(its)));
    const rest = older.splice(9); // (YQ27.1: the last ten versions, the rest under one Older fold)
    if (rest.length) older.push(h('details', { class: 'news-fold news-rest' }, h('summary', {}, 'Older', h('span', { class: 'faint' }, ` · ${rest.length}`)), ...rest));
    return h('div', { class: 'guide-text news' }, now, h('div', { class: 'news-older' }, ...older));
  }
  // the highlights of a version (for the card after an update), or none
  const highlights = (label) => { const n = NEWS.find((x) => x[0] === label); return (n && n[2]) || []; };

  function problemTab() {
    const note = h('textarea', { class: 'guide-note', rows: 4, placeholder: 'What did you do, what happened, what did you expect? (optional)' });
    note.value = noteDraft;
    note.addEventListener('input', () => { noteDraft = note.value; });
    const out = h('p', { class: 'hint', hidden: true });
    const make = h('button', { class: 'btn primary', onclick: async () => {
      make.disabled = true;
      try {
        let r; try { r = await ts.app('report.make', { note: note.value }); } catch (err) { r = { ok: false, error: String((err && err.message) || err).replace(/^Error invoking remote method '[^']*': (Error: )?/, '') }; }
        out.hidden = false; // (YQ27.2: why it failed; the file by a button, not its path)
        if (r && r.ok) out.replaceChildren(`Written (${Math.max(1, Math.round(r.bytes / 1024))} KB). Add that file to your post in #bug-reports. `, h('button', { class: 'link-btn', onclick: () => ts.library('reveal', r.file) }, 'Show the file'));
        else out.textContent = `That did not work${r && r.error ? `: ${r.error}` : ''}. The log folder has what there is.`;
        if (r && r.ok) noteDraft = '';
      } finally { make.disabled = false; }
    } }, iconEl('package'), 'Make the report');
    const copyLog = h('button', { class: 'btn', onclick: async () => { const r = await ts.app('log.copy'); UI.toast(r && r.ok ? 'The last 250 lines of the log are copied: paste them into a message' : 'No log yet'); } }, iconEl('clipboard-copy'), 'Copy log');
    const openLog = h('button', { class: 'btn ghost', onclick: () => ts.app('log.open') }, iconEl('folder'), 'Log folder');
    const discord = h('button', { class: 'btn', onclick: () => ts.app('link.open', { to: 'discord' }) }, iconEl('logo-discord'), 'Open Discord');
    return h('div', { class: 'guide-text' },
      h('h3', {}, 'Something went wrong?'),
      p('Make the report: the log, your settings and the benchmark results in one zip file. Names, folders, passwords and codes are taken out, and no map or picture is in it; what you write below stays as you write it. The folder opens. Post the file in #bug-reports on the Tablescape Discord, with what you did and what you expected.'),
      note,
      h('div', { class: 'ctl-row' }, make, discord, copyLog, openLog),
      out,
      h('h3', {}, 'Things to know'),
      h('ul', { class: 'guide-list' },
        li('A window that stops (out of memory, a graphics driver) is loaded again by itself and says so. If the GM window keeps stopping, you are asked: Load it again or Quit. If that happens often, the report tells why.'),
        li('A stuttering TV: Tablescape settings → Performance: pick Light, Low or Potato PC. Under Performance checks, the benchmark measures the map on the TV; "Graphics card vs processor" keeps the better way of drawing animations.'),
        li('The table went dark when the TV was switched off: it comes back by itself when the TV does.'),
        li('A campaign or map shown as damaged: nothing was lost yet. A backup brings it back.')));
  }

  // Beta 3.0: About — Discord and Ko-fi, the license, privacy and credits
  function aboutTab() {
    const lic = h('pre', { class: 'guide-license', hidden: true });
    const licBtn = h('button', { class: 'link-btn', onclick: async () => {
      if (!lic.textContent) { const r = await ts.app('license'); lic.textContent = r && r.ok ? r.text : 'The license text is missing in this copy.'; }
      lic.hidden = !lic.hidden;
      licBtn.textContent = lic.hidden ? 'Read the full license' : 'Hide the license';
    } }, 'Read the full license');
    return h('div', { class: 'guide-text' },
      h('h3', {}, 'Tablescape'),
      p('Free and open source, made by a forever GM. Help, bug reports and ideas: on Discord. If Tablescape makes your table better, you can toss a coin on Ko-fi.'),
      h('div', { class: 'ctl-row' },
        h('button', { class: 'btn', onclick: () => ts.app('link.open', { to: 'discord' }) }, iconEl('logo-discord'), 'Discord'),
        h('button', { class: 'btn', onclick: () => ts.app('link.open', { to: 'kofi' }) }, iconEl('logo-kofi'), 'Toss a coin')),
      h('h3', {}, 'License'),
      p('Open source under the GNU General Public License, version 3: use it at any table, share it, change it. A changed version you pass on stays open source under the same license. The name and the logo are not part of it: give your own version its own name.'),
      h('div', { class: 'ctl-row' }, licBtn, h('button', { class: 'btn', onclick: () => ts.app('link.open', { to: 'code' }) }, iconEl('brand-github'), 'The code on GitHub')),
      lic,
      h('h3', {}, 'Privacy'),
      h('ul', { class: 'guide-list' },
        li('Tablescape collects nothing about you or your games and sends nothing to its maker.'),
        li('Phones and tablets connect over your own network, not over the internet.'),
        li('Spotify, IKEA, Govee and Philips Hue: your sign-ins and keys stay on this PC. Tablescape talks to those services only for the features you turn on.'),
        li('Updates: Tablescape asks GitHub whether there is a newer version.'),
        li('Report a problem writes a file on this PC. Names of people, campaigns, maps and files, folders, network addresses, keys and codes are taken out; Copy log does the same. It goes nowhere until you send it yourself.')),
      h('h3', {}, 'Credits'),
      h('ul', { class: 'guide-list' },
        li('Icons: Tabler Icons (MIT)'),
        li('Display font: Alegreya (SIL Open Font License)'),
        li('Table-style pictures: made with Midjourney and Grok'),
        li('Sound effects of the screen effects and the Soundboard, and the demo\'s music: made with Suno'),
        li('Built with Electron'),
        li('This work includes material taken from the System Reference Document 5.1 ("SRD 5.1") by Wizards of the Coast LLC and available at https://dnd.wizards.com/resources/systems-reference-document. The SRD 5.1 is licensed under the Creative Commons Attribution 4.0 International License available at https://creativecommons.org/licenses/by/4.0/legalcode.'),
        li('This work includes material from the System Reference Document 5.2.1 ("SRD 5.2.1") by Wizards of the Coast LLC, available at https://www.dndbeyond.com/srd. The SRD 5.2.1 is licensed under the Creative Commons Attribution 4.0 International License, available at https://creativecommons.org/licenses/by/4.0/legalcode.'),
        // 5 Dec 2026: the Pathfinder 2e ruleset: spell names, areas, ranks and condition names from the Player Core (ORC License)
        li('The Pathfinder 2e ruleset (spell names, areas, ranks, condition names) is licensed under the ORC License to be held in the Library of Congress and available online at various locations including paizo.com/orclicense, azoralaw.com/orclicense, and others. All warranties are disclaimed as set forth therein. ',
          h('br'), 'Attribution: This product is based on the following Licensed Material: Pathfinder Player Core © 2023 Paizo Inc., Designed by Logan Bonner, Jason Bulmahn, Stephen Radney-MacFarland, and Mark Seifter. Authors: Alexander Augunas, Kate Baker, Logan Bonner, Jason Bulmahn, Carlos Cabrera, Calder CaDavid, James Case, Eleanor Ferron, Steven Hammond, Joan Hong, Vanessa Hoskins, James Jacobs, Jenny Jarzabski, Erik Keith, Dustin Knight, Lyz Liddell, Luis Loza, Patchen Mortimer, Dennis Muldoon, Stephen Radney-MacFarland, Mikhail Rekun, David N. Ross, Michael Sayre, Mark Seifter, Kendra Leigh Speedling, Mark Thompson, Clark Valentine, Andrew White, Landon Winkler, and Linda Zayas-Palmer. ',
          h('br'), 'Reserved Material: Reserved Material elements in this product include all elements designated as Reserved Material under the ORC License. To avoid confusion, such items include: all trademarks, registered trademarks, proper nouns (characters, deities, locations, etc., as well as all adjectives, names, titles, and descriptive terms derived from proper nouns), artworks, characters, dialogue, locations, organizations, plots, storylines, and trade dress. ',
          h('br'), 'Expressly Designated Licensed Material: This product contains no Expressly Designated Licensed Material.'),
        li('Tablescape is an unofficial fan product, not made or endorsed by Wizards of the Coast, Paizo or R. Talsorian Games. Dungeons & Dragons and D&D are trademarks of Wizards of the Coast. Pathfinder and Starfinder are trademarks of Paizo Inc. Cyberpunk RED is a trademark of R. Talsorian Games.'),
        // 5 Dec 2026: the Cyberpunk RED ruleset: the disclaimer the Homebrew Content Policy asks for, in the form it gives
        li('The Cyberpunk RED ruleset is unofficial content provided under the Homebrew Content Policy of R. Talsorian Games and is not approved or endorsed by R. Talsorian Games. It refers to a game that is the property of R. Talsorian Games and its licensees; nothing in it is copied from their books.')));
  }

  const TABS = [['start', 'First evening', 'book'], ['files', 'Your files', 'folder'], ['keys', 'Keys', 'keyboard'], ['help', 'Help', 'help'], ['news', 'What\'s new', 'sparkles'], ['problem', 'Report a problem', 'lifebuoy'], ['about', 'About', 'info-circle']];
  async function fill(body) {
    const make = { start: startTab, files: filesTab, keys: keysTab, help: helpTab, news: newsTab, problem: problemTab, about: aboutTab }[tab] || keysTab;
    let ready = false; // (YQ13: the "…" only when a tab really takes a while, not a flash before every tab)
    const slow = setTimeout(() => { if (!ready && el) body.replaceChildren(UI.loader('…')); }, 200);
    const content = await make();
    ready = true; clearTimeout(slow);
    if (!el) return;
    body.innerHTML = '';
    body.append(content);
  }
  function open(which, section) {
    if (which && TABS.some(([id]) => id === which)) tab = which;
    if (which === 'help') { helpAt = section || null; if (section) helpQuery = ''; } // (Prototype 25: a panel's "?" opens Help at that panel)
    if (el) { el.remove(); el = null; }
    const body = h('div', { class: 'guide-body' });
    const tabs = h('div', { class: 'guide-tabs', role: 'tablist' });
    const draw = () => { tabs.replaceChildren(...TABS.map(([id, label, icon]) => h('button', { class: `guide-tab ${id === tab ? 'on' : ''}`, role: 'tab', 'aria-selected': id === tab, onclick: () => { tab = id; draw(); fill(body); } }, iconEl(icon), label))); };
    draw();
    tabs.addEventListener('keydown', (e) => { // (YQ27.3: Left and Right go through the tabs)
      if (e.key !== 'ArrowLeft' && e.key !== 'ArrowRight') return;
      e.preventDefault(); const i = TABS.findIndex(([id]) => id === tab); tab = TABS[(i + (e.key === 'ArrowRight' ? 1 : TABS.length - 1)) % TABS.length][0];
      draw(); fill(body); const on = tabs.querySelector('.guide-tab.on'); if (on) on.focus();
    });
    const ver = h('span', { class: 'help-ver' });
    // Prototype 20: the version, and updates from GitHub
    const upd = h('button', { class: 'link-btn help-upd' });
    // (YA36) the start screen's words, and Install / Restart now right here
    const updAct = h('button', { class: 'btn small help-upd-act', hidden: true });
    const updAgain = () => setTimeout(() => ts.app('about').then((a) => a && showUpd(a.update)).catch(() => {}), 2500);
    const showUpd = (u) => {
      const st = (u && u.status) || 'off'; const nm = (u && (u.label || u.version)) || 'The update';
      const dlFail = st === 'error' && u.failed === 'download';
      const UPD = { idle: 'Check for updates', latest: 'Up to date · check again', checking: 'Looking …', available: `${nm} is available`, downloading: `${nm} · ${(u && u.percent) || 0} %`, ready: `${nm} is ready`, error: dlFail ? 'The download stopped' : 'Couldn\'t check for updates · try again', off: '' };
      upd.hidden = st === 'off'; upd.textContent = UPD[st] || ''; upd.dataset.tip = st === 'error' && u.error ? u.error : '';
      upd.disabled = ['checking', 'available', 'downloading', 'ready'].includes(st) || dlFail;
      const act = st === 'available' ? ['Install', 'download', () => ts.app('update.download')]
        : dlFail ? ['Try again', 'refresh', () => ts.app('update.download')]
          : st === 'ready' ? ['Restart now', 'refresh', async () => {
            const live = typeof App === 'object' && App.state && App.state.campaign && App.state.campaign.session; // (YA27: mid-session it asks first)
            if (live && !(await UI.confirm('Restart now?', 'The session ends and the table closes until Tablescape is back.', { ok: 'Restart now', danger: true }))) return;
            return ts.app('update.install');
          }] : null;
      updAct.hidden = !act;
      if (act) { updAct.replaceChildren(iconEl(act[1]), act[0]); updAct.onclick = async () => { const r = await act[2](); if (r && r.ok === false) UI.toast('That did not work', { kind: 'error' }); updAgain(); }; }
    };
    upd.onclick = async () => { const r = await ts.app('update.check'); if (r && !r.ok && r.error) UI.toast(r.error); updAgain(); };
    updLive = showUpd; // (YQ28.2: the line follows the live state, as the start screen does)
    ts.app('about').then((a) => { if (a) { ver.textContent = `Tablescape ${a.label} (${a.version})`; showUpd(a.update); } }).catch(() => {});
    el = h('div', { class: 'modal-back help guide', onpointerdown: (e) => { if (e.target === el) close(); } },
      h('div', { class: 'help-sheet' },
        h('div', { class: 'guide-head' }, h('h2', {}, 'Guide'), tabs, h('button', { class: 'icon-btn', 'aria-label': 'Close', 'data-tip': 'Close', 'data-key': 'Esc', onclick: close }, iconEl('x'))), // (YS23.3: the ✕ says Esc; no line of words at the foot)
        body,
        h('div', { class: 'help-foot' }, ver, upd, updAct, h('span', { class: 'grow' })))); // (YQ27.3: no explanation in the foot)
    document.body.append(el);
    fill(body);
    window.dispatchEvent(new Event('ts-panels')); // (YQ11: the rail's Guide is lit while open)
  }
  let updLive = null;
  function close() { if (el) { UI.leave(el); el = null; /* (YS23.1: it fades out) */ updLive = null; window.dispatchEvent(new Event('ts-panels')); } }
  const isOpen = () => !!el;
  return { open, close, isOpen, update: (u) => { if (updLive && el && u) updLive(u); }, get KEYS() { return KEYS(); }, NEWS, keySheet, highlights, get tab() { return tab; } };
})();
