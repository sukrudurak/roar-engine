import {
  AnimationController,
  CharacterRig,
  Game3D,
  Scene3D,
  type Actor3D,
  type PhysicsCharacter,
} from 'roar-engine/3d';
const el = (id: string) => document.getElementById(id)!;
class Course extends Scene3D {
  hero!: Actor3D;
  motor!: PhysicsCharacter;
  turntable!: Actor3D;
  first = false;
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
    const hero = (this.hero = await this.model('./models/rig/t-pose-hero-rigged.glb', 0, 0.02, 5));
    const rig = new CharacterRig(hero);
    const clips = new AnimationController(hero, {
      Idle: { clip: 'Idle' },
      Walk: { clip: 'Walk' },
      Run: { clip: 'Walk', speed: 1.7 },
    });
    clips.play('Idle');
    const motor = (this.motor = world.character(hero, {
      height: 1.72,
      crouchHeight: 1.17,
      onLand: (s) => (el('impact').textContent = 'Landing speed ' + s.toFixed(1) + ' m/s'),
    }));
    motor.animate(clips, {
      idle: 'Idle',
      walk: 'Walk',
      sprint: 'Run',
      jump: 'Idle',
      fall: 'Idle',
      land: 'Idle',
      crouch: 'Idle',
    });
    const hips = hero.clips[0].tracks.find((t) => t.node.name === 'mixamorig:Hips')!.node;
    hero.onUpdate = () => {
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
      hero.visible = !this.first;
      motor.view(this.camera, this.first ? 'first' : 'third', this.yaw);
      el('state').textContent =
        motor.state + (motor.wall ? ' · wall' : '') + (motor.ceiling ? ' · ceiling' : '');
      (el('energy') as HTMLMeterElement).value = motor.stamina;
    };
    el('view').onclick = () => {
      this.first = !this.first;
      el('view').textContent = this.first ? 'Third person' : 'First person';
    };
    el('reset').onclick = () => {
      this.yaw = 180;
      hero.moveTo(0, 0.02, 5);
    };
  }
  update(dt: number) {
    if (!this.motor) return;
    const input = this.input;
    this.turntable.ry += 25 * dt;
    this.yaw += (Number(input.isDown('KeyQ')) - Number(input.isDown('KeyE'))) * dt * 105;
    const a = (this.yaw * Math.PI) / 180,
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
      sprint: input.isDown('ShiftLeft') || input.isDown('ShiftRight'),
    });
  }
}
const game = new Game3D({ renderer: 'webgl' });
(window as any).roarGame = game;
game.start(Course);
