import type { AnimationController } from './AnimationController';

/** All conditions on a transition must pass together. */
export interface AnimationCondition {
  parameter: string;
  op: '==' | '!=' | '>' | '>=' | '<' | '<=';
  value: number | boolean;
}

export interface AnimationTransition {
  from: string | readonly string[];
  to: string;
  when?: readonly AnimationCondition[];
  /** Consume this queued signal only if this rule wins. */
  trigger?: string;
  /** Wait for a non-looping source to complete. */
  finished?: boolean;
}

/** Data for a controller's automatic transitions, in priority order. */
export interface AnimationMachineOptions {
  parameters?: Readonly<Record<string, number | boolean>>;
  /** Bind blend tree inputs to numeric parameters. */
  blends?: Readonly<Record<string, { speed: string; direction?: string }>>;
  transitions: readonly AnimationTransition[];
}

type Rule = { to: string; trigger?: string; finished: boolean; conditions: AnimationCondition[] };

/** @internal Validated rules and per-controller runtime values. */
export class AnimationMachine {
  private readonly values = new Map<string, number | boolean>();
  private readonly bindings = new Map<string, { speed: string; direction?: string }>();
  private readonly rules = new Map<string, Rule[]>();
  private readonly triggers = new Set<string>();
  private readonly pending = new Set<string>();

  constructor(
    private readonly controller: AnimationController,
    options: AnimationMachineOptions,
    states: ReadonlyMap<string, { loop?: boolean }>,
    trees: ReadonlyMap<string, unknown>,
  ) {
    for (const [key, value] of Object.entries(options.parameters ?? {})) {
      if (!key.trim() || !(typeof value === 'boolean' || Number.isFinite(value)))
        throw RangeError('Invalid animation parameter: ' + key);
      this.values.set(key, value);
    }
    for (const [tree, binding] of Object.entries(options.blends ?? {})) {
      if (
        !trees.has(tree) ||
        typeof this.values.get(binding.speed) !== 'number' ||
        (binding.direction !== undefined && typeof this.values.get(binding.direction) !== 'number')
      )
        throw RangeError('Invalid blend binding: ' + tree);
      this.bindings.set(tree, { ...binding });
    }
    for (const { from, to, trigger, when = [], finished = false } of options.transitions) {
      const sources = typeof from === 'string' ? [from] : from;
      if (!sources.length || (!states.has(to) && !this.bindings.has(to)))
        throw RangeError('Invalid transition or unbound destination: ' + to);
      if (trigger !== undefined) {
        if (!trigger.trim()) throw RangeError('Empty animation trigger');
        this.triggers.add(trigger);
      }
      if (!trigger && !finished && !when.length) throw RangeError('Expected a transition condition');
      const conditions = when.map(({ parameter, op, value }) => {
        const initial = this.values.get(parameter);
        const comparisons = typeof initial === 'boolean' ? ['==', '!='] : ['==', '!=', '>', '>=', '<', '<='];
        if (
          initial === undefined ||
          typeof initial !== typeof value ||
          !comparisons.includes(op) ||
          (typeof value === 'number' && !Number.isFinite(value))
        )
          throw RangeError('Invalid animation condition: ' + parameter);
        return { parameter, op, value };
      });
      for (const source of new Set(sources)) {
        if (
          (!states.has(source) && !trees.has(source)) ||
          (source === to && (!trigger || trees.has(source))) ||
          (finished && states.get(source)?.loop !== false)
        )
          throw RangeError('Invalid transition source: ' + source);
        const rules = this.rules.get(source) ?? [];
        rules.push({ to, trigger, finished, conditions });
        this.rules.set(source, rules);
      }
    }
  }

  set(name: string, value: number | boolean) {
    if (
      typeof this.values.get(name) !== typeof value ||
      !(typeof value === 'boolean' || Number.isFinite(value))
    )
      throw RangeError('Invalid animation parameter: ' + name);
    this.values.set(name, value);
  }

  signal(name: string, active: boolean) {
    if (!this.controller.state) throw RangeError('Start playback before queuing a trigger');
    if (!this.triggers.has(name)) throw RangeError('Unknown animation trigger: ' + name);
    if (active) this.pending.add(name);
    else this.pending.delete(name);
  }

  clear() {
    this.pending.clear();
  }

  private matches({ parameter, op, value }: AnimationCondition) {
    const input = this.values.get(parameter)!;
    switch (op) {
      case '==':
        return input === value;
      case '!=':
        return input !== value;
      case '>':
        return input > value;
      case '>=':
        return input >= value;
      case '<':
        return input < value;
      case '<=':
        return input <= value;
    }
  }

  private choose(state: string, finished: boolean, completionOnly: boolean) {
    for (const rule of this.rules.get(state) ?? []) {
      if ((completionOnly && !rule.finished) || (rule.finished && !finished)) continue;
      if (rule.trigger && !this.pending.has(rule.trigger)) continue;
      if (!rule.conditions.every((condition) => this.matches(condition))) continue;
      if (rule.trigger) this.pending.delete(rule.trigger);
      return rule.to;
    }
  }

  readonly evaluate = (completionOnly = false): boolean => {
    const { state, finished } = this.controller;
    if (!state) return false;
    const next = this.choose(state, finished, completionOnly);
    const target = next ?? state;
    const inputs = this.inputs(target);
    if (inputs) this.controller.blend(target, inputs.speed, inputs.direction);
    else if (next) this.controller.play(next, true);
    return next !== undefined;
  };

  private inputs(name: string) {
    const binding = this.bindings.get(name);
    if (!binding) return;
    return {
      speed: this.values.get(binding.speed) as number,
      direction: binding.direction === undefined ? 0 : (this.values.get(binding.direction) as number),
    };
  }
}
