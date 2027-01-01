// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Max Genson. This file is part of rackkit: https://rackkit.dev
// The license text is in the file rackkit-LICENSE.txt next to this file.

// The rules of the panel, without the DOM. They are the same rules as in the Rust code of the
// panel window (`rackkit/extensions/src/gui/interactables`), so that a panel works in the same way
// in a plugin and in the browser.

/**
 * The angle by which a knob turns from the start to the end of its range, in degrees, if its element
 * has no attribute `data-rotation`: from -145 to +145 degrees.
 */
export const DEFAULT_ROTATION_DEGREES = 290;
/** The part of its range that a knob turns for a movement across the whole panel. */
const DRAG_RANGE = 360 / DEFAULT_ROTATION_DEGREES;
export const LED_HALF_LIFE_SECONDS = 0.08;

const clamp = (value, low, high) => Math.min(Math.max(value, low), high);

/** The index of the key that an element belongs to: the key that is equal to the id. */
export function findKey(keys, id) {
  if (!id) return -1;
  return keys.indexOf(id);
}

/** The key that an LED stands for: the id without `led` at its start or its end. */
export function ledKey(id) {
  const lower = id.toLowerCase();
  for (const prefix of ["led_", "led-"]) {
    if (lower.startsWith(prefix) && id.length > prefix.length) return id.slice(prefix.length);
  }
  for (const suffix of ["_led", "-led"]) {
    if (lower.endsWith(suffix) && id.length > suffix.length) return id.slice(0, id.length - suffix.length);
  }
  return id;
}

/** Whether the id has the word `on` in it: `on`, `led_on`, `on-clip`, `Clip ON`. */
export function isOnId(id) {
  return id.split(/[^\p{L}\p{N}]+/u).some((word) => word.toLowerCase() === "on");
}

/** Whether the id has the word `pointer` in it: `pointer`, `drive_pointer`, `Pointer 2`. In a knob, these parts turn. */
export function isPointerId(id) {
  return id.split(/[^\p{L}\p{N}]+/u).some((word) => word.toLowerCase() === "pointer");
}

/** Whether the id has the word `shadow` in it: `shadow`, `drive-shadow`. A part of a knob with it does not turn. */
export function isShadowId(id) {
  return id.split(/[^\p{L}\p{N}]+/u).some((word) => word.toLowerCase() === "shadow");
}

/** The position (0 to 1) to the value, on the scale of a float parameter. */
export function positionToValue(scale, position) {
  const { kind, min, max } = scale;
  switch (kind) {
    case "lin":
      return min + position * (max - min);
    case "log":
      return min * Math.pow(max / min, position);
    default:
      return position;
  }
}

/** The value to the position (0 to 1). A value outside of the range gives the nearest end. */
export function valueToPosition(scale, value) {
  const { kind, min, max } = scale;
  if (kind === "none") return value;
  if (max === min) return 0;
  switch (kind) {
    case "lin":
      return clamp((value - min) / (max - min), 0, 1);
    case "log": {
      const v = clamp(value, min, max);
      return (Math.log(v) - Math.log(min)) / (Math.log(max) - Math.log(min));
    }
    default:
      return value;
  }
}

/** The text of a value of a float parameter, for example `-6 dB`. */
export function formatValue(scale, value) {
  const shown = scale.decibels ? 20 * Math.log10(value) : value;
  const text = shown.toFixed(scale.decimals);
  return scale.unit ? `${text} ${scale.unit}` : text;
}

/** The text of the value of any parameter. */
export function formatParam(param, value) {
  switch (param.type) {
    case "float":
      return formatValue(param.scale, value);
    case "bool":
      return value > 0.5 ? "on" : "off";
    case "enum":
      return param.variants[clamp(Math.round(value), 0, param.variants.length - 1)] ?? "";
    default:
      return String(Math.round(value));
  }
}

/** How many fixed positions a knob or a fader has for this parameter, or 0: one for each variant of an enum, one for each value of an integer. */
export function steps(param) {
  if (param?.type === "enum") return param.variants.length >= 2 ? param.variants.length : 0;
  if (param?.type === "int") return param.max > param.min ? param.max - param.min + 1 : 0;
  return 0;
}

/** The fixed position that is nearest to `position`. */
export function snapPosition(position, count) {
  if (count < 2) return clamp(position, 0, 1);
  const last = count - 1;
  return Math.round(clamp(position, 0, 1) * last) / last;
}

/**
 * The angle in the text of an attribute `data-rotation`: more than 0 and not more than 360 degrees,
 * with spaces and a degree sign. Another text, or no attribute, gives `null`.
 */
export function parseRotation(text) {
  if (text === null || text === undefined) return null;
  const rotation = Number(text.trim().replace(/°+$/, "").trim());
  return rotation > 0 && rotation <= 360 ? rotation : null;
}

/** The angle of a knob at a position (0 to 1), in degrees from the angle of its picture. */
export const knobAngle = (position, rotation) => (position - 0.5) * rotation;

/** The steps of an encoder in one full turn without the attribute `data-detents`. */
export const DEFAULT_DETENTS = 24;

/** The steps in the text of an attribute `data-detents`: a whole number from 1 to 360, or `null`. */
export function parseDetents(text) {
  if (text === null || text === undefined || !/^\s*\d+\s*$/.test(text)) return null;
  const detents = Number(text.trim());
  return detents >= 1 && detents <= 360 ? detents : null;
}

/** The keys of the parameters of the encoder with this id: a step up, a step down and the push. */
export function encoderKeys(id) {
  return { up: `${id}_up`, down: `${id}_down`, push: `${id}_push` };
}

/**
 * The keys in the text of an attribute `data-key`: names of keys (the `key` of a keyboard event) with spaces between
 * them, as `normalizeKey` gives them. `Space` is the space bar.
 */
export function parseKeys(text) {
  if (text === null || text === undefined) return [];
  return text.split(/\s+/).filter((name) => name !== "").map(normalizeKey);
}

/** The name of a key to compare: lower case, and `space` for the space bar. */
export function normalizeKey(name) {
  return name === " " ? "space" : name.toLowerCase();
}

/** When the mouse button is held still on an encoder for this time (in milliseconds), the push goes down. */
export const HOLD_MS = 400;
/** A movement of more than this (in pixels) before `HOLD_MS` is a drag, and the push does not go down. */
export const HOLD_DISTANCE = 4;

/**
 * What the mouse does on an encoder from the press of its button to the release, as in
 * `rackkit/extensions/src/gui/interactables/encoder.rs`. Each method returns the actions:
 * `{ kind: "turn", steps }` (more than 0 is up), `{ kind: "pushDown" }`, `{ kind: "pushUp" }` and
 * `{ kind: "click" }` (a push, down and up).
 */
export class EncoderGesture {
  moved = 0;
  rest = 0;
  turned = false;
  pushed = false;

  #turn(steps) {
    this.rest += steps;
    const whole = Math.trunc(this.rest);
    this.rest -= whole;
    if (whole === 0) return [];
    this.turned = true;
    return [{ kind: "turn", steps: whole }];
  }

  /** The mouse moved by `distance` pixels and turns the encoder by `steps`, with a fraction. */
  drag(distance, steps) {
    this.moved += distance;
    return this.#turn(steps);
  }

  /** The wheel turned by `notches` while the mouse button is down: the push goes down first if the encoder did not turn. */
  wheel(notches) {
    const actions = [];
    if (!this.pushed && !this.turned) {
      this.pushed = true;
      actions.push({ kind: "pushDown" });
    }
    return actions.concat(this.#turn(notches));
  }

  /** The push goes down when the mouse button is held still for `HOLD_MS`; `elapsed` is the time since the press. */
  hold(elapsed) {
    if (this.pushed || this.turned || this.moved > HOLD_DISTANCE || elapsed < HOLD_MS) return [];
    this.pushed = true;
    return [{ kind: "pushDown" }];
  }

  /** The mouse button goes up: a push that is down goes up, a click without a movement is a push. */
  release() {
    if (this.pushed) return [{ kind: "pushUp" }];
    if (!this.turned && this.moved <= HOLD_DISTANCE) return [{ kind: "click" }];
    return [];
  }
}

/** The first value of the fixed positions: the index 0 of an enum, the minimum of an integer. */
const firstStep = (param) => (param.type === "int" ? param.min : 0);

/** The position of a float, an integer or an enum parameter, or `null` for the other types. */
export function paramPosition(param, value) {
  if (param.type === "float") return valueToPosition(param.scale, value);
  const count = steps(param);
  if (count > 0) return clamp((Math.round(value) - firstStep(param)) / (count - 1), 0, 1);
  return null;
}

/** The value of a float, an integer or an enum parameter at a position (0 to 1), or `null`. */
export function positionParamValue(param, position) {
  const p = clamp(position, 0, 1);
  if (param.type === "float") return positionToValue(param.scale, p);
  const count = steps(param);
  if (count > 0) return firstStep(param) + Math.round(snapPosition(p, count) * (count - 1));
  return null;
}

/**
 * Turns a knob by the movement `delta` (relative to the width of the panel).
 * `state.raw` is the position (0 to 1) where the mouse has taken the knob. A knob with fixed
 * positions shows the nearest one. Returns the position to show.
 */
export function dragKnob(state, delta, count) {
  state.raw = clamp(state.raw + delta * DRAG_RANGE, 0, 1);
  return count > 0 ? snapPosition(state.raw, count) : state.raw;
}

/** A drag with the Shift key moves a knob or a fader by this part of the movement of the mouse. */
export const FINE_DRAG = 0.1;
/** One notch of the wheel moves a float by this part of its range (with Shift, `FINE_DRAG` of it). */
export const WHEEL_STEP = 0.02;
/** A wheel that gives pixels moves this many pixels for one notch. */
const PIXELS_PER_NOTCH = 100;
/** A wheel that gives lines moves this many lines for one notch. */
const LINES_PER_NOTCH = 3;

/** The notches of a wheel event (`deltaY` and `deltaMode` of a `WheelEvent`), more than 0 is up. */
export function wheelNotches(deltaY, deltaMode) {
  const perNotch = deltaMode === 0 ? PIXELS_PER_NOTCH : deltaMode === 1 ? LINES_PER_NOTCH : 1;
  return -deltaY / perNotch;
}

/**
 * The position of a knob or a fader after the wheel turned by `state.notches`.
 * With `count` fixed positions it moves one position for each full notch, and `state.notches` keeps the rest.
 * A float moves by `WHEEL_STEP` for each notch.
 */
export function wheelPosition(position, state, count, fine) {
  if (count >= 2) {
    const whole = Math.trunc(state.notches);
    state.notches -= whole;
    return snapPosition(position + whole / (count - 1), count);
  }
  const moved = position + state.notches * (fine ? WHEEL_STEP * FINE_DRAG : WHEEL_STEP);
  state.notches = 0;
  return clamp(moved, 0, 1);
}

/** The position of a fader after the mouse moved by `delta`; `travel` is the way of the cap from 0 to 1. */
export function dragFader(position, delta, travel) {
  const lengthSquared = travel[0] * travel[0] + travel[1] * travel[1];
  if (lengthSquared <= Number.EPSILON) return clamp(position, 0, 1);
  const along = (delta[0] * travel[0] + delta[1] * travel[1]) / lengthSquared;
  return clamp(position + along, 0, 1);
}

/** The centers of the cap at the two ends of the track: `[start, end]`. The boxes are `{x, y, width, height}`. */
export function capTravel(track, cap) {
  const cx = track.x + track.width / 2;
  const cy = track.y + track.height / 2;
  if (track.height > track.width) {
    const half = Math.min(cap.height / 2, track.height / 2);
    return [[cx, track.y + track.height - half], [cx, track.y + half]];
  }
  const half = Math.min(cap.width / 2, track.width / 2);
  return [[track.x + half, cy], [track.x + track.width - half, cy]];
}

/**
 * The state word of an id: `{ kind: "off" }`, `{ kind: "on" }`, `{ kind: "pos", position }` for `pos1`, `pos2`, ...
 * (`position` from 0), or `null`. A part of a switch with a state word shows only in that state.
 */
export function stateShow(id) {
  for (const word of id.split(/[^\p{L}\p{N}]+/u)) {
    const lower = word.toLowerCase();
    if (lower === "off" || lower === "on") return { kind: lower };
    const match = /^pos(\d+)$/.exec(lower);
    if (match && Number(match[1]) >= 1) return { kind: "pos", position: Number(match[1]) - 1 };
  }
  return null;
}

/**
 * Whether a part with the state word `show` shows in `state` (see `paramState`). The kind `except` is the part
 * `off` of the button of a selector: it shows in each state but the one of the button.
 */
export function showsState(show, state) {
  if (show.kind === "off") return state === 0;
  if (show.kind === "on") return state > 0;
  if (show.kind === "except") return state !== show.position;
  return state === show.position;
}

/**
 * The value of a state (see `paramState`), which the button of a selector sets: a bool is 1 after the first
 * state, an enum the variant with the index of the state, an integer the minimum plus the state, a float its
 * minimum in the first state and its maximum in the others. The last variant and the maximum are the limits.
 */
export function stateValue(param, state) {
  switch (param.type) {
    case "float":
      return positionToValue(param.scale, state === 0 ? 0 : 1);
    case "int":
      return Math.min(param.min + state, param.max);
    case "bool":
      return state > 0 ? 1 : 0;
    default:
      return Math.min(state, Math.max(param.variants.length - 1, 0));
  }
}

/**
 * The state of a switch for the pictures of its states: a bool 0 or 1, an enum the index of its variant,
 * an integer its value minus its minimum, a float 0 in the lower half of its range and 1 in the upper half.
 */
export function paramState(param, value) {
  switch (param.type) {
    case "float":
      return valueToPosition(param.scale, value) >= 0.5 ? 1 : 0;
    case "int":
      return Math.max(Math.round(value) - param.min, 0);
    case "bool":
      return value > 0.5 ? 1 : 0;
    default:
      return Math.max(Math.round(value), 0);
  }
}

/**
 * The parameters in the text of an attribute `data-randomize`: `[{ key, lock }]`. The keys have spaces between them,
 * and a key can have the key of its lock after a colon (`seed:lock_seed`). `lock` is null without one.
 */
export function parseRandomize(text) {
  return (text ?? "")
    .split(/\s+/)
    .filter((item) => item)
    .map((item) => {
      const colon = item.indexOf(":");
      if (colon < 0) return { key: item, lock: null };
      return { key: item.slice(0, colon), lock: item.slice(colon + 1) || null };
    })
    .filter((target) => target.key);
}

/**
 * The keys of an attribute `data-remember`: keys with spaces between them. The button back of the randomizer
 * also gives these parameters their values before the press.
 */
export function parseRemember(text) {
  return (text ?? "").split(/\s+/).filter((key) => key);
}

/**
 * The value of a parameter at `random`, a number from 0 to 1 (1 not included): a float at this position of its
 * range, an integer, an enum and a bool with the same chance for each value.
 */
export function randomValue(param, random) {
  const r = Math.min(Math.max(random, 0), 1);
  const pick = (count) => Math.min(Math.max(Math.floor(r * count), 0), Math.max(count - 1, 0));
  switch (param.type) {
    case "float":
      return positionToValue(param.scale, r);
    case "int":
      return param.min + pick(param.max - param.min + 1);
    case "bool":
      return pick(2);
    default:
      return pick(param.variants.length);
  }
}

/** The number of presses of a randomizer that the panel can go back. */
export const RANDOM_HISTORY = 64;

/**
 * The ids of the randomizers of an attribute `data-back`: ids with spaces between them. The button goes back over
 * the presses of all these randomizers, the last press first.
 */
export function parseBack(text) {
  return (text ?? "").split(/\s+/).filter((id) => id);
}

/**
 * The presses of the randomizers that the panel can go back, in the order of the presses. Each press has the id of
 * its randomizer and the values that it replaced. The panel keeps the last `RANDOM_HISTORY` presses of each
 * randomizer.
 */
export class RandomHistory {
  #presses = [];

  /** Keeps the values that a press of the randomizer `id` replaced. A press that replaced nothing is not kept. */
  push(id, replaced) {
    if (replaced.length === 0) return;
    if (this.#presses.filter((press) => press.id === id).length >= RANDOM_HISTORY) {
      this.#presses.splice(
        this.#presses.findIndex((press) => press.id === id),
        1,
      );
    }
    this.#presses.push({ id, replaced });
  }

  /** The values before the last press of one of the randomizers `ids` (or null), which the history then forgets. */
  pop(ids) {
    for (let index = this.#presses.length - 1; index >= 0; index--) {
      if (ids.includes(this.#presses[index].id)) return this.#presses.splice(index, 1)[0].replaced;
    }
    return null;
  }
}

/** The state of a switch after the current one, or the second state of a button. */
export function nextValue(param, value) {
  switch (param.type) {
    case "float": {
      const position = valueToPosition(param.scale, value);
      return positionToValue(param.scale, position < 0.5 ? 1 : 0);
    }
    case "int": {
      const middle = Math.trunc((param.min + param.max) / 2);
      return value <= middle ? param.max : param.min;
    }
    case "bool":
      return value > 0.5 ? 0 : 1;
    case "enum":
      return (Math.round(value) + 1) % Math.max(param.variants.length, 1);
    default:
      return value;
  }
}

export function secondValue(param) {
  switch (param.type) {
    case "float":
      return positionToValue(param.scale, 1);
    case "int":
      return param.max;
    case "bool":
      return 1;
    case "enum":
      return Math.min(1, Math.max(param.variants.length - 1, 0));
    default:
      return 0;
  }
}

/** How lit an LED is that follows a parameter, from 0 to 1. */
export function paramLevel(param, value) {
  switch (param.type) {
    case "float":
      return clamp(valueToPosition(param.scale, value), 0, 1);
    case "int": {
      const span = param.max - param.min;
      return span > 0 ? clamp((value - param.min) / span, 0, 1) : 0;
    }
    case "bool":
      return value > 0.5 ? 1 : 0;
    case "enum":
      return Math.round(value) > 0 ? 1 : 0;
    default:
      return 0;
  }
}

/** The brightness to show after `seconds`: it rises at once and falls with the half-life. */
export function ledStep(shown, target, seconds) {
  const goal = Number.isFinite(target) ? clamp(target, 0, 1) : 0;
  if (goal >= shown) return goal;
  const faded = shown * Math.pow(0.5, Math.max(seconds, 0) / LED_HALF_LIFE_SECONDS);
  return Math.max(faded, goal);
}

/** The tint of the lamp of an LED with the color `rgb` ([red, green, blue], each from 0 to 1): the
 * color with its highest channel at 1, because the level is the opacity of the lamp. An LED that is
 * off has no tint, `null`: its lamp keeps the last tint while it fades out. As `led_tint` of the
 * window of the plugins. */
export function ledTint(rgb) {
  const channels = rgb.map((channel) => (Number.isFinite(channel) ? clamp(channel, 0, 1) : 0));
  const highest = Math.max(...channels);
  return highest > 0 ? channels.map((channel) => channel / highest) : null;
}

/** The text of the load of the worklet (see `rackkit-worklet.js`), for example 0.034 as "3.4 %". The
 * clock of the worklet has steps of 1 ms, so a load below 0.1 % shows as "below 0.1 %". */
export function formatLoad(load) {
  if (!Number.isFinite(load) || load < 0) return "";
  const percent = load * 100;
  return percent < 0.1 ? "below 0.1 %" : `${percent.toFixed(1)} %`;
}
