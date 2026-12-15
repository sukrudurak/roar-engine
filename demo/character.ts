import { CharacterControls, CharacterInteractions, TraversalAnimator } from '../src/animation';
import {
  AnimationController,
  Game3D,
  Scene3D,
  type Actor3D,
  type PhysicsCharacter,
  type PressureGate,
  type CharacterCamera,
} from 'roar-engine/3d';
const el = (id: string) => document.getElementById(id)!;
class Course extends Scene3D {
  hero!: Actor3D;
  actions!: CharacterInteractions;
  poses!: TraversalAnimator;
  motor!: PhysicsCharacter;
  gate!: PressureGate;
  turntable!: Actor3D;
  chase!: CharacterCamera;
  first = false;
  locked = false;
  shoulder = 0.48;
  zoom = 4;
  private sprinting = false;
  private frameShot() {
    const distance = this.zoom + (this.sprinting ? 1 : 0);
    this.chase.transition({ distance, shoulder: this.shoulder, lift: distance * 0.35 });
  }
  yaw = 180;
  private controls = new CharacterControls();
  destroy() {
    this.controls.dispose();
  }
  async create() {
    this.controls.bind(el('controls'), el('stick'));
    this.sky('#24354a');
    this.skyLight('#fffbef', '#91a9cf', 1);
    this.sun(5, 8, 4, { strength: 2 });
    this.ground(60, { color: '#394a63' });
    const world = await this.physics();
    const block = async (
      x: number,
      y: number,
      z: number,
      w: number,
      h: number,
      d: number,
      color: string,
      moving = false,
    ) => {
      const b = this.box(x, y, z, { x: w, y: h, z: d }, { color });
      await b.physics({ type: moving ? 'kinematic' : 'static' });
      return b;
    };
    for (let i = 0; i < 3; i++) {
      const h = (i + 1) * 0.16;
      await block(0, h / 2, 2 - i * 0.85, 3, h, 0.85, ['#59c0ae', '#409e95', '#307b79'][i]);
    }
    for (const side of [-1, 1]) {
      await block(side * 2, 0.65, -3, 0.3, 1.3, 0.7, '#bb7252');
      await block(side * 4, 0.8, 0, 0.32, 1.6, 14, '#58749b');
    }
    await block(0, 1.5, -3, 4.3, 0.4, 0.7, '#ff985a');
    this.turntable = await block(0, 0.1, -7, 4, 0.2, 3, '#4f8cea', true);
    for (let i = 0; i < 13; i++)
      for (const side of [-1, 1])
        this.box(side * 3.4, 0.015, 5 - i, { x: 0.06, y: 0.03, z: 0.5 }, { color: '#a5c4db' });
    const pool = { x: 22, z: 0, width: 5, depth: 6, bottom: 0, top: 2.3 };
    const ladder = { x: 16, z: 0.25, width: 1.2, depth: 0.72, bottom: 0, top: 2.55 };
    await block(10, 0.36, 2, 3, 0.72, 0.22, '#ff985a');
    await block(10, 0.64, -2.5, 3, 1.28, 3, '#409e95');
    await block(16, 1.25, -1.5, 3, 2.5, 3, '#409e95');
    for (const side of [-1, 1])
      this.box(16 + side * 0.55, 1.25, 0.06, { x: 0.08, y: 2.5, z: 0.08 }, { color: '#ff985a' });
    for (let i = 0; i < 8; i++)
      this.box(16, 0.2 + i * 0.3, 0.06, { x: 1.1, y: 0.07, z: 0.07 }, { color: '#ffe1ac' });
    this.box(
      pool.x,
      pool.top / 2,
      pool.z,
      { x: pool.width, y: pool.top, z: pool.depth },
      { color: '#42c3fb', opacity: 0.35 },
    );
    // Aslan, the ClassRoar mascot, is 0.97 m tall in his file: scale him to the 1.72 m capsule the course is built for.
    const hero = (this.hero = await this.model('./models/aslan/aslan.glb', 0, 0.02, 5, { scale: 1.78 }));
    const parcel = this.box(-10, 0.19, 4.4, { x: 0.42, y: 0.38, z: 0.32 }, { color: '#ffac59' });
    const cart = this.box(-15, 0.69, 4.2, { x: 0.96, y: 1.38, z: 0.7 }, { color: '#48b7ab' });
    const parcelBody = await parcel.physics({ density: 80, fixedRotation: true, bounce: 0, damping: 1 });
    const cartBody = await cart.physics({ density: 36, fixedRotation: true, bounce: 0, damping: 2 });
    await block(-15, 0.55, 1.3, 3.6, 1.1, 0.22, '#bb7252');
    const seat = this.box(-20, 0.23, 4.5, { x: 0.9, y: 0.46, z: 0.68 }, { color: '#5498ed' });
    this.box(-20, 0.76, 4.16, { x: 0.9, y: 0.76, z: 0.09 }, { color: '#4275bc' });
    const door = await block(-25, 1, 4.45, 1.1, 2, 0.08, '#ff985a', true);
    for (const x of [-25.62, -24.38])
      await block(x, 1.04, 4.45, 0.13, 2.08, 0.18, '#87a9cd');
    const plate = this.box(6.5, 0.012, 2.4, { x: 1.8, y: 0.024, z: 1.4 }, { color: '#ffac59' });
    const panel = await block(6.5, 1.1, 0, 3.2, 2.2, 0.22, '#4275bc', true);
    for (const side of [-1, 1])
      await block(6.5 + side * 1.72, 1.32, 0, 0.24, 2.64, 0.42, '#87a9cd');
    const gate = (this.gate = world.pressureGate(panel, {
      plate: { x: 6.5, y: 0, z: 2.4 }, width: 1.8, depth: 1.4, lift: 2.5, delay: 1.5,
    }));
    let lit = false;
    const actions = (this.actions = new CharacterInteractions(hero, [
      { kind: 'carry', object: parcel, width: 0.42, attach: () => world.grab(hero, parcel) },
      {
        kind: 'push',
        object: cart,
        width: 0.96,
        depth: 0.7,
        attach: () => world.grab(hero, cart, { mode: 'drag' }),
      },
      { kind: 'seat', object: seat },
      { kind: 'door', object: door, width: 1.1, radius: 1.4, clearance: 0.34 },
    ]));
    const interact = el('interact') as HTMLButtonElement;
    const use = () => {
      if (actions.current || (motor.grounded && ['idle', 'walk', 'land'].includes(motor.state)))
        actions.use();
      interact.blur();
    };
    interact.onclick = use;
    this.poses = new TraversalAnimator(hero, {
      hips: 'mixamorig:Hips',
      spine: 'mixamorig:Spine',
      arms: [
        ['mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand'],
        ['mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand'],
      ],
      legs: [
        ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot'],
        ['mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot'],
      ],
    });
    const clips = new AnimationController(hero, {
      Idle: { clip: 'Idle' },
      Walk: { clip: 'Walk' },
      Run: { clip: 'Run' },
    });
    clips.play('Idle');
    const motor = (this.motor = world.character(hero, {
      // Aslan's face sits lower on his body than a human's, so he floats a little higher in the pool.
      traversal: { water: [pool], ladders: [ladder], floatDepth: 0.55 },
      height: 1.72,
      crouchHeight: 1.17,
      onLand: (s) => {
        this.poses.land(s);
        el('impact').textContent = 'Landing speed ' + s.toFixed(1) + ' m/s';
        if (s > 3) this.chase.shake(Math.min(0.1, s * 0.01));
      },
    }));
    this.chase = motor.camera(this.camera, { distance: 6, lift: 3 });
    this.chase.transition({ distance: 4, lift: 1.4, shoulder: this.shoulder }, 1.2);
    motor.animate(clips, {
      idle: 'Idle',
      walk: 'Walk',
      sprint: 'Run',
      jump: 'Idle',
      fall: 'Idle',
      land: 'Idle',
      crouch: 'Idle',
      climb: 'Idle',
      vault: 'Idle',
      ladder: 'Idle',
      slide: 'Idle',
      roll: 'Idle',
      swim: 'Idle',
      dive: 'Idle',
      wallSlide: 'Idle',
    });
    const fall = el('fall');
    fall.onclick = () => {
      fall.blur();
      if (motor.ragdoll) {
        if (motor.ragdoll.state === 'fallen' && !motor.ragdoll.recover())
          el('impact').textContent = 'Wait for clear ground and headroom or reset.';
      } else if (!actions.current && motor.grounded && !motor.crouched && ['idle', 'walk', 'sprint'].includes(motor.state)) {
        if (this.first) el('view').click();
        const heading = hero.ry * Math.PI / 180;
        world.knockDown(hero, this.poses.snapshot(), { x: Math.sin(heading) * 2.5, y: 0.45, z: Math.cos(heading) * 2.5 });
        el('impact').textContent = 'Press K to stand once settled.';
      }
    };
    const station = el('station') as HTMLSelectElement;
    const rungs = { first: { x: 16, y: 0.2, z: 0.06 }, spacing: 0.3, count: 8 };
    const shot = el('shot');
    const state = el('state');
    const energy = el('energy') as HTMLMeterElement;
    hero.onUpdate = (dt) => {
      if (gate.pressed !== lit) {
        lit = gate.pressed;
        plate.color = lit ? '#80ebcc' : '#ffac59';
        plate.y = lit ? -0.007 : 0.012;
      }
      this.poses.update(dt, motor, rungs, actions.update(dt));
      const prompt = actions.current || motor.grounded ? actions.prompt : '';
      if (interact.hidden !== !prompt) interact.hidden = !prompt;
      if (interact.disabled !== (prompt === 'Step clear')) interact.disabled = prompt === 'Step clear';
      if (prompt && interact.textContent !== 'H · ' + prompt) interact.textContent = 'H · ' + prompt;
      if (this.first) {
        motor.view(this.camera, 'first', this.yaw);
        hero.visible = false;
      } else {
        this.chase.update(dt, this.yaw);
        hero.visible = this.chase.distance > 0.55;
      }
      const cameraText = this.first
        ? 'First person'
        : [
            this.locked ? 'Platform lock' : 'Free',
            this.shoulder > 0 ? 'right' : 'left',
            this.chase.blocked ? 'obstructed' : this.zoom + ' m',
          ].join(' · ');
      if (shot.textContent !== cameraText) shot.textContent = cameraText;
      const label = motor.ragdoll ? 'K · Stand' : 'K · Fall';
      if (fall.textContent !== label) fall.textContent = label;
      const status =
        (motor.ragdoll?.state ?? motor.state) +
        (!motor.ragdoll && motor.balance < 0.85 ? ' · stumbling' : '') +
        (station.value === '6.5' ? (gate.pressed ? ' · plate on' : gate.blocked ? ' · gate held' : '') : '') +
        (motor.wall ? ' · wall' : '') +
        (motor.ceiling ? ' · ceiling' : '');
      if (state.textContent !== status) state.textContent = status;
      if (energy.value !== motor.stamina) energy.value = motor.stamina;
    };
    el('view').onclick = () => {
      if (this.locked) this.yaw = this.chase.yaw;
      this.locked = false;
      this.chase.lock();
      this.chase.cut();
      this.first = !this.first;
      el('view').textContent = this.first ? 'Third person' : 'First person';
    };
    const mobile = matchMedia('(pointer: coarse), (max-width: 720px)');
    const touchGuides = [
      'Drag the stick to move. Hold Crouch under the beam and ride the platform.',
      'Move forward and hold Climb at the rail and ledge.',
      'Hold Climb to rise or Dive to descend. Move forward at the top.',
      'Walk into the pool. Hold Dive to sink and release to float up.',
      'Tap Pick up to lift the parcel. Walk and tap Put down to release it.',
      'Grip the crate and move forward or back. Tap Let go to release it.',
      'Tap Sit down at the bench. Tap again to stand.',
      'Open the door to walk through. Step clear of its swing before closing it.',
      'Tap Fall. Once settled, tap Stand and walk away.',
      'Tap Push or pull. Push the crate onto the orange plate. When it turns mint, let go and walk around the crate.',
    ];
    const guides = [
      el('guide').textContent!,
      'Walk forward holding F to vault the orange rail and climb the mint ledge.',
      'Walk to the ladder. Hold F to rise or G to descend. Walk forward at the top to step off.',
      'Walk into the blue pool. Hold G to dive. Release to float back up.',
      'Press H to lift the parcel. Walk with its weight, then press H again to drop it.',
      'Press H to grip the crate. Push with W up to the barrier. Pull with S and release with H.',
      'Press H to sit on the bench. Press H again to stand.',
      'Press H to open the door. Walk through or press H again to close it.',
      'Press K to fall. Once settled, press K again to stand and walk away.',
      'Press H and push with W. Release with H on the mint plate. Walk around the crate and through the gate.',
    ];
    const reset = () => {
      el('guide').textContent = (mobile.matches ? touchGuides : guides)[station.selectedIndex];
      station.blur();
      this.controls.resetTouch();
      motor.ragdoll?.cancel();
      motor.move({});
      el('impact').textContent = 'Ready';
      actions.reset();
      parcel.moveTo(-10, 0.19, 4.4).ry = 0;
      cart.moveTo(station.value === '6.5' ? 6.5 : -15, 0.69, 4.2);
      parcelBody.setVelocity(0, 0, 0);
      cartBody.setVelocity(0, 0, 0);
      this.poses.reset();
      hero.ry = 180;
      this.yaw = 180;
      this.locked = false;
      this.shoulder = 0.48;
      this.zoom = 4;
      this.chase.lock();
      this.frameShot();
      this.chase.cut();
      hero.moveTo(Number(station.value), 0.02, 5);
    };
    el('guide').textContent = (mobile.matches ? touchGuides : guides)[station.selectedIndex];
    station.onchange = reset;
    el('reset').onclick = reset;
  }
  update(dt: number) {
    if (!this.motor) return;
    this.turntable.ry += 25 * dt;
    const input = this.controls.sample(this.input);
    if (input.wasPressed('KeyK')) el('fall').click();
    this.poses.restore();
    if (this.motor.ragdoll) return;
    if (input.wasPressed('KeyJ') && this.motor.grounded && !this.actions.current) {
      this.motor.stagger(
        -Math.sin((this.hero.ry * Math.PI) / 180) * 4,
        -Math.cos((this.hero.ry * Math.PI) / 180) * 4,
      );
      this.chase.shake(0.045, 0.22);
    }
    if (input.wasPressed('KeyH')) el('interact').click();
    if (!this.first) {
      if (input.wasPressed('KeyL')) {
        this.locked = !this.locked;
        this.chase.lock(this.locked ? this.turntable : undefined, 0.25);
        this.yaw = this.chase.yaw;
      }
      const sprint = this.motor.state === 'sprint';
      const zoom = Number(input.wasPressed('KeyX')) - Number(input.wasPressed('KeyZ'));
      const swap = input.wasPressed('KeyV');
      if (swap || zoom || sprint !== this.sprinting) {
        if (swap) this.shoulder *= -1;
        this.zoom = Math.max(2, Math.min(7, this.zoom + zoom));
        this.sprinting = sprint;
        this.frameShot();
      }
    }
    if (!this.locked) this.yaw += input.turn * dt * 105;
    const a = ((this.first ? this.yaw : this.chase.yaw) * Math.PI) / 180,
      x = input.x,
      z = input.y;
    const dx = -x * Math.cos(a) - z * Math.sin(a),
      dz = x * Math.sin(a) - z * Math.cos(a);
    const action = this.actions.current?.kind;
    if (action === 'seat' || action === 'door' || action === 'push') {
      const speed = action === 'push' ? -z * 0.5 : 0;
      const heading = (this.hero.ry * Math.PI) / 180;
      this.motor.move({ x: Math.sin(heading) * speed, z: Math.cos(heading) * speed });
      return;
    }
    if (dx || dz) this.hero.ry = (Math.atan2(dx, dz) * 180) / Math.PI;
    if (action === 'carry') {
      this.motor.move({ x: dx, z: dz });
      return;
    }
    this.motor.move({
      x: dx,
      z: dz,
      jump: input.isDown('Space') || input.wasPressed('Space'),
      crouch: input.isDown('KeyC'),
      climb: input.isDown('KeyF'),
      descend: input.isDown('KeyG'),
      roll: input.isDown('KeyR') || input.wasPressed('KeyR'),
      slide: input.isDown('KeyB') || input.wasPressed('KeyB'),
      sprint: input.isDown('ShiftLeft') || input.isDown('ShiftRight'),
    });
  }
}
const game = new Game3D({ renderer: 'webgl' });
(window as any).roarGame = game;
game.start(Course);
