import * as idle from './idle.js';
import * as walk from './walk.js';
import * as run from './run.js';
import * as back from './back.js';
import * as strafe from './strafe.js';
import * as turn from './turn-in-place.js';
import * as arc from './arc-turn.js';
import * as limp from './limp.js';
import * as slip from './slip.js';
import * as fall from './fall.js';
import * as shutdown from './shutdown.js';
import * as jump from './jump.js';
import { ANIM } from '../../data/anim-config.js';

export const CLIPS = { idle, walk, run, back, strafe, turn, arc, limp, slip, fall, shutdown, jump };

export function registerClips() {
  ANIM.clips = {};
  for (const clip of Object.values(CLIPS)) {
    // Keys stay on ANIM.keys so the registry cannot drift from the live config.
    ANIM.clips[clip.id] = { defaults: { ...clip.defaults }, label: clip.label };
  }
  return CLIPS;
}

registerClips();

export function clipById(id) {
  return CLIPS[id] || CLIPS.idle;
}
