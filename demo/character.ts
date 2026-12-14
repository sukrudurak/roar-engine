import {
  AnimationController,
  CharacterRig,
  Game3D,
  Scene3D,
  type Actor3D,
  type PhysicsCharacter,
  type CharacterCamera,
} from 'roar-engine/3d';
const el = (id: string) => document.getElementById(id)!;
class Course extends Scene3D {
  hero!: Actor3D;
  motor!: PhysicsCharacter;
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
  async create() {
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
    const hero = (this.hero = await this.model('./models/rig/t-pose-hero-rigged.glb', 0, 0.02, 5));
    const rig = new CharacterRig(hero);
    const clips = new AnimationController(hero, {
      Idle: { clip: 'Idle' },
      Walk: { clip: 'Walk' },
      Run: { clip: 'Walk', speed: 1.7 },
    });
    clips.play('Idle');
    const motor = (this.motor = world.character(hero, {
      traversal: { water: [pool], ladders: [ladder] },
      height: 1.72,
      crouchHeight: 1.17,
      onLand: (s) => {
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
      climb: 'Walk',
      vault: 'Run',
      ladder: 'Walk',
      slide: 'Idle',
      roll: 'Idle',
      swim: 'Walk',
      dive: 'Walk',
      wallSlide: 'Idle',
    });
    const hips = hero.clips[0].tracks.find((t) => t.node.name === 'mixamorig:Hips')!.node;
    let rollTime = 0;
    hero.onUpdate = (dt) => {
      rollTime = motor.state === 'roll' ? rollTime + dt : 0;
      if (motor.state === 'swim' || motor.state === 'dive')
        rig.setRotation('mixamorig:Spine', motor.state === 'dive' ? 65 : 35, 0, 0);
      if (motor.crouched) {
        const feet = ['Left', 'Right'].map((side) => rig.position('mixamorig:' + side + 'Foot'));
        hips.position.y -= 0.42;
        rig.setRotation('mixamorig:Spine', 38, 0, 0);
        for (const [i, side] of ['Left', 'Right'].entries()) {
          const prefix = 'mixamorig:' + side;
          rig.reach(prefix + 'UpLeg', prefix + 'Leg', prefix + 'Foot', feet[i], {
            pole: { x: hero.x, y: hero.y + 0.4, z: hero.z - 2 },
          });
        }
      }
      if (rollTime) rig.setRotation('mixamorig:Hips', 360 * Math.min(1, rollTime / 0.42), 0, 0);
      if (this.first) {
        motor.view(this.camera, 'first', this.yaw);
        hero.visible = false;
      } else {
        this.chase.update(dt, this.yaw);
        hero.visible = this.chase.distance > 0.55;
      }
      el('shot').textContent = this.first
        ? 'First person'
        : [
            this.locked ? 'Platform lock' : 'Free',
            this.shoulder > 0 ? 'right' : 'left',
            this.chase.blocked ? 'obstructed' : this.zoom + ' m',
          ].join(' · ');
      el('state').textContent =
        motor.state + (motor.wall ? ' · wall' : '') + (motor.ceiling ? ' · ceiling' : '');
      (el('energy') as HTMLMeterElement).value = motor.stamina;
    };
    el('view').onclick = () => {
      if (this.locked) this.yaw = this.chase.yaw;
      this.locked = false;
      this.chase.lock();
      this.chase.cut();
      this.first = !this.first;
      el('view').textContent = this.first ? 'Third person' : 'First person';
    };
    const station = el('station') as HTMLSelectElement;
    const guides = [
      el('guide').textContent!,
      'Walk forward holding F to vault the orange rail and climb the mint ledge.',
      'Walk to the ladder. Hold F to rise or G to descend. Walk forward at the top to step off.',
      'Walk into the blue pool. Hold G to dive. Release to float back up.',
    ];
    const reset = () => {
      el('guide').textContent = guides[station.selectedIndex];
      station.blur();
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
    station.onchange = reset;
    el('reset').onclick = reset;
  }
  update(dt: number) {
    if (!this.motor) return;
    const input = this.input;
    this.turntable.ry += 25 * dt;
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
    if (!this.locked) this.yaw += (Number(input.isDown('KeyQ')) - Number(input.isDown('KeyE'))) * dt * 105;
    const a = ((this.first ? this.yaw : this.chase.yaw) * Math.PI) / 180,
      x = input.axisX(),
      z = input.axisY();
    const dx = -x * Math.cos(a) - z * Math.sin(a),
      dz = x * Math.sin(a) - z * Math.cos(a);
    if (dx || dz) this.hero.ry = (Math.atan2(dx, dz) * 180) / Math.PI;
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
