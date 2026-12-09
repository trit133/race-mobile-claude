// Static game content: worlds, racers, kart parts, items, bosses.

export const WORLDS = [
  {
    id: 'meadow', name: 'Sunny Meadow', cup: 'Petal Cup', icon: '🌼',
    sky: ['#4cb8ff', '#c8f2ff'], horizon: '#9fe39a', fog: '#c8f2ff',
    road: '#8d8a99', road2: '#7f7c8c', line: '#f4f4f4', curb: ['#ff4d4d', '#ffffff'],
    off: '#56c84a', off2: '#44b03c', shoulder: '#e4c97c', fall: null,
    pano: 'hills', decor: ['tree', 'tree', 'bush', 'flower', 'mushroom'], hazard: 'cow',
    ambient: 'butterflies', music: { root: 60, scale: 'major', bpm: 138, seed: 11 },
    retroPal: ['#0f380f', '#306230', '#8bac0f', '#9bbc0f'],
  },
  {
    id: 'lava', name: 'Lava Peaks', cup: 'Ember Cup', icon: '🌋',
    sky: ['#1d0510', '#b8361e'], horizon: '#5a1a10', fog: '#7a2414',
    road: '#4b3f43', road2: '#3f3438', line: '#ffb000', curb: ['#ffb000', '#2b1b1b'],
    off: '#ff5a00', off2: '#ffb300', shoulder: '#3b2b28', fall: 'lava', bridge: '#8a5a2e',
    pano: 'volcano', decor: ['lavarock', 'vent', 'lavarock'], hazard: 'rock',
    ambient: 'embers', music: { root: 57, scale: 'minor', bpm: 150, seed: 23 },
    retroPal: ['#200808', '#702010', '#d06020', '#ffd080'],
  },
  {
    id: 'frozen', name: 'Frozen Fjords', cup: 'Frost Cup', icon: '❄️',
    sky: ['#7fa8f0', '#eaf6ff'], horizon: '#dceaf8', fog: '#eaf6ff',
    road: '#9db2c7', road2: '#90a6bc', line: '#ffffff', curb: ['#3a7bd5', '#ffffff'],
    off: '#f3faff', off2: '#dbe9f6', shoulder: '#c9dcee', fall: null, ice: '#bdf2ff',
    pano: 'peaks', decor: ['pine', 'pine', 'crystal', 'snowman'], hazard: 'penguin',
    ambient: 'snow', music: { root: 62, scale: 'dorian', bpm: 128, seed: 37 },
    retroPal: ['#1a1c3c', '#3c5c9c', '#8cb4e4', '#eef8ff'],
  },
  {
    id: 'neon', name: 'Neon City', cup: 'Circuit Cup', icon: '🌃',
    sky: ['#05001a', '#3a0d63'], horizon: '#1a0633', fog: '#2a0b4f',
    road: '#22223a', road2: '#1c1c31', line: '#00f0ff', curb: ['#ff2fd6', '#00f0ff'],
    off: '#101020', off2: '#181830', shoulder: '#2c2c44', fall: null,
    pano: 'city', decor: ['sign', 'lamp', 'sign', 'tower'], hazard: 'car',
    ambient: 'rain', music: { root: 52, scale: 'minor', bpm: 160, seed: 41 },
    retroPal: ['#120018', '#5a1080', '#e040c0', '#60f0ff'],
  },
  {
    id: 'jungle', name: 'Jungle Jamboree', cup: 'Vine Cup', icon: '🌴',
    sky: ['#45c9a0', '#e2ffb5'], horizon: '#2f8f3a', fog: '#bfeea8',
    road: '#b07a42', road2: '#a06c38', line: '#e8c27a', curb: ['#ffd23f', '#3a7d2b'],
    off: '#2c8c36', off2: '#237a2e', shoulder: '#6b8f2e', fall: null, mud: '#5c3b1c',
    pano: 'jungle', decor: ['palm', 'fern', 'totem', 'palm'], hazard: 'animal',
    ambient: 'fireflies', music: { root: 55, scale: 'mixolydian', bpm: 144, seed: 53 },
    retroPal: ['#102010', '#305020', '#80a040', '#e0f0a0'],
  },
  {
    id: 'sky', name: 'Sky Islands', cup: 'Cloud Cup', icon: '☁️',
    sky: ['#5aa8ff', '#ffffff'], horizon: '#d8ecff', fog: '#eef7ff',
    road: '#c9b48c', road2: '#bba57c', line: '#ffffff', curb: ['#ffffff', '#ffcc33'],
    off: '#d6ecff', off2: '#ffffff', shoulder: '#5fcf5f', fall: 'void',
    pano: 'clouds', decor: ['windmill', 'balloon'], hazard: 'wind',
    ambient: 'clouds', music: { root: 65, scale: 'lydian', bpm: 132, seed: 67 },
    retroPal: ['#203050', '#5070a0', '#a0c0e0', '#ffffff'],
  },
  {
    id: 'pirate', name: 'Pirate Cove', cup: 'Anchor Cup', icon: '🏴‍☠️',
    sky: ['#2f9dff', '#ffe7a8'], horizon: '#1f7fd1', fog: '#ffe7a8',
    road: '#b07a45', road2: '#8f5f33', line: '#5a3a1a', curb: ['#ffffff', '#d23b3b'],
    off: '#1f7fd1', off2: '#3ba0ee', shoulder: '#f1d78a', fall: 'water',
    pano: 'sea', decor: ['palm', 'barrel', 'crate', 'anchor'], hazard: 'cannon',
    ambient: 'gulls', music: { root: 58, scale: 'minor', bpm: 146, seed: 79 },
    retroPal: ['#201810', '#604020', '#c08040', '#f8e0a0'],
  },
  {
    id: 'rainbow', name: 'Rainbow Road', cup: 'Star Cup', icon: '🌈', secret: true,
    sky: ['#02000f', '#1d0a45'], horizon: '#120530', fog: '#1d0a45',
    road: '#ff4d6d', road2: '#ffffff', line: '#ffffff', curb: null,
    off: '#050018', off2: '#0c0430', shoulder: null, fall: 'void',
    pano: 'space', decor: [], hazard: 'meteor',
    ambient: 'stars', music: { root: 64, scale: 'major', bpm: 168, seed: 97 },
    retroPal: ['#100020', '#6020a0', '#ff60c0', '#ffffa0'],
  },
];

export const RAINBOW = ['#ff3b3b', '#ff9a2e', '#ffe93b', '#4cd94c', '#3bb6ff', '#7a5cff', '#d65cff'];

// Track variants per world: 0 easy, 1 medium, 2 hard, 3 retro.
export const TRACK_KINDS = [
  { key: 'easy', label: 'Easy', laps: 3 },
  { key: 'medium', label: 'Medium', laps: 3 },
  { key: 'hard', label: 'Hard', laps: 3 },
  { key: 'retro', label: 'Retro', laps: 3 },
];

const TRACK_NAMES = {
  meadow: ['Daisy Loop', 'Buttercup Bends', 'Bumblebee Twist', 'Pixel Pasture'],
  lava: ['Magma Run', 'Cinder Bridges', 'Caldera Chaos', 'Pixel Inferno'],
  frozen: ['Snowball Speedway', 'Glacier Glide', 'Avalanche Alley', 'Pixel Tundra'],
  neon: ['Downtown Dash', 'Laser Loop', 'Midnight Maze', 'Pixel Arcade'],
  jungle: ['Banana Bend', 'Mudslide Run', 'Canopy Chaos', 'Pixel Temple'],
  sky: ['Cloud Hop', 'Updraft Drive', 'Stratosphere', 'Pixel Heavens'],
  pirate: ['Boardwalk Blitz', 'Shipdeck Sprint', 'Cannon Cove', 'Pixel Seas'],
  rainbow: ['Prism Path', 'Spectrum Spiral', 'Starlight Gauntlet', 'Pixel Cosmos'],
};

export function trackId(worldIdx, kind) {
  return `${WORLDS[worldIdx].id}-${kind}`;
}

export function trackInfo(worldIdx, kind) {
  const w = WORLDS[worldIdx];
  return { id: trackId(worldIdx, kind), world: worldIdx, kind, name: TRACK_NAMES[w.id][kind], laps: TRACK_KINDS[kind].laps };
}

export const ALL_TRACKS = WORLDS.flatMap((_, wi) => [0, 1, 2, 3].map((k) => trackInfo(wi, k)));

// Stats are 1..5. Perks are handled in race.js.
export const CHARACTERS = [
  { id: 'blaze', name: 'Blaze', desc: 'Fire elemental. Perfectly balanced.', perk: 'Balanced all-rounder',
    stats: { speed: 3, accel: 3, weight: 3, handling: 3 }, price: 0, color: '#ff6b1a', paint: '#e8381c',
    voice: { pitch: 1.4, lines: ['Yippee!', 'Let it burn!', 'Oh no!'] } },
  { id: 'frost', name: 'Frost', desc: 'Ice powers. Never slips on ice.', perk: 'Full grip on ice',
    stats: { speed: 3, accel: 3, weight: 2, handling: 4 }, price: 100, color: '#8fe3ff', paint: '#3a8fe0',
    voice: { pitch: 1.6, lines: ['Chill!', 'Whoosh!', 'Brrr, no!'] } },
  { id: 'zippy', name: 'Zippy', desc: 'Lightweight speed demon.', perk: 'Fastest acceleration',
    stats: { speed: 2, accel: 5, weight: 1, handling: 4 }, price: 150, color: '#ffe23b', paint: '#2fc46b',
    voice: { pitch: 2.0, lines: ['Zoom zoom!', 'Wheee!', 'Whoa!'] } },
  { id: 'rocky', name: 'Rocky', desc: 'Heavy hitter made of stone.', perk: 'Smashes through obstacles',
    stats: { speed: 4, accel: 1, weight: 5, handling: 2 }, price: 200, color: '#9a948c', paint: '#6b5f55',
    voice: { pitch: 0.6, lines: ['Rock on!', 'Smash!', 'Ugh!'] } },
  { id: 'marco', name: 'Chef Marco', desc: 'Throws meatball pasta!', perk: 'Can roll Pasta Shots',
    stats: { speed: 3, accel: 3, weight: 4, handling: 2 }, price: 250, color: '#ffffff', paint: '#2e9e4f',
    voice: { pitch: 1.0, lines: ['Mamma mia!', 'Delizioso!', 'Oh no!'] } },
  { id: 'dj', name: 'DJ Beat', desc: 'Boost on the beat!', perk: 'Drift on the beat = bigger boost',
    stats: { speed: 3, accel: 4, weight: 2, handling: 3 }, price: 300, color: '#ff4fb8', paint: '#7a3cff',
    voice: { pitch: 1.2, lines: ['Drop it!', 'Yeah!', 'Record scratch!'] } },
  { id: 'whiskers', name: 'Capt. Whiskers', desc: 'Pirate cat with a grapple hook.', perk: 'Grapples racers ahead',
    stats: { speed: 4, accel: 3, weight: 3, handling: 2 }, price: 400, color: '#ff9a3b', paint: '#3a2a20',
    unlockAch: 'cup-pirate', voice: { pitch: 1.5, lines: ['Yarr!', 'Meow-za!', 'Hiss!'] } },
  { id: 'luna', name: 'Luna', desc: 'Mysterious space racer.', perk: 'Hover kart ignores rough terrain',
    stats: { speed: 3, accel: 3, weight: 3, handling: 3 }, price: 500, color: '#b18cff', paint: '#2a1d5c',
    unlockAch: 'rainbow-clear', voice: { pitch: 1.3, lines: ['To the stars!', 'Whoosh!', 'Eclipse!'] } },
];

export const CHASSIS = [
  { id: 'standard', name: 'Standard', mod: { speed: 0, accel: 0, weight: 0, handling: 0 }, price: 0 },
  { id: 'heavy', name: 'Heavy', mod: { speed: 1, accel: -1, weight: 2, handling: -1 }, price: 120 },
  { id: 'light', name: 'Lightweight', mod: { speed: -1, accel: 1, weight: -2, handling: 1 }, price: 80 },
  { id: 'hover', name: 'Hover', mod: { speed: 0, accel: 0, weight: -1, handling: 1 }, price: 200, perk: 'offroad' },
  { id: 'offroad', name: 'Off-road', mod: { speed: -1, accel: 0, weight: 1, handling: 0 }, price: 100, perk: 'offroad' },
];

export const WHEELS = [
  { id: 'standard', name: 'Standard', mod: { speed: 0, accel: 0, weight: 0, handling: 0 }, price: 0, color: '#222222', hub: '#cccccc', r: 3 },
  { id: 'speed', name: 'Speed', mod: { speed: 1, accel: -1, weight: 0, handling: 0 }, price: 100, color: '#1a1a1a', hub: '#ffcc00', r: 3 },
  { id: 'grip', name: 'Grip', mod: { speed: 0, accel: 0, weight: 0, handling: 1 }, price: 60, color: '#333344', hub: '#55ddff', r: 3, perk: 'ice' },
  { id: 'offroad', name: 'Off-road', mod: { speed: -1, accel: 0, weight: 1, handling: 0 }, price: 80, color: '#2a2018', hub: '#a0a0a0', r: 4, perk: 'offroad' },
  { id: 'rocket', name: 'Rocket', mod: { speed: 1, accel: 1, weight: -1, handling: -1 }, price: 200, color: '#401010', hub: '#ff4422', r: 3 },
  { id: 'roller', name: 'Roller', mod: { speed: -1, accel: 2, weight: -1, handling: 1 }, price: 50, color: '#ffffff', hub: '#ff66aa', r: 2 },
];

export const GLIDERS = [
  { id: 'classic', name: 'Classic Wing', price: 0, color: '#3aa0ff', glide: 1.0 },
  { id: 'parasol', name: 'Parasol', price: 50, color: '#ff6fb5', glide: 1.15 },
  { id: 'paper', name: 'Paper Plane', price: 80, color: '#ffffff', glide: 1.1 },
  { id: 'bat', name: 'Bat Wing', price: 120, color: '#5a2a7a', glide: 1.25 },
];

export const PAINTS = ['#e8381c', '#3a8fe0', '#2fc46b', '#ffcc22', '#7a3cff', '#ff4fb8', '#222233', '#f4f4f4', '#ff8a1e', '#19c8c8'];

export const DECALS = [
  { id: 'none', name: 'None', price: 0 },
  { id: 'stripes', name: 'Racing Stripes', price: 50 },
  { id: 'flames', name: 'Flames', price: 50 },
  { id: 'stars', name: 'Stars', price: 50 },
  { id: 'checker', name: 'Checker', price: 50 },
];

export const HORNS = [
  { id: 'honk', name: 'Honk', price: 0 },
  { id: 'beep', name: 'Beep-Beep', price: 30 },
  { id: 'duck', name: 'Rubber Duck', price: 40 },
  { id: 'airhorn', name: 'Air Horn', price: 60 },
  { id: 'meow', name: 'Meow', price: 80 },
];

export const ITEMS = {
  boost: { name: 'Speed Boost' },
  coins: { name: 'Triple Coins' },
  shield: { name: 'Shield' },
  missile: { name: 'Missile' },
  bomb: { name: 'Bomb' },
  freeze: { name: 'Freeze Ray' },
  giant: { name: 'Giant' },
  mini: { name: 'Mini' },
  lightning: { name: 'Lightning' },
  magnet: { name: 'Magnet' },
  pasta: { name: 'Pasta Shot' },
};

// Item odds by race position bucket (front / middle / back).
export const ITEM_ODDS = [
  { coins: 30, shield: 20, bomb: 25, missile: 10, boost: 10, magnet: 5 },
  { boost: 18, coins: 10, shield: 12, missile: 18, bomb: 14, freeze: 10, mini: 8, magnet: 10 },
  { boost: 25, missile: 15, freeze: 14, giant: 16, lightning: 8, mini: 8, magnet: 8, shield: 6 },
];

export const BOSSES = [
  { id: 'magma', name: 'King Magma', world: 1, color: '#ff4a1a', paint: '#3a1410', attack: 'bomb' },
  { id: 'yeti', name: 'Yeti Rex', world: 2, color: '#e8f4ff', paint: '#4a7ab8', attack: 'freeze' },
  { id: 'mecha', name: 'Mecha Kong', world: 3, color: '#8a8aa8', paint: '#ff2fd6', attack: 'missile' },
  { id: 'kraken', name: 'Captain Kraken', world: 6, color: '#b04aff', paint: '#1a2a4a', attack: 'bomb' },
];

export const DIFFICULTIES = [
  { id: 0, name: 'Easy', cc: '50cc', speed: 0.86, ai: 0.78 },
  { id: 1, name: 'Normal', cc: '100cc', speed: 1.0, ai: 0.9 },
  { id: 2, name: 'Hard', cc: '150cc', speed: 1.13, ai: 1.0 },
];

export const GP_POINTS = [15, 12, 10, 8, 6, 4, 2, 1];
export const PLACE_COINS = [50, 30, 20];

export const ACHIEVEMENTS = {
  'first-win': 'Win your first race',
  'cup-any': 'Earn any cup trophy',
  'cup-pirate': 'Win the Anchor Cup (Pirate Cove)',
  'rainbow-clear': 'Finish a Rainbow Road race',
  'stars-10': 'Find 10 hidden star coins',
  'boss-rush': 'Clear Boss Rush',
  'coin-dash-50': 'Grab 150 coins in one Coin Dash',
};
