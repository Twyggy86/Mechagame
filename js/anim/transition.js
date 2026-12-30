import { ANIM } from '../data/anim-config.js';
import { rt } from '../core/runtime.js';
import { clipById } from './clips/registry.js';

const RULES = {
  'walk>run': 'footfall',
  'run>walk': 'footfall',
  'walk>idle': 'midStance',
  'run>idle': 'midStance',
  'walk>slip': 'footfall',
  'run>slip': 'footfall',
  'back>slip': 'footfall',
  'strafe>slip': 'footfall',
  'arc>slip': 'footfall',
  'jump>slip': 'now',
  'limp>slip': 'footfall',
  'idle>slip': 'now',
  'turn>slip': 'now',
};

export function blendTime(from, to) {
  const tr = ANIM.shared.transition || { blendTime: 0.25, pairs: {} };
  const key = from + '>' + to;
  return tr.pairs?.[key] ?? tr.blendTime ?? 0.25;
}

export function markerFor(from, to) {
  return RULES[from + '>' + to] || 'now';
}

export function requestTransition(to, when) {
  rt.pendingTransition = { to, when: when || markerFor(rt.clipId || 'idle', to) };
}

function markerHit(clip, ctx, name) {
  if (!name || name === 'now') return true;
  const sync = clip.sync ? clip.sync(ctx) : { phase: 0 };
  const markers = clip.markers || [];
  const phase = sync.phase || 0;
  return markers.some(m => (m.name === name || m.name.startsWith(name)) && Math.abs(m.t - phase) < 0.06);
}

// Returns the clip that should be sampled this frame. Holds the outgoing clip until the marker.
export function resolveClip(wanted, ctx) {
  const current = rt.clipId || wanted;
  if (wanted === current) {
    rt.pendingTransition = null;
    return wanted;
  }
  const when = rt.pendingTransition?.to === wanted ? rt.pendingTransition.when : markerFor(current, wanted);
  const outgoing = clipById(current);
  if (when !== 'now' && !markerHit(outgoing, ctx, when) && !markerHit(outgoing, ctx, 'footfall') && when.startsWith('footfall')) {
    // footfall covers footfallL/R
  }
  const hit = when === 'now' || markerHit(outgoing, ctx, when) || (when === 'footfall' && (markerHit(outgoing, ctx, 'footfallL') || markerHit(outgoing, ctx, 'footfallR') || markerHit(outgoing, ctx, 'footfall')))
    || (when === 'midStance' && (markerHit(outgoing, ctx, 'midStanceL') || markerHit(outgoing, ctx, 'midStanceR') || markerHit(outgoing, ctx, 'midStance')));
  if (!hit) {
    if (rt.transitionWait == null) rt.transitionWait = ctx.t;
    const gaitEnded = !rt.anims.some(an => an.type === 'step' || an.type === 'jump');
    if (!gaitEnded && ctx.t - rt.transitionWait < 0.5) return current;
  }
  rt.transitionWait = null;
  rt.pendingTransition = null;
  rt.transitionAt = ctx.t;
  return wanted;
}

export function matchEntry(fromId, toId, ctx) {
  const from = clipById(fromId);
  const to = clipById(toId);
  const out = from.sync ? from.sync(ctx) : { swing: null, stance: rt.landLeg || 0 };
  if (to.cyclic) {
    const incoming = to.sync ? to.sync(ctx) : { swing: null };
    if (out.swing != null && incoming.swing != null && out.swing !== incoming.swing) {
      rt.gaitDist += (ctx.stride || 1);
    }
  } else if (out.stance != null) {
    rt.landLeg = out.stance;
  }
}
