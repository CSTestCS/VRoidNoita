// Avatar animation slots. Each Noita player animation is mapped to one of these by the mod (see mod/init.lua).
// vel: virtual movement used while baking so hair/skirt physics react naturally, in avatar heights per second.
//      x: forward (+) / backward (-), y: down (+) / up (-) (Noita's y axis points down)
export const SLOTS = [
  { id: 'idle',        label: 'Idle / standing',         loop: true,  vel: [0, 0],    keywords: ['idle', 'breathing', 'standing', 'stand'] },
  { id: 'walk',        label: 'Walk',                    loop: true,  vel: [0.9, 0],  keywords: ['walking', 'walk'] },
  { id: 'run',         label: 'Run',                     loop: true,  vel: [2.0, 0],  keywords: ['running', 'run', 'sprint', 'jog'] },
  { id: 'walk_back',   label: 'Walk backwards',          loop: true,  vel: [-0.7, 0], keywords: ['walking backward', 'walk backward', 'backwards', 'backward', 'back walk'] },
  { id: 'jump',        label: 'Jump (going up)',         loop: false, vel: [0, -2.0], keywords: ['jump'] },
  { id: 'fall',        label: 'Falling',                 loop: true,  vel: [0, 3.0],  keywords: ['falling', 'fall'] },
  { id: 'land',        label: 'Landing',                 loop: false, vel: [0, 0],    keywords: ['landing', 'land'] },
  { id: 'fly',         label: 'Levitating (hovering)',   loop: true,  vel: [0, -0.3], keywords: ['hover', 'levitat', 'floating', 'float', 'flying idle', 'fly idle'] },
  { id: 'fly_move',    label: 'Levitating (moving)',     loop: true,  vel: [1.2, -0.5], keywords: ['flying', 'fly'] },
  { id: 'swim',        label: 'Swimming (idle)',         loop: true,  vel: [0, 0],    keywords: ['treading', 'swim idle', 'swimming idle'] },
  { id: 'swim_move',   label: 'Swimming (moving)',       loop: true,  vel: [0.8, 0],  keywords: ['swimming', 'swim'] },
  { id: 'kick',        label: 'Kick',                    loop: false, vel: [0, 0],    keywords: ['kick'] },
  { id: 'throw',       label: 'Throw',                   loop: false, vel: [0, 0],    keywords: ['throw', 'toss'] },
  { id: 'hurt',        label: 'Hurt / knocked back',     loop: false, vel: [-0.5, 0], keywords: ['hit reaction', 'reaction', 'hurt', 'hit', 'damage', 'impact', 'knock'] },
  { id: 'crouch',      label: 'Crouch (idle)',           loop: true,  vel: [0, 0],    keywords: ['crouch idle', 'crouching idle', 'crouched idle', 'crouch'] },
  { id: 'crouch_walk', label: 'Crouch walk',             loop: true,  vel: [0.5, 0],  keywords: ['crouch walk', 'crouched walk', 'crouching walk', 'sneak', 'crawl'] },
  { id: 'eat',         label: 'Drink / eat',             loop: true,  vel: [0, 0],    keywords: ['drinking', 'drink', 'eating', 'eat'] },
  { id: 'push',        label: 'Push',                    loop: true,  vel: [0.3, 0],  keywords: ['pushing', 'push'] },
  { id: 'slide',       label: 'Slide',                   loop: false, vel: [1.5, 0],  keywords: ['slide', 'sliding'] },
];

export const SLOT_BY_ID = Object.fromEntries(SLOTS.map((s) => [s.id, s]));

// Guess the slot for an animation file name (e.g. "Crouched Walking.fbx" -> crouch_walk).
// The longest matching keyword wins so "crouch walk" beats "walk".
export function guessSlot(fileName) {
  const name = fileName.toLowerCase().replace(/\.[^.]+$/, '').replace(/[_\-.]+/g, ' ');
  let best = null;
  let bestLen = 0;
  for (const slot of SLOTS) {
    for (const kw of slot.keywords) {
      if (name.includes(kw) && kw.length > bestLen) {
        best = slot.id;
        bestLen = kw.length;
      }
    }
  }
  return best;
}
