// The app's own icons (22 Dec 2026, Glinn: "Two tone line looks great, I'd like to have them everywhere"): the lines as
// before, and one part in the accent colour. scripts/build-icons.js puts this into src/renderer/icons.js.
//   TONE  the outline stays Tabler's. A number: that line's shape is filled (the lines counted from 0 as
//         `node scripts/build-icons.js --lines <name>` lists them); 's2': line 2 itself takes the colour; 'M…': a shape of its own.
//         Not in here, on purpose: signs (arrows, x, plus, check, chevrons …), the shapes to pick, and what is filled
//         when it is ON (star, heart, pin, bookmark).
//   OWN   drawn by hand: f the coloured shape (holes by even-odd), o the lines; c the same for Cyberpunk RED where that is
//         another picture. was: the icon the old look shows, for a name Tabler does not have.
const half = 'M12 3a9 9 0 0 1 0 18z';
const boxTop = 'M12 12 20 7.5 12 3 4 7.5z';
const TONE = {
  cpu: [1], book: ['M3 6a9 9 0 0 1 9 0v13a9 9 0 0 0-9 0z'], lifebuoy: [0], package: [boxTop], 'alphabet-runes': [2], galaxy: ['s2'],
  window: ['M5 12.500h14V20a1 1 0 0 1-1 1H6a1 1 0 0 1-1-1z'], 'waves-electricity': ['s3'], 'cloud-up': ['s1', 's2'], fountain: [4], iceberg: [0], spider: [6],
  'sparkles-2': [1], wheat: [2], 'droplet-half-2': ['M5 14h14a7 7 0 0 1-14 0z'], volcano: ['s3'], 'ripple-down': ['s3', 's4'], bubble: [0], haze: [5], 'scuba-mask': [0],
  cone: [0], sparkle: [0], 'bulb-off': ['s8'], meteor: [1], 'ripple-up': ['s3', 's4'], mountain: [0], wifi: ['s0', 's1'], router: [0], stars: [2], key: [0], armchair: [0],
  power: ['s1'], 'device-mobile': ['M8.500 6.500h7v9.500h-7z'], 'device-tablet': ['M7.500 5.500h9V15h-9z'], qrcode: [0, 2, 4], 'layout-board': ['M12 4h7a1 1 0 0 1 1 1v10h-8z'],
  'access-point': ['s1', 's3'], 'wifi-off': ['s6'], 'drag-drop': [1], 'hand-click': ['s0'], 'pointer-off': ['s2'], 'user-question': [0], 'screen-share': ['s4', 's5'], cards: [0],
  presentation: ['s4'], 'id-badge-2': [0], ear: ['s1'], language: ['s3', 's4'], 'color-swatch': [0], 'user-x': [0], 'cloud-down': ['s1', 's2'],
  'device-desktop': ['M5.500 6.500h13v7h-13z'], home: [2], pointer: [0], 'cloud-fog': [0], target: ['s1'], photo: ['M3.500 16.500 8 12c.9-.9 2.100-.9 3 0l8 8H6.500a3 3 0 0 1-3-3z'], 'stack-2': [0],
  'grid-4x4': ['M12 6h6v6h-6z'], volume: [2], 'volume-off': ['s6'], movie: ['M8 12h8v8H8z'], 'device-tv': ['M5.500 9.500h13v8h-13z'], help: ['s1', 's2'], eye: [0], 'eye-off': ['s3'], trash: [3], copy: [0],
  'player-play': [0], cast: ['s1', 's2'], brush: [0], settings: [1], folder: ['M3 10.500h18V17a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2z'], search: [0], pencil: [0], 'dice-5': ['s1', 's2', 's3', 's4', 's5'],
  music: [0, 1], sparkles: [2], user: [0], 'credit-card': ['s1'], 'alert-triangle': [1], 'screen-share-off': ['s4', 's5'], keyboard: ['M8 14h8v2H8z'], 'focus-2': ['s0'], 'ruler-2': [0], 'book-2': [0],
  'map-pin': [0], 'layout-grid': [0], 'player-pause': [0, 1], bolt: [0], droplet: [0], skull: [0], ghost: [0], sun: [0], brain: [0],
  cloud: [0], leaf: [1], moon: [0], line: [0, 1], 'user-circle': [1], campfire: [2], candle: [1], bug: [1], ripple: ['s1'], plant: [0], grain: ['s1', 's4', 's5'], 'circle-off': ['s2'],
  'cloud-rain': ['s1', 's2', 's3', 's4'], 'cloud-storm': ['s1'], flame: [0], lock: [0], 'lock-open': [0], eraser: [0], bulb: [5], hexagons: [0], hourglass: [2], 'ruler-measure': [0], 'zoom-in': [0], users: [0],
  'adjustments-horizontal': [0, 3, 6], palette: [0], clock: ['s1'], bookmarks: [0], tag: [1], 'flip-vertical': [2], spray: [0], 'circle-half-2': [half], gauge: ['s1', 's2'],
  resize: ['M4 12h7a1 1 0 0 1 1 1v7H5a1 1 0 0 1-1-1z'], category: [1], 'star-off': ['s0'], box: [boxTop], 'building-castle': [0], 'volume-3': [0], 'chess-rook': [0], 'user-plus': [0], ballpen: [1],
  'circle-number-1': ['s1'], note: [1], heartbeat: ['s2'], 'player-stop': [0], 'player-track-next': [0, 1], swords: [0], tools: [0], shadow: [half], messages: [0], 'list-numbers': ['s3', 's4'], coffee: [3],
  'window-off': ['s6'], umbrella: [0], route: [0, 1], world: ['M12 3c-3.200 5.500-3.200 12.500 0 18 3.200-5.500 3.200-12.500 0-18z'], message: [2], backpack: [2], flag: [0], 'building-community': [0], tower: [1], anchor: [4], sailboat: [2], tent: [0], beer: [0], 'building-church': [1],
  'building-monument': [0], 'building-bridge': ['s3'], pick: [1], diamond: [0], crown: [0], 'building-store': [3], door: [2], mist: ['s2', 's5'], 'focus-centered': ['s0'], 'zoom-out': [0], speakerphone: [2],
  'flip-horizontal': [2], 'user-check': [0], 'player-skip-back': [0], 'player-skip-forward': [0], 'device-floppy': [1], tornado: ['s2'], wind: ['s1'], flower: [0], 'door-enter': ['s3', 's4', 's5'],
  vector: [0, 1, 2, 3], 'file-import': ['s2', 's3'], 'eye-check': [0], beach: [1], flask: ['M8.600 14h6.800L18 20a.7.7 0 0 1-.5 1h-11a.7.7 0 0 1-.5-1z'], 'app-window': ['s1', 's2'], helmet: [1], 'sun-high': [0], 'lamp-2': [2],
  car: [0, 1], barrel: [0], 'sign-right': [3],
  notes: ['s1', 's2', 's3'], 'clock-edit': [2], 'file-export': ['s2', 's3'], sunrise: [4], sunset: [4], polygon: [0, 1, 2, 3], 'building-arch': [2], 'transition-right': [1], 'drag-drop-2': [0], 'sun-moon': [1], 'hand-move': [0],
  'file-search': [2], history: ['s0'], 'clipboard-copy': [6], 'circle-check': ['s1'], 'info-circle': ['s1', 's2'], restore: ['s2'], 'sun-low': [0], 'color-picker': [1], 'zoom-scan': [0], brightness: [half], contrast: [1],
  temperature: [0], 'color-filter': [2], adjustments: [0, 3, 6], biohazard: [0], droplets: [2], bomb: [0], 'clock-pause': ['s2', 's3'], dragon: [2], confetti: [9], flare: [0], keyframes: [0], 'folder-plus': ['s1', 's2'],
  'picture-in-picture': [1], 'users-group': [0, 2, 4], playlist: [0], 'playlist-add': ['s3', 's4'], disc: ['s1'], link: ['s0'], unlink: ['s1'], 'external-link': ['s1', 's2'], magnet: [0], walk: [0], 'device-speaker': [1], devices: [0],
  'music-search': [0], list: ['s3', 's4', 's5'], logout: ['s1', 's2'], 'player-track-prev': [0, 1], 'volume-2': [1], 'eye-bolt': [0], lamp: [2], 'moon-stars': [0], 'chart-pie': [1], 'heart-broken': [0], 'target-arrow': [0],
  'user-off': ['s4'], 'file-alert': ['s2', 's3'], calendar: ['M4 7a2 2 0 0 1 2-2h12a2 2 0 0 1 2 2v4H4z'], 'circle-x': ['s1', 's2'], checklist: ['s1'], 'sort-descending': ['s3', 's4'], shield: ['M12 3a12 12 0 0 0 8.500 3A12 12 0 0 1 12 21z'],
  'column-insert-right': [0], 'table-import': ['s3', 's4'], 'table-export': ['s3', 's4'], 'clipboard-text': [1], 'users-minus': [0], tags: [0], table: ['M3 10V5a2 2 0 0 1 2-2h14a2 2 0 0 1 2 2v5z'], books: [1], camera: [1],
  download: ['s1', 's2'], 'cloud-off': ['s2'], send: [1], 'brightness-up': [0], 'brightness-down': [0], run: [0], 'device-gamepad-2': [0], 'user-edit': [0], compass: [0], feather: [1], bat: [0], butterfly: [0], fish: [1],
  paw: [0], 'topology-star': [4], 'file-text': ['s2', 's3', 's4'], 'git-fork': [0], 'plug-connected': [1], 'plug-connected-x': [2], 'device-cctv': [1], crosshair: ['s4', 's5'], radar: [0], truck: [0, 1], motorbike: [0, 1],
  plane: [0], 'car-crash': [0], pentagram: [1], pray: [0], medal: [3], 'shield-heart': [1], 'shield-check': ['s1'], bone: [0],
};
const OWN = {
  'map-2': {
    f: 'M5.400 16.200 9 9.400l2.200 3.600 1.300-1.600 2.700 5.200c-2.600.4-6-1.400-9.800-.4z',
    o: 'M3 5.400C6 3.600 9 3.600 12 5s6 1.400 9 0v13.600c-3 1.800-6 1.800-9 .4s-6-1.400-9 0zM14.600 8.600l3 3M17.600 8.600l-3 3',
    c: { f: 'M15.600 5.400a3.400 3.400 0 0 1 3.400 3.400c0 2.400-3.400 5.800-3.400 5.800s-3.400-3.400-3.400-5.800a3.400 3.400 0 0 1 3.400-3.400zM15.600 7.700a1.100 1.100 0 1 0 0 2.200 1.100 1.100 0 0 0 0-2.200z',
      o: 'M6 3h15v13.600L16.600 21H3V6zM3 11.200h5.600l3 3.400V21M8.600 11.200V3' } },
  'tool-fx': { was: 'flame',
    f: 'M12.400 1.800c.3 2.400 4.100 4 4.100 7.600a4.500 4.500 0 0 1-9 0c0-1.700.8-2.900 1.900-3.800.1 1.200.6 1.900 1.200 2.200-.1-2.400.4-4.400 1.800-6z',
    o: 'M7.600 15.400h8.800l-1.500 3H9.100zM10.800 18.600v3.200h2.400v-3.200',
    c: { f: 'M12.600 1.400c.2 2 3.900 3.300 3.900 6.700 0 1-.3 1.700-.7 2.300H8.200c-.4-.6-.7-1.300-.7-2.200 0-1.500.8-2.500 1.700-3.300.1 1 .5 1.600 1 1.900 0-2.100.8-4 2.400-5.400z',
      o: 'M6.400 11.600v10h11.200v-10M4.600 11.600h14.800M6.400 16.600h11.200' } },
  'tool-tokens': { was: 'user-plus',
    f: 'M7 9.600h10v2.600H7z',
    o: 'M12 3.200c4.200 0 6.800 3 6.800 7.200v6L12 21.600l-6.800-5.200v-6c0-4.200 2.600-7.200 6.800-7.200zM12 13.600v5M12 3.200V1.600M9 15.600v.01M15 15.600v.01',
    c: { f: 'M3.800 8.400h16.400l-1.800 4.400h-4.600L12 11.400l-1.800 1.400H5.600z',
      o: 'M5.600 8v-.4c.6-3 3-5 6.400-5s5.800 2 6.400 5V8M5.600 13.600v1.200l2.600 2.800v3.800M18.400 13.600v1.200l-2.600 2.800v3.800M10.600 17.600h2.800' } },
  'tool-tactical': { was: 'crosshair',
    f: 'M6.400 12.400h11.200V16H6.400z',
    o: 'M8.400 8h7.200l2 2.600v8.200l-2 2.800H8.400l-2-2.800v-8.200zM9.800 8V5h4.400v3M14.200 5h3.600l1.800 4.400M5 4.600a2 2 0 1 0 4 0 2 2 0 1 0-4 0' },
  'tool-ambience': { was: 'volume',
    f: 'M15.500 8.200 20.500 5v14l-5-3.200z',
    o: 'M15.500 8.200 20.500 5v14l-5-3.200c-7 1.200-12-2-12-8.800M15.500 8.200c-3.600.6-5.600-.2-6.500-2.700M2.400 7.300 9.800 5M11 8.400l-.6 7.300',
    c: { f: 'M12 11.200a3.600 3.600 0 1 0 0 7.200 3.600 3.600 0 0 0 0-7.200z', o: 'M5.500 2.500h13v19h-13zM10.400 6.600a1.600 1.600 0 1 0 3.200 0 1.600 1.600 0 1 0-3.200 0M12 11.200a3.600 3.600 0 1 0 0 7.200 3.600 3.600 0 0 0 0-7.200z' } },
  'tool-guide': { was: 'keyboard',
    f: 'M12 6.500c2.500-1.700 5.500-2 9-1.500v13.500c-3.500-.5-6.500 0-9 1.500z',
    o: 'M12 6.500C9.500 4.800 6.500 4.500 3 5v13.500c3.500-.5 6.500 0 9 1.500 2.500-1.500 5.500-2 9-1.500V5c-3.500-.5-6.500-.2-9 1.500zM12 6.500V20M5.800 9c1.200 0 2.300.1 3.400.5M5.800 12.500c1.200 0 2.300.1 3.400.5' },
  trees: {
    f: 'M9.500 2.500 14.500 9.500h-2l3.500 5.500H3l3.500-5.500h-2z',
    o: 'M9.500 2.500 14.500 9.500h-2l3.500 5.500H3l3.500-5.500h-2zM9.500 15v6M3 21h18M15 21c0-2 1.300-3.300 3-3.300s3 1.300 3 3.300',
    c: { f: 'M17.500 9.500 21 20.500h-7z', o: 'M17.500 9.500 21 20.500h-7zM15.900 15h3.200M2.800 10H12.200v10.500H2.800zM2.800 10l9.400 10.500M12.200 10 2.800 20.500' } },
  wall: {
    f: 'M9.300 20.500v-3.800a2.700 2.700 0 0 1 5.400 0v3.800z',
    o: 'M3.500 20.500v-14h3.600v3h3.200v-3h3.400v3h3.200v-3h3.600v14zM6.400 13h2.800M14.800 13h2.800',
    c: { f: 'M4 17.500l4.300-7.500h3.900l-4.300 7.500zM11.800 17.500l4.300-7.500H20l-4.300 7.500z', o: 'M3 8.500h18V19H3zM6.500 19v2.500M17.500 19v2.500M6.500 8.500V4.500M17.500 8.500V4.500' } },
  briefcase: {
    f: 'M9.800 9.300h4.400v4.900H9.800z',
    o: 'M3.500 11V8.500a4 4 0 0 1 4-4h9a4 4 0 0 1 4 4V11M9.800 11H3.500v9h17v-9h-6.300M9.800 9.300h4.400v4.900H9.800z',
    c: { f: 'M3.500 12h17v3.200h-17z', o: 'M3.500 8.500h17V20h-17zM9 8.500V5h6v3.500M12 12v3.200' } },
  wand: {
    f: 'M16.800 2 21.600 5.400 20 10.600 14.600 11.200 12.600 5.800z',
    o: 'M13.200 10.600 3.600 21M6.400 4v4.400M4.200 6.200h4.400M18.600 15.400v4M16.600 17.400h4' },
  script: {
    f: 'M14.700 11.600a2.100 2.100 0 1 0 0 4.200 2.100 2.100 0 0 0 0-4.200z',
    o: 'M5.600 6.800v10.400M18.400 6.800v10.400M9 10.200h3M9 13.400h2M5.300 3h13.400a1.900 1.900 0 0 1 0 3.800H5.300a1.900 1.900 0 0 1 0-3.800zM5.300 17.200h13.400a1.900 1.900 0 0 1 0 3.800H5.300a1.900 1.900 0 0 1 0-3.800z',
    c: { f: 'M7.600 6h8.800v8H7.600zM9.200 8v1.300h5.600V8zM9.200 10.800v1.300h3.400v-1.300z', o: 'M4.400 2.600h12.200l3 3v15.800H7.400l-3-3zM8 17.600h4.400M15.800 17.600v.01' } },
  dice: {
    f: 'M12 7.400 16.900 15.600H7.100z',
    o: 'M12 2 20.700 7v10L12 22 3.300 17V7zM12 7.400V2M7.100 15.600 3.300 7 12 7.400 20.700 7 16.900 15.600M12 7.400 16.900 15.600H7.100zM7.100 15.600 3.300 17M7.100 15.600 12 22l4.900-6.400 3.800 1.400',
    c: { f: 'M12 2 16.800 12.200 12 15.600 7.200 12.200z', o: 'M12 2 21 11.200v2.400L12 22l-9-8.400v-2.400zM7.200 12.200 3 11.200M16.800 12.200l4.200-1M12 15.600V22M12 2 7.200 12.200 12 15.600l4.800-3.400z' } },
};
module.exports = { TONE, OWN };
