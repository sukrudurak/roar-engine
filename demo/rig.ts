import {
  ProceduralAnimator,
  CharacterLocomotion,
  readAnimationProject,
  movementSettings,
} from '../src/animation';
/**
 * Roar Rig demo: two characters rigged automatically by rig/roar_rig.py (one in a T-pose, one in an A-pose),
 * playing the Idle, Walk and Wave animations it made. Show bones draws their skeletons on top.
 */
import { AnimationController, CharacterRig, Game3D, Scene3D, type Actor3D } from 'roar-engine/3d';

class RigShow extends Scene3D {
  heroes: {
    actor: Actor3D;
    controller: AnimationController;
    rig: CharacterRig;
    marker: Actor3D;
    motion: ProceduralAnimator;
    mover: CharacterLocomotion;
    home: number;
  }[] = [];
  procedural = false;
  pace = document.querySelector<HTMLInputElement>('#pace')!;
  strength = document.querySelector<HTMLInputElement>('#strength')!;
  direction = document.querySelector<HTMLInputElement>('#direction')!;
  reaching = false;
  private steps = 0;
  private stateLabel = document.getElementById('active-state')!;
  scrubber = document.querySelector<HTMLInputElement>('#timeline')!;

  update() {
    for (const { motion } of this.heroes) motion.restore();
    const controller = this.heroes[0]?.controller;
    if (controller?.state && this.stateLabel.textContent !== controller.state)
      this.stateLabel.textContent = controller.state;
    if (controller?.duration) this.scrubber.valueAsNumber = controller.time / controller.duration;
  }

  async create() {
    this.sky('#1a1d2b');
    const floor = this.ground(30, { color: '#2a2e40' });
    let building = true;
    const hills = this.terrain(
      14,
      (x, z) => (building || this.procedural ? 0.07 * Math.sin(2 * z) + 0.045 * Math.sin(3 * x) : 0),
      { color: '#305653' },
      96,
    );
    building = false;
    hills.visible = false;
    const toggle = document.querySelector<HTMLInputElement>('#procedural')!;
    toggle.onchange = () => {
      this.procedural = toggle.checked;
      hills.visible = this.procedural;
      floor.visible = !this.procedural;
      document.getElementById('report')!.hidden = this.procedural;
      document.getElementById('gait')!.hidden = !this.procedural;
      for (const { motion, actor, controller, marker, mover, home } of this.heroes) {
        motion.restore();
        motion.releaseFeet();
        mover.reset();
        actor.ry = 0;
        actor.data.jump = false;
        const paused = controller.paused;
        actor.moveTo(home * (this.procedural ? 0.8 : 1.2), 0, 0);
        if (this.procedural) actor.y = this.groundAt(actor.x, actor.z) ?? 0;
        marker.visible = this.procedural || this.reaching;
        controller.setParameter('speed', 0).play('Idle', true).seek(0);
        if (paused) controller.pause();
      }
      document.querySelector<HTMLInputElement>('#speed')!.value = '0';
      document.getElementById('mix')!.textContent = 'Idle';
      document.querySelectorAll('#buttons [data-feature]').forEach((el) => {
        const b = el as HTMLButtonElement;
        if (!['Reach', 'Pause', 'Show bones'].includes(b.dataset.feature!)) b.disabled = this.procedural;
        if (['Idle', 'Walk', 'Wave', 'Transfer wave', 'Stride'].includes(b.dataset.feature!))
          b.classList.toggle('on', b.dataset.feature === 'Idle');
      });
      document.querySelector<HTMLInputElement>('#speed')!.disabled = this.procedural;
    };
    this.skyLight('#cfe3ff', '#2a2e40', 0.7);
    this.sun(4, 8, 6, { strength: 2.2 });
    for (const [file, x] of [
      ['t-pose', -1.2],
      ['a-pose', 1.2],
    ] as const) {
      const h = await this.model(`./models/rig/${file}-hero-rigged.glb`, x, 0, 0);
      const rig = new CharacterRig(h);
      const first = this.heroes[0];
      const sharedWave = first ? rig.retargetFrom(first.rig, 'Wave', { name: 'Transferred Wave' }) : 'Wave';
      // Author a separate one-cycle example from the in-place Walk. The original clip stays intact.
      const bone = 'mixamorig:Hips';
      const stride = rig.retargetFrom(rig, 'Walk', { name: 'Stride', translation: { bone } });
      const clip = h.clips.find((c) => c.name === stride)!;
      const hips = clip.tracks.find((t) => t.path === 'translation')!;
      hips.interpolation = 'LINEAR';
      hips.times = new Float32Array([0, clip.duration]);
      const { x: hx, y: hy, z: hz } = hips.node.position;
      hips.values = new Float32Array([hx, hy, hz, hx, hy, hz + 1.2]);
      const controller = new AnimationController(
        h,
        {
          Stride: { clip: stride, loop: false, fade: 0 },
          'Transfer wave': { clip: sharedWave },
          Idle: { clip: 'Idle' },
          Walk: { clip: 'Walk' },
          Wave: { clip: 'Wave' },
          Greeting: { clip: 'Wave', loop: false },
        },
        { bone, axes: 'z' },
      ).defineBlend('Locomotion', [
        { clip: 'Idle', speed: 0 },
        { clip: 'Walk', speed: 1 },
        { clip: 'Walk', speed: 2, rate: 1.6 },
      ]);
      await controller.configureMachine({
        parameters: { speed: 0 },
        blends: { Locomotion: { speed: 'speed' } },
        transitions: [
          {
            from: ['Idle', 'Walk', 'Wave', 'Transfer wave', 'Stride', 'Locomotion'],
            to: 'Greeting',
            trigger: 'greet',
          },
          {
            from: 'Greeting',
            to: 'Locomotion',
            finished: true,
            when: [{ parameter: 'speed', op: '>', value: 0 }],
          },
          { from: 'Greeting', to: 'Idle', finished: true },
          { from: 'Locomotion', to: 'Idle', when: [{ parameter: 'speed', op: '==', value: 0 }] },
        ],
      });
      controller.play('Idle');
      for (const [side, phase] of [
        ['Left', 0.1],
        ['Right', 0.6],
      ] as const) {
        const pulse = this.sphere(0, 0, 0, 1, { color: '#3ee6b0', unlit: true, shadows: false });
        pulse.visible = false;
        let remaining = 0;
        pulse.onUpdate = (dt) => {
          remaining = Math.max(0, remaining - dt);
          pulse.visible = remaining > 0;
          const radius = 0.09 + (0.24 - remaining) * 0.38;
          pulse.obj.scale.set(radius, 0.008, radius);
        };
        for (const state of ['Walk', 'Stride', 'Locomotion']) {
          controller.onMarker(state, side, phase, (event) => {
            if (state === 'Locomotion' && !controller.blendWeights.Walk) return;
            const foot = rig.position('mixamorig:' + side + 'Foot');
            pulse.moveTo(foot.x, 0.01, foot.z);
            remaining = 0.24;
            if (!first) {
              document.getElementById('steps')!.textContent = event.name + ' foot · ' + ++this.steps;
            }
          });
        }
      }
      const marker = this.sphere(0, 0, 0, 0.05, { color: '#ff8046', unlit: true, shadows: false });
      marker.visible = false;
      const motion = new ProceduralAnimator(h, {
        hips: 'mixamorig:Hips',
        spine: 'mixamorig:Spine',
        head: 'mixamorig:Head',
        legs: [
          ['mixamorig:LeftUpLeg', 'mixamorig:LeftLeg', 'mixamorig:LeftFoot'],
          ['mixamorig:RightUpLeg', 'mixamorig:RightLeg', 'mixamorig:RightFoot'],
        ],
        arms: [
          ['mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand'],
          ['mixamorig:RightArm', 'mixamorig:RightForeArm', 'mixamorig:RightHand'],
        ],
        ankle: 0.1,
        springs: [{ bone: 'mixamorig:RightHand', frequency: 3, amplitude: 15 }],
        limits: { 'mixamorig:Head': { min: { x: -30, y: -50, z: -20 }, max: { x: 30, y: 50, z: 20 } } },
      });
      const hero = {
        actor: h,
        controller,
        rig,
        marker,
        motion,
        mover: new CharacterLocomotion(h),
        home: Math.sign(x),
      };
      h.onUpdate = (dt) => {
        if (this.procedural) {
          const speed = this.pace.valueAsNumber;
          const elapsed = controller.paused ? 0 : dt;
          const ground = (x: number, z: number) => this.groundAt(x, z);
          const heading = this.direction.valueAsNumber;
          const radians = (heading * Math.PI) / 180;
          if (elapsed && (h.z > 1.6 || h.z < -3.1 || Math.abs(h.x) > 2.5)) {
            const z = Math.cos(radians) > 0 ? -2.9 : 1.4;
            h.moveTo(hero.home * 0.8, ground(hero.home * 0.8, z) ?? 0, z);
            hero.mover.reset();
            motion.releaseFeet();
          }
          const frame = hero.mover.advance(elapsed, {
            ground,
            x: Math.sin(radians) * speed,
            z: Math.cos(radians) * speed,
            facing: heading,
            jump: !!h.data.jump,
          });
          if (elapsed) h.data.jump = false;
          h.data.gait = frame.state;
          const p = rig.position('mixamorig:LeftArm');
          const angle = (controller.time * 2 * Math.PI) / controller.duration;
          marker.moveTo(p.x + 0.16 * Math.sin(angle), p.y + 0.12 * Math.cos(angle), p.z + 0.39);
          const feet = motion.update(elapsed, {
            ...frame,
            weight: this.strength.valueAsNumber,
            lookAt: marker,
            hands: this.reaching ? [marker] : [],
          });
          h.data.contacts = feet;
          if (!first)
            document.getElementById('contact')!.textContent =
              speed.toFixed(1) +
              ' m/s · ' +
              frame.state +
              ' · ' +
              feet.filter(Boolean).length +
              ' feet planted';
          return;
        }

        if (!this.reaching) return;
        const p = rig.position('mixamorig:LeftArm');
        const angle = (controller.time * 2 * Math.PI) / controller.duration;
        marker.moveTo(p.x + 0.22 + 0.07 * Math.sin(angle), p.y + 0.15 * Math.cos(angle), p.z + 0.27);
        rig.reach('mixamorig:LeftArm', 'mixamorig:LeftForeArm', 'mixamorig:LeftHand', marker, {
          pole: { x: p.x + 0.4, y: p.y - 1, z: p.z },
        });
      };
      this.heroes.push(hero);
    }
    this.camera.moveTo(0, 1.6, 5.2).lookAt(0, 0.95, 0);
    this.orbit({ x: 0, y: 0.95, z: 0 });
    document.getElementById('jump')!.onclick = () => {
      for (const { actor } of this.heroes) actor.data.jump = true;
    };
    const file = document.querySelector<HTMLInputElement>('#movementFile')!;
    file.onchange = async () => {
      const f = file.files?.[0];
      file.value = '';
      if (!f) return;
      const status = document.getElementById('preset')!;
      try {
        if (f.size > 4194304) throw Error('Project too large.');
        const project = readAnimationProject(await f.text());
        if (!project.locomotion) throw Error('Save movement settings in Rig Studio first.');
        const settings = movementSettings(project.locomotion);
        for (const hero of this.heroes) {
          hero.motion.releaseFeet();
          hero.mover = new CharacterLocomotion(hero.actor, settings);
          hero.actor.y = this.groundAt(hero.actor.x, hero.actor.z) ?? 0;
        }
        this.strength.valueAsNumber = settings.weight;
        status.textContent = 'Loaded ' + f.name;
      } catch (e) {
        status.textContent = String(e);
      }
    };
    this.ui();
    toggle.disabled = false;
    const reports = await Promise.all(
      ['t-pose', 'a-pose'].map((f) => fetch(`./models/rig/${f}-hero-report.json`).then((r) => r.json())),
    );
    document.getElementById('report')!.textContent = reports
      .map(
        (r) =>
          `${r.input}: ${r.pose}, ${r.bones} bones, ${r.vertices} points, ${r.seconds} s\n  weights ok: ${r.weights.vertices_over_4 === 0 && r.weights.sums_not_1 === 0}, warnings: ${r.warnings.length}`,
      )
      .join('\n');
  }

  ui() {
    const box = document.getElementById('buttons')!;
    const anims: HTMLButtonElement[] = [];
    const add = (label: string, fn: (b: HTMLButtonElement) => void) => {
      const b = document.createElement('button');
      b.textContent = label;
      b.dataset.feature = label;
      b.onclick = () => fn(b);
      box.appendChild(b);
      return b;
    };
    const speed = document.querySelector<HTMLInputElement>('#speed')!;
    const readout = document.querySelector<HTMLOutputElement>('#mix')!;
    speed.oninput = () => {
      anims.forEach((b) => b.classList.remove('on'));
      for (const { actor, controller } of this.heroes) {
        actor.z = 0;
        controller.setParameter('speed', speed.valueAsNumber);
        if (controller.state !== 'Greeting') controller.blend('Locomotion', speed.valueAsNumber);
      }
      const Walk = Math.min(speed.valueAsNumber, 1);
      const Idle = 1 - Walk;
      readout.value =
        speed.valueAsNumber > 1
          ? 'Walk ×' + (1 / (2 - speed.valueAsNumber + (speed.valueAsNumber - 1) / 1.6)).toFixed(2)
          : Math.round(Idle * 100) + '% idle · ' + Math.round(Walk * 100) + '% walk';
    };
    let waving = false;
    const blend = document.querySelector<HTMLInputElement>('#wave-weight')!;
    const wave = (controller: AnimationController) =>
      controller.playLayer('arm', {
        clip: 'Wave',
        bones: ['mixamorig:RightShoulder'],
        weight: blend.valueAsNumber,
      });
    for (const name of ['Idle', 'Walk', 'Wave', 'Transfer wave', 'Stride']) {
      const b = add(name, () => {
        this.heroes.forEach(({ actor, controller }) => {
          if (controller.state === 'Stride') controller.stop();
          actor.z = 0;
          controller
            .setParameter('speed', name === 'Walk' ? 1 : 0)
            .play(name, true)
            .trigger('greet', false);
          if (waving && controller.layerTime('arm') === undefined) wave(controller);
          if (paused) controller.pause().seek(0);
        });
        speed.valueAsNumber = name === 'Walk' ? 1 : 0;
        readout.value = name;
        anims.forEach((x) => x.classList.toggle('on', x === b));
      });
      anims.push(b);
      if (name === 'Idle') b.classList.add('on');
    }
    add('Greet once', () => {
      anims.forEach((b) => b.classList.remove('on'));
      for (const { controller } of this.heroes) {
        if (controller.state !== 'Greeting') controller.trigger('greet');
      }
    });
    const toggle = add('Arm wave', (button) => {
      waving = !waving;
      button.classList.toggle('on', waving);
      button.setAttribute('aria-pressed', String(waving));
      blend.disabled = !waving;
      this.heroes.forEach(({ controller }) => (waving ? wave(controller) : controller.stopLayer('arm')));
    });
    toggle.setAttribute('aria-pressed', 'false');
    blend.oninput = () => {
      this.heroes.forEach(({ controller }) => controller.setLayerWeight('arm', blend.valueAsNumber));
    };
    let paused = false;
    add('Pause', (b) => {
      paused = !paused;
      b.textContent = paused ? 'Resume' : 'Pause';
      this.heroes.forEach(({ controller }) => (paused ? controller.pause() : controller.resume()));
    });
    this.scrubber.oninput = () => {
      this.heroes.forEach(({ controller }) =>
        controller.seek(controller.duration * this.scrubber.valueAsNumber),
      );
    };
    add('Reach', (b) => {
      this.reaching = !this.reaching;
      b.classList.toggle('on', this.reaching);
      b.setAttribute('aria-pressed', String(this.reaching));
      for (const { marker, rig, controller } of this.heroes) {
        marker.visible = this.reaching || this.procedural;
        if (!this.reaching) {
          rig.reset('mixamorig:LeftArm').reset('mixamorig:LeftForeArm');
          controller.seek(controller.time);
        }
      }
    });
    let bones = false;
    add('Show bones', (b) => {
      bones = !bones;
      b.classList.toggle('on', bones);
      this.heroes.forEach((h) => void h.actor.showSkeleton(bones));
    });
  }
}

// Add ?renderer=webgpu to the address to try the WebGPU renderer.
const game = new Game3D({
  renderer: (new URLSearchParams(location.search).get('renderer') ?? undefined) as
    | 'webgpu'
    | 'webgl'
    | 'auto'
    | undefined,
});
(window as any).roarGame = game;
game.start(RigShow);
