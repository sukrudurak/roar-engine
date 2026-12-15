import type { Actor3D } from './Actor3D';
import { CharacterRig } from './CharacterRig';
import { ProceduralAnimator, type ProceduralFrame, type ProceduralRig, type JointChain } from './procedural';
import { checkWeight } from '../engine3d/animation';

function canonical(name: string) {
  return name.split('|').pop()!.replace(/^mixamorig\d*:?/i, '').replace(/[_. -]/g, '').toLowerCase();
}

/** Match common Mixamo prefixes and separators. Never guess between names that collide. */
function index(rig: CharacterRig) {
  const names = new Map<string,string>();
  for (const name of rig.bones) {
    const id = canonical(name);
    if (names.has(id)) throw RangeError('Ambiguous rig role: ' + name);
    names.set(id, name);
  }
  return names;
}

/** Transfer compatible local-axis animation, optionally scaling hip travel by rest leg length. */
export function transferMotion(from: CharacterRig, to: CharacterRig, clip: string, name = clip, travel = false) {
  const source = index(from), target = index(to);
  const bones = Object.fromEntries([...source].map(([id,key]) => [key, target.get(id) ?? null]));
  if (!travel) return to.retargetFrom(from, clip, { name, bones });
  const length = (rig: CharacterRig, roles: Map<string,string>) => {
    const chain = roles.has('leftupleg') ? ['leftupleg','leftleg','leftfoot'] :
      ['lefthindupper','lefthindlower','lefthindpaw'];
    const [a,b,c] = chain.map(id => rig.position(roles.get(id)!));
    const distance = (p: typeof a, q: typeof a) => Math.hypot(p.x-q.x,p.y-q.y,p.z-q.z);
    const size = distance(a,b) + distance(b,c);
    if (!(size > 0)) throw RangeError('Invalid reference leg');
    return size;
  };
  return to.retargetFrom(from,clip,{name,bones,translation:{
    bone:source.get('hips')!,scale:length(to,target)/length(from,source)
  }});
}

/** Configure a standing model before playing its first clip. Positive Z is forward. */
export function rigProfile(actor: Actor3D): ProceduralRig {
  const rig = new CharacterRig(actor), names = index(rig);
  const get = (id: string) => names.get(id.toLowerCase());
  const need = (id: string) => {
    const key = get(id);
    if (!key) throw RangeError('Missing rig role: '+id);
    return key;
  };
  const animal = !!get('leftfrontupper');
  const sides = ['Left','Right'];
  // Diagonal pairs share the same half of the gait cycle.
  const legs = (animal ? ['LeftFront','RightFront','RightHind','LeftHind'] : sides)
    .map((side):JointChain => animal ?
      [need(side+'Upper'),need(side+'Lower'),need(side+'Paw')] :
      [need(side+'UpLeg'),need(side+'Leg'),need(side+'Foot')]);
  const arms = animal ? [] : sides.map((side):JointChain =>
    [need(side+'Arm'),need(side+'ForeArm'),need(side+'Hand')]);
  const ankle = Math.max(0, Math.min(...legs.map(c => rig.position(c[2]).y)) - actor.y);
  const fingers = [...names].filter(([id]) => /^(left|right)hand(thumb|index|middle|ring|pinky)[123]$/.test(id))
    .map(([,name]) => name);
  const tail = get('tail') ?? get('tail1');
  return {
    hips:need('hips'), spine:get('spine2') ?? need('spine'), head:get('head'),
    eyes:sides.flatMap(s => get(s+'Eye') ?? []),
    lids:sides.flatMap(s => get(s+'UpperLid') ?? get(s+'Eyelid') ?? []),
    jaw:get('jaw'), fingers, legs, arms, ankle,
    reverseKnees:animal ? [0,1] : [],
    springs:tail ? [{bone:tail, frequency:2, amplitude:8}] : [],
  };
}

export interface MotionFrame extends ProceduralFrame {
  /** Seconds for half the remaining difference to the next pose. Zero is immediate. */
  halfLife?: number;
  /** Seconds between blinks, or zero to disable. */
  blinkInterval?: number;
}

/** Call restore() before clip sampling and update() after it. */
export class CharacterMotion {
  readonly animator: ProceduralAnimator;
  private seconds = 0;
  private pose = { speed:0, grip:0, jawOpen:0, weight:1 };
  private elapsed = 0;
  constructor(actor: Actor3D, profile = rigProfile(actor)) {
    this.animator = new ProceduralAnimator(actor, profile);
  }
  restore() { this.animator.restore(); }
  reset() {
    this.animator.reset();
    this.elapsed = this.seconds = 0;
    this.pose = {speed:0,grip:0,jawOpen:0,weight:1};
  }
  /** Optional rate cap for distant, procedurally animated actors. A skipped tick keeps the previous pose. */
  update(dt: number, input: MotionFrame = {}, maxHz = 0): boolean[] | null {
    const {halfLife=.08, blinkInterval=4, speed=0, grip=0, jawOpen=0, weight=1} = input;
    if (![dt,halfLife,blinkInterval,maxHz,speed].every(Number.isFinite) ||
        dt < 0 || dt > 1 || halfLife < 0 || blinkInterval < 0 || (maxHz !== 0 && maxHz < 1) || Math.abs(speed)>100)
      throw RangeError('Invalid character motion timing or speed');
    for (const v of [grip,jawOpen,weight,input.blink ?? 0]) checkWeight(v);
    const elapsed = this.elapsed + dt;
    if (maxHz && elapsed < 1/maxHz) { this.elapsed = elapsed; return null; }
    const time = this.seconds + elapsed;
    const phase = blinkInterval ? time % blinkInterval : Infinity;
    const duration = Math.min(.18,blinkInterval);
    const blink = input.blink ?? (phase < duration ? Math.sin(Math.PI*phase/duration)**2 : 0);
    const t = halfLife ? 1 - 2**(-elapsed/halfLife) : 1;
    const mix = (a:number,b:number) => a + (b-a)*t;
    const pose = {speed:mix(this.pose.speed,speed), grip:mix(this.pose.grip,grip),
      jawOpen:mix(this.pose.jawOpen,jawOpen), weight:mix(this.pose.weight,weight)};
    const contacts = this.animator.update(Math.min(1, elapsed), {...input,...pose,blink});
    this.pose = pose;
    this.seconds = time;
    this.elapsed = 0;
    return contacts;
  }
}
