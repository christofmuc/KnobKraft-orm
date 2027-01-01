// SPDX-License-Identifier: MIT
// Copyright (c) 2026 Max Genson. This file is part of rackkit: https://rackkit.dev
// The license text is in the file rackkit-LICENSE.txt next to this file.

// The panel of a processor in a web page.
//
// The panel is the SVG that the module carries. This file follows the same rules as the panel
// window of the plugins (the groups `knobs`, `encoders`, `faders`, `switches`, `buttons`, `selectors`, `leds` and
// `randomizers`, and the ids of the elements). The rules without the DOM are in `rackkit-logic.js`.

import * as logic from "./rackkit-logic.js";

const SVG_NS = "http://www.w3.org/2000/svg";
/** The number of the filters of the RGB LEDs on the page, for their unique ids */
let tintFilters = 0;


/** The parts of `el` with a state word `{ part, show }`, without the parts inside of them (see `logic.stateShow`). */
function stateParts(el) {
  const parts = [];
  const collect = (node) => {
    for (const child of node.children) {
      const show = child.id ? logic.stateShow(child.id) : null;
      if (show) parts.push({ part: child, show });
      else collect(child);
    }
  };
  collect(el);
  return parts;
}

/** Whether a part inside `node` (not `node` itself) has an id with the word. */
function hasInside(node, word) {
  return [...node.querySelectorAll("[id]")].some((part) => word(part.id));
}

/** The parts of `node` in the order of the SVG: `{ part, word }`. A part with no part inside that has the word is one item. */
function partItems(node, word, found = []) {
  for (const child of node.children) {
    if (child.id && word(child.id)) found.push({ part: child, word: true });
    else if (hasInside(child, word)) partItems(child, word, found);
    else found.push({ part: child, word: false });
  }
  return found;
}

/**
 * The parts of a knob, with the rules of `rackkit_panel_bake::parts`: `turning`, the parts with the word `pointer`, or
 * without them all parts but the shadows; `shadows`, the parts with the word `shadow`, which do not count for the
 * center of the knob. The order of the SVG keeps a shine after the pointer above it.
 */
function knobParts(el) {
  const shadows = partItems(el, logic.isShadowId).filter((item) => item.word).map((item) => item.part);
  let turning;
  if (hasInside(el, logic.isPointerId)) {
    turning = partItems(el, logic.isPointerId).filter((item) => item.word).map((item) => item.part);
  } else if (shadows.length) {
    turning = partItems(el, logic.isShadowId).filter((item) => !item.word).map((item) => item.part);
  } else {
    turning = [el];
  }
  return { turning, shadows };
}

/** The box of the knob without its shadow parts, in the space of the knob. */
function boxWithoutShadows(el, shadows) {
  const displays = shadows.map((part) => part.style.display);
  for (const part of shadows) part.style.display = "none";
  const box = el.getBBox();
  shadows.forEach((part, i) => (part.style.display = displays[i]));
  return box;
}

/**
 * A function that turns `part` of the knob `el` by an angle around the point (cx, cy) of `el`. Without pointer parts,
 * `part` is the knob. A part inside other groups turns in the same way as a child of the knob.
 */
function turner(el, part, cx, cy) {
  const base = part.getAttribute("transform") ?? "";
  // the knob turns inside its own transform, a child of the knob outside of its own
  if (part === el) {
    return (angle) => part.setAttribute("transform", `${base} rotate(${angle} ${cx} ${cy})`.trim());
  }
  if (part.parentNode === el) {
    return (angle) => part.setAttribute("transform", `rotate(${angle} ${cx} ${cy}) ${base}`.trim());
  }
  // from the space of the parent of the part to the space of the knob
  const knob = el.getCTM();
  const parent = part.parentNode.getCTM?.();
  const toKnob = knob && parent ? knob.inverse().multiply(parent) : new DOMMatrix();
  const fromKnob = toKnob.inverse();
  return (angle) => {
    const turn = new DOMMatrix().translate(cx, cy).rotate(angle).translate(-cx, -cy);
    const m = fromKnob.multiply(turn).multiply(toKnob);
    part.setAttribute("transform", `matrix(${m.a} ${m.b} ${m.c} ${m.d} ${m.e} ${m.f}) ${base}`.trim());
  };
}

/** The children of the group with this id, or an empty list. */
function childrenOf(svg, groupId) {
  const group = svg.getElementById?.(groupId) ?? svg.querySelector(`#${CSS.escape(groupId)}`);
  return group ? [...group.children].filter((el) => el.id) : [];
}

/** Says in the console that an element of the panel does nothing, and why. */
function warn(el, text) {
  console.warn(`rackkit panel: \`${el.id}\`: ${text}`);
}

/** The first descendant whose id contains the text. */
function findPart(el, text) {
  return [...el.querySelectorAll("[id]")].find((part) => part.id.includes(text)) ?? null;
}

/** The box of an element in pixels of the page. */
function clientBox(el) {
  const box = el.getBBox();
  const m = el.getScreenCTM();
  const corners = [
    [box.x, box.y],
    [box.x + box.width, box.y],
    [box.x, box.y + box.height],
    [box.x + box.width, box.y + box.height],
  ].map(([x, y]) => new DOMPoint(x, y).matrixTransform(m));
  const xs = corners.map((p) => p.x);
  const ys = corners.map((p) => p.y);
  return {
    x: Math.min(...xs),
    y: Math.min(...ys),
    width: Math.max(...xs) - Math.min(...xs),
    height: Math.max(...ys) - Math.min(...ys),
  };
}

export class RackkitPanel {
  /**
   * @param container  the element that gets the SVG
   * @param svgText    the SVG of the panel
   * @param info       the description of the module
   * @param options    `onParam(index, value)` is called when the person changes a parameter,
   *                   `onReadout(text)` when a value should be shown,
   *                   `width` is the width of the panel in pixels (default: the width of the SVG)
   */
  constructor(container, svgText, info, options = {}) {
    this.info = info;
    this.onParam = options.onParam ?? (() => {});
    this.onReadout = options.onReadout ?? (() => {});
    this.values = info.params.map((param) => param.default);
    this.paramNames = info.params.map((param) => param.name);
    this.paramKeys = info.params.map((param) => param.key);
    this.outputKeys = info.outputs_list.map((output) => output.key);
    this.outputLevels = info.outputs_list.map(() => 0);
    this.outputColors = info.outputs_list.map(() => null);
    this.updaters = info.params.map(() => []);
    this.leds = [];
    /** The keys of the computer: `{ key, down(repeat), up() }` (see `#listenToKeys`) */
    this.keyActions = [];

    container.innerHTML = svgText;
    this.svg = container.querySelector("svg");
    if (!this.svg) {
      throw new Error("the module has no panel");
    }

    // the panel scales with the page
    const box = this.svg.viewBox.baseVal;
    this.svg.removeAttribute("width");
    this.svg.removeAttribute("height");
    // the units of the SVG are often millimeters: `width` is the width in pixels
    this.svg.style.width = `${options.width ?? box.width}px`;
    this.svg.style.maxWidth = "100%";
    this.svg.style.height = "auto";
    this.svg.style.touchAction = "none";
    this.svg.style.userSelect = "none";

    this.#buildKnobs();
    this.#buildEncoders();
    this.#buildFaders();
    this.#buildSwitches();
    this.#buildSelectors();
    this.#buildLeds();
    this.#buildRandomizers();

    this.values.forEach((value, index) => this.#show(index, value));
    this.#listenToKeys();
    this.#animate();
  }

  /** Sets a parameter from outside (for example a reset). The page is not told. */
  setParam(index, value) {
    this.values[index] = value;
    this.#show(index, value);
  }

  /** Gives the levels of the outputs of the processor, and the colors of the outputs with a color
   * (`[red, green, blue]`, see the message `levels` of `rackkit-worklet.js`). */
  setOutputLevels(levels, colors) {
    this.outputLevels = levels;
    if (colors) this.outputColors = colors;
  }

  /** Stops the animation of the LEDs and the keys. */
  destroy() {
    cancelAnimationFrame(this.frame);
    this.stopKeys?.();
  }

  // ---------------------------------------------------------------- keys of the computer

  /** The keys in the attribute `data-key` of `el` (see `logic.parseKeys`). */
  #keysOf(el) {
    return logic.parseKeys(el.getAttribute("data-key"));
  }

  /**
   * A key of `data-key` holds a button while it is down, puts a switch in its next state, and turns or pushes an
   * encoder. A key with Ctrl, Alt or Meta, and a key in a field of a form, are not for the panel.
   */
  #listenToKeys() {
    if (this.keyActions.length === 0) return;
    const typing = (target) => target?.closest?.("input, textarea, select, [contenteditable]");
    const actions = (event) => this.keyActions.filter((action) => action.key === logic.normalizeKey(event.key));
    const held = new Set();

    const onDown = (event) => {
      if (event.ctrlKey || event.altKey || event.metaKey || typing(event.target)) return;
      const found = actions(event);
      if (found.length === 0) return;
      event.preventDefault();
      for (const action of found) {
        action.down(event.repeat);
        held.add(action);
      }
    };
    const onUp = (event) => {
      for (const action of actions(event)) {
        if (held.delete(action)) action.up();
      }
    };
    // the page loses the focus: the keys cannot go up in it
    const onBlur = () => {
      for (const action of held) action.up();
      held.clear();
    };
    window.addEventListener("keydown", onDown);
    window.addEventListener("keyup", onUp);
    window.addEventListener("blur", onBlur);
    this.stopKeys = () => {
      window.removeEventListener("keydown", onDown);
      window.removeEventListener("keyup", onUp);
      window.removeEventListener("blur", onBlur);
    };
  }

  // ---------------------------------------------------------------- the parameters

  #show(index, value) {
    for (const update of this.updaters[index]) update(value);
  }

  /** The person changes a parameter. */
  #change(index, value) {
    this.values[index] = value;
    this.#show(index, value);
    this.onParam(index, value);
    this.onReadout(`${this.paramNames[index]}: ${logic.formatParam(this.info.params[index], value)}`);
  }

  /**
   * The parameter of the element, or null. Without one, the console says that the element does nothing, like the
   * check of the panel in the build (see "Check the panel" in the book).
   */
  #paramOf(el, element) {
    const index = logic.findKey(this.paramKeys, el.id);
    if (index < 0) {
      warn(el, `no parameter has this key, so the ${element} does nothing.`);
      return null;
    }
    return { index, param: this.info.params[index] };
  }

  /** The parameter of a knob or a fader, or null if it has none or the element cannot show it. */
  #movingParamOf(el, element) {
    const target = this.#paramOf(el, element);
    if (target && logic.paramPosition(target.param, target.param.default) === null) {
      warn(el, `a ${element} cannot show this parameter, so it does nothing.`);
      return null;
    }
    return target;
  }

  /** Runs `move(event, dx, dy)` for the movements of the pointer that starts on `el`. */
  #drag(el, start, move, end = () => {}) {
    el.style.cursor = "grab";
    el.addEventListener("pointerdown", (event) => {
      event.preventDefault();
      try {
        el.setPointerCapture(event.pointerId);
      } catch {
        // a pointer that is not active (a synthetic event in a test)
      }
      let last = [event.clientX, event.clientY];
      start(event);

      const onMove = (e) => {
        // the Shift key moves it by a small part of the movement
        const fine = e.shiftKey ? logic.FINE_DRAG : 1;
        move(e, (e.clientX - last[0]) * fine, (e.clientY - last[1]) * fine);
        last = [e.clientX, e.clientY];
      };
      const onEnd = () => {
        el.removeEventListener("pointermove", onMove);
        el.removeEventListener("pointerup", onEnd);
        el.removeEventListener("pointercancel", onEnd);
        end();
      };
      el.addEventListener("pointermove", onMove);
      el.addEventListener("pointerup", onEnd);
      el.addEventListener("pointercancel", onEnd);
    });
  }

  /** The wheel over `el` moves the parameter, see `logic.wheelPosition`. */
  #wheel(el, index, param) {
    const state = { notches: 0 };
    el.addEventListener(
      "wheel",
      (event) => {
        event.preventDefault();
        state.notches += logic.wheelNotches(event.deltaY, event.deltaMode);
        const position = logic.paramPosition(param, this.values[index]);
        const moved = logic.wheelPosition(position, state, logic.steps(param), event.shiftKey);
        if (moved !== position) this.#change(index, logic.positionParamValue(param, moved));
      },
      { passive: false },
    );
  }

  // ---------------------------------------------------------------- knobs

  #buildKnobs() {
    for (const el of childrenOf(this.svg, "knobs")) {
      const target = this.#movingParamOf(el, "knob");
      if (!target) continue;
      const { index, param } = target;

      // the parts that turn, around the center of the knob without its shadows; a shadow lets the mouse through
      const { turning, shadows } = knobParts(el);
      const box = boxWithoutShadows(el, shadows);
      const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
      for (const part of shadows) part.style.pointerEvents = "none";
      const turners = turning.map((part) => turner(el, part, cx, cy));
      const count = logic.steps(param);
      const rotation =
        logic.parseRotation(el.getAttribute("data-rotation")) ?? logic.DEFAULT_ROTATION_DEGREES;
      const state = { raw: 0.5 };

      this.updaters[index].push((value) => {
        const angle = logic.knobAngle(logic.paramPosition(param, value), rotation);
        for (const turn of turners) turn(angle);
      });

      this.#drag(
        el,
        () => {
          // the knob is taken from where it is shown
          state.raw = logic.paramPosition(param, this.values[index]);
        },
        (_event, dx, dy) => {
          const width = this.svg.getBoundingClientRect().width;
          // sideways or up and down
          const position = logic.dragKnob(state, (dx - dy) / width, count);
          this.#change(index, logic.positionParamValue(param, position));
        },
      );

      el.addEventListener("dblclick", () => this.#change(index, param.default));
      this.#wheel(el, index, param);
    }
  }

  // ---------------------------------------------------------------- encoders

  /**
   * An encoder turns without end, in steps. Each step presses the parameter `<id>_up` or `<id>_down`, and a push
   * presses `<id>_push` (see `logic.EncoderGesture`). The parts with `on` or `off` show the push and do not turn.
   */
  #buildEncoders() {
    for (const el of childrenOf(this.svg, "encoders")) {
      const keys = logic.encoderKeys(el.id);
      const up = logic.findKey(this.paramKeys, keys.up);
      const down = logic.findKey(this.paramKeys, keys.down);
      const push = logic.findKey(this.paramKeys, keys.push);
      for (const [index, key, direction] of [[up, keys.up, "up"], [down, keys.down, "down"]]) {
        if (index < 0) warn(el, `no parameter has the key \`${key}\`, so the encoder does not turn ${direction}.`);
      }

      // the pictures of the push; without a parameter, the push is never down
      const isPush = (id) => ["on", "off"].includes(logic.stateShow(id)?.kind);
      const pictures = stateParts(el).filter(({ show }) => show.kind === "on" || show.kind === "off");
      if (push >= 0) {
        this.#showParts(push, this.info.params[push], pictures);
      } else {
        for (const { part, show } of pictures) part.style.display = logic.showsState(show, 0) ? "inline" : "none";
      }

      // the parts that turn, as in a knob, but without the pictures of the push
      const { turning: parts, shadows } = knobParts(el);
      let turning = parts.filter((part) => !pictures.some((picture) => picture.part === part));
      if (parts.length === 1 && parts[0] === el && pictures.length > 0) {
        turning = partItems(el, isPush)
          .filter((item) => !item.word)
          .map((item) => item.part);
      }
      const box = boxWithoutShadows(el, shadows);
      const [cx, cy] = [box.x + box.width / 2, box.y + box.height / 2];
      for (const part of shadows) part.style.pointerEvents = "none";
      const turners = turning.map((part) => turner(el, part, cx, cy));
      const detents = logic.parseDetents(el.getAttribute("data-detents")) ?? logic.DEFAULT_DETENTS;

      // a press of a button: its second state and back
      const press = (index) => {
        if (index < 0) return;
        const before = this.values[index];
        this.#change(index, logic.secondValue(this.info.params[index]));
        this.#change(index, before);
      };
      let shown = 0;
      let pushBefore = null;
      const act = (action) => {
        switch (action.kind) {
          case "turn":
            for (let n = 0; n < Math.abs(action.steps); n++) press(action.steps > 0 ? up : down);
            shown = (((shown + action.steps) % detents) + detents) % detents;
            for (const turn of turners) turn((shown * 360) / detents);
            break;
          case "pushDown":
            if (push < 0) break;
            pushBefore = this.values[push];
            this.#change(push, logic.secondValue(this.info.params[push]));
            break;
          case "pushUp":
            if (push >= 0 && pushBefore !== null) this.#change(push, pushBefore);
            pushBefore = null;
            break;
          case "click":
            press(push);
            break;
        }
      };

      let gesture = null;
      let timer = null;
      this.#drag(
        el,
        () => {
          gesture = new logic.EncoderGesture();
          // the push goes down when the mouse button is held still
          timer = setTimeout(() => gesture?.hold(logic.HOLD_MS).forEach(act), logic.HOLD_MS);
        },
        (_event, dx, dy) => {
          // the width of the panel is one full turn, sideways or up and down
          const width = this.svg.getBoundingClientRect().width;
          gesture?.drag(Math.hypot(dx, dy), ((dx - dy) / width) * detents).forEach(act);
        },
        () => {
          clearTimeout(timer);
          gesture?.release().forEach(act);
          gesture = null;
        },
      );

      // the keys: a step down, a step up (also with the repeat of a held key) and the push
      const keyNames = this.#keysOf(el);
      if (keyNames.length === 2 || keyNames.length === 3) {
        for (const [key, steps] of [[keyNames[0], -1], [keyNames[1], 1]]) {
          this.keyActions.push({ key, down: () => act({ kind: "turn", steps }), up: () => {} });
        }
        if (keyNames.length === 3) {
          let down = false;
          this.keyActions.push({
            key: keyNames[2],
            down: (repeat) => {
              if (repeat || down) return;
              down = true;
              act({ kind: "pushDown" });
            },
            up: () => {
              if (down) act({ kind: "pushUp" });
              down = false;
            },
          });
        }
      } else if (keyNames.length > 0) {
        warn(el, "an encoder has two or three keys in data-key, so its keys do nothing.");
      }

      // one step for each notch; with the mouse button held, the encoder is pushed
      const wheel = { notches: 0 };
      el.addEventListener(
        "wheel",
        (event) => {
          event.preventDefault();
          const notches = logic.wheelNotches(event.deltaY, event.deltaMode);
          if (gesture) {
            gesture.wheel(notches).forEach(act);
            return;
          }
          wheel.notches += notches;
          const whole = Math.trunc(wheel.notches);
          wheel.notches -= whole;
          if (whole !== 0) act({ kind: "turn", steps: whole });
        },
        { passive: false },
      );
    }
  }

  // ---------------------------------------------------------------- faders

  #buildFaders() {
    for (const el of childrenOf(this.svg, "faders")) {
      const track = findPart(el, "track");
      const cap = findPart(el, "cap");
      if (!track || !cap) {
        warn(el, `the fader has no part with \`${track ? "cap" : "track"}\` in its id, so it does nothing.`);
        continue;
      }
      const target = this.#movingParamOf(el, "fader");
      if (!target) continue;
      const { index, param } = target;

      const base = cap.getAttribute("transform") ?? "";
      const count = logic.steps(param);

      // where the cap is, and where it can go, in pixels of the page
      const trackBox = clientBox(track);
      const capBox = clientBox(cap);
      const [start, end] = logic.capTravel(trackBox, capBox);
      const center = [capBox.x + capBox.width / 2, capBox.y + capBox.height / 2];
      const offsets = [
        [start[0] - center[0], start[1] - center[1]],
        [end[0] - center[0], end[1] - center[1]],
      ];
      const travel = [offsets[1][0] - offsets[0][0], offsets[1][1] - offsets[0][1]];
      const unit = this.svg.getScreenCTM().a; // pixels of the page for one unit of the SVG

      // a vector in pixels of the page, in the coordinates of the parent of the cap
      const toLocal = (vx, vy) => {
        const m = cap.parentNode.getScreenCTM();
        const det = m.a * m.d - m.b * m.c;
        return [(m.d * vx - m.c * vy) / det, (-m.b * vx + m.a * vy) / det];
      };

      let position = logic.paramPosition(param, param.default);
      this.updaters[index].push((value) => {
        position = logic.paramPosition(param, value);
        const scale = this.svg.getScreenCTM().a / unit;
        const [x, y] = toLocal(
          (offsets[0][0] + position * travel[0]) * scale,
          (offsets[0][1] + position * travel[1]) * scale,
        );
        cap.setAttribute("transform", `translate(${x} ${y}) ${base}`.trim());
      });

      this.#drag(
        cap,
        () => {
          position = logic.paramPosition(param, this.values[index]);
        },
        (_event, dx, dy) => {
          const scale = this.svg.getScreenCTM().a / unit;
          position = logic.dragFader(position, [dx, dy], [travel[0] * scale, travel[1] * scale]);
          const shown = count > 0 ? logic.snapPosition(position, count) : position;
          this.#change(index, logic.positionParamValue(param, shown));
        },
      );

      cap.addEventListener("dblclick", () => this.#change(index, param.default));
      this.#wheel(cap, index, param);
    }
  }

  // ---------------------------------------------------------------- switches and buttons

  /** The parts of a switch with a state word show only in their state (see `logic.stateShow`). */
  #showStates(el, index, param) {
    this.#showParts(index, param, stateParts(el));
  }

  /** Shows each part `{ part, show }` only in its state. */
  #showParts(index, param, parts) {
    if (parts.length === 0) return;

    this.updaters[index].push((value) => {
      const state = logic.paramState(param, value);
      for (const { part, show } of parts) {
        part.style.display = logic.showsState(show, state) ? "inline" : "none";
      }
    });
  }

  #buildSwitches() {
    for (const el of childrenOf(this.svg, "switches")) {
      const target = this.#paramOf(el, "switch");
      if (!target) continue;
      const { index, param } = target;
      this.#showStates(el, index, param);

      el.style.cursor = "pointer";
      el.addEventListener("pointerdown", (event) => {
        event.preventDefault();
        this.#change(index, logic.nextValue(param, this.values[index]));
      });
      for (const key of this.#keysOf(el)) {
        this.keyActions.push({
          key,
          down: (repeat) => {
            if (!repeat) this.#change(index, logic.nextValue(param, this.values[index]));
          },
          up: () => {},
        });
      }
    }

    for (const el of childrenOf(this.svg, "buttons")) {
      const target = this.#paramOf(el, "button");
      if (!target) continue;
      const { index, param } = target;
      this.#showStates(el, index, param);
      let before = 0;

      // the second state while the button is held, and what it was before when it is let go
      this.#drag(
        el,
        () => {
          before = this.values[index];
          this.#change(index, logic.secondValue(param));
        },
        () => {},
        () => this.#change(index, before),
      );
      el.style.cursor = "pointer";

      // a key holds the button too
      for (const key of this.#keysOf(el)) {
        let keyBefore = null;
        this.keyActions.push({
          key,
          down: (repeat) => {
            if (repeat || keyBefore !== null) return;
            keyBefore = this.values[index];
            this.#change(index, logic.secondValue(param));
          },
          up: () => {
            if (keyBefore !== null) this.#change(index, keyBefore);
            keyBefore = null;
          },
        });
      }
    }
  }

  // ---------------------------------------------------------------- selectors

  /**
   * A selector has a button for each state: each part with `pos1`, `pos2`, ... in its id. A press puts the
   * state of the button. In a button, a part with `on` shows only in its state and a part with `off` in the others.
   */
  #buildSelectors() {
    for (const el of childrenOf(this.svg, "selectors")) {
      const target = this.#paramOf(el, "selector");
      if (!target) continue;
      const { index, param } = target;

      const lamps = [];
      for (const { part: button, show } of stateParts(el)) {
        if (show.kind !== "pos") continue;
        const { position } = show;
        for (const { part, show: word } of stateParts(button)) {
          if (word.kind === "on") lamps.push({ part, show: { kind: "pos", position } });
          if (word.kind === "off") lamps.push({ part, show: { kind: "except", position } });
        }

        button.style.cursor = "pointer";
        button.addEventListener("pointerdown", (event) => {
          event.preventDefault();
          this.#change(index, logic.stateValue(param, position));
        });
      }
      this.#showParts(index, param, lamps);
    }
  }

  // ---------------------------------------------------------------- randomizers

  /**
   * A randomizer gives each parameter of its attribute `data-randomize` a random value (see `logic.randomValue`),
   * except a parameter whose lock is in a state after its first. An element with `data-back` and the id of a
   * randomizer gives the parameters the values before the last press of the randomizer. With the ids of more
   * randomizers, it goes back over the presses of all of them, the last press first. The parameters of the
   * attribute `data-remember` of the randomizer also get their values before the press, after the others: the
   * press does not change them, but the processor can move them after the press. Parts with `on` show while the
   * element is pressed, parts with `off` while it is not.
   */
  #buildRandomizers() {
    const history = new logic.RandomHistory();

    for (const el of childrenOf(this.svg, "randomizers")) {
      const back = logic.parseBack(el.getAttribute("data-back"));
      const targets = logic.parseRandomize(el.getAttribute("data-randomize"));
      let press;

      if (targets.length > 0) {
        const keys = targets
          .map(({ key, lock }) => ({
            index: logic.findKey(this.paramKeys, key),
            lock: lock === null ? -1 : logic.findKey(this.paramKeys, lock),
            key,
          }))
          .filter(({ index, key }) => {
            if (index < 0) warn(el, `no parameter has the key \`${key}\` of data-randomize, so it is ignored.`);
            return index >= 0;
          });
        const remembered = logic
          .parseRemember(el.getAttribute("data-remember"))
          .map((key) => {
            const index = logic.findKey(this.paramKeys, key);
            if (index < 0) warn(el, `no parameter has the key \`${key}\` of data-remember, so it is ignored.`);
            return index;
          })
          .filter((index) => index >= 0 && !keys.some((target) => target.index === index));
        press = () => {
          const replaced = [];
          for (const { index, lock } of keys) {
            if (lock >= 0 && logic.paramState(this.info.params[lock], this.values[lock]) > 0) continue;
            replaced.push([index, this.values[index]]);
            this.#change(index, logic.randomValue(this.info.params[index], Math.random()));
          }
          if (replaced.length === 0) return;
          for (const index of remembered) replaced.push([index, this.values[index]]);
          history.push(el.id, replaced);
        };
      } else if (back.length > 0) {
        press = () => {
          for (const [index, value] of history.pop(back) ?? []) this.#change(index, value);
        };
      } else {
        warn(el, "the randomizer has no parameters in data-randomize, so it does nothing.");
        continue;
      }

      const parts = stateParts(el);
      const showPressed = (state) => {
        for (const { part, show } of parts) {
          part.style.display = logic.showsState(show, state) ? "inline" : "none";
        }
      };
      showPressed(0);

      this.#drag(
        el,
        () => {
          showPressed(1);
          press();
        },
        () => {},
        () => showPressed(0),
      );
      el.style.cursor = "pointer";
    }
  }

  // ---------------------------------------------------------------- LEDs

  #buildLeds() {
    for (const el of childrenOf(this.svg, "leds")) {
      const lamp = [...el.querySelectorAll("[id]")].find((part) => logic.isOnId(part.id));
      if (!lamp) {
        warn(el, "the LED has no lamp: no part has the word on in its id. The LED does nothing.");
        continue;
      }

      const key = logic.ledKey(el.id);
      const output = logic.findKey(this.outputKeys, key);
      const param = output < 0 ? logic.findKey(this.paramKeys, key) : -1;
      if (output < 0 && param < 0) {
        warn(el, `no output and no parameter has the key \`${key}\`, so the LED does nothing.`);
        continue;
      }

      lamp.style.display = "inline";
      lamp.style.visibility = "visible";
      lamp.style.opacity = "0";
      const led = { lamp, output, param, shown: 0 };
      if (output >= 0 && this.info.outputs_list[output].color) led.tint = this.#tintFilter(lamp);
      this.leds.push(led);
    }
  }

  /** Puts the lamp of an RGB LED into a group with a filter that multiplies its color by the color
   * of the LED, as the window of the plugins does. A filter of the lamp itself stays. Returns the
   * matrix of the filter. */
  #tintFilter(lamp) {
    let defs = this.svg.querySelector(":scope > defs");
    if (!defs) {
      defs = document.createElementNS(SVG_NS, "defs");
      this.svg.prepend(defs);
    }
    const id = `rackkit-tint-${++tintFilters}`;
    const filter = document.createElementNS(SVG_NS, "filter");
    filter.setAttribute("id", id);
    filter.setAttribute("color-interpolation-filters", "sRGB");
    const matrix = document.createElementNS(SVG_NS, "feColorMatrix");
    matrix.setAttribute("type", "matrix");
    filter.append(matrix);
    defs.append(filter);

    const group = document.createElementNS(SVG_NS, "g");
    group.setAttribute("filter", `url(#${id})`);
    lamp.before(group);
    group.append(lamp);
    return { matrix, values: "" };
  }

  #animate() {
    let before = performance.now();
    const tick = (now) => {
      const seconds = (now - before) / 1000;
      before = now;

      for (const led of this.leds) {
        const target =
          led.output >= 0
            ? (this.outputLevels[led.output] ?? 0)
            : logic.paramLevel(this.info.params[led.param], this.values[led.param]);
        const shown = logic.ledStep(led.shown, target, seconds);
        if (shown !== led.shown) {
          led.shown = shown;
          led.lamp.style.opacity = String(shown);
        }
        // an LED that is off keeps its last tint while it fades out
        const tint = led.tint && logic.ledTint(this.outputColors[led.output] ?? [0, 0, 0]);
        if (tint) {
          const [r, g, b] = tint;
          const values = `${r} 0 0 0 0  0 ${g} 0 0 0  0 0 ${b} 0 0  0 0 0 1 0`;
          if (values !== led.tint.values) {
            led.tint.matrix.setAttribute("values", values);
            led.tint.values = values;
          }
        }
      }
      this.frame = requestAnimationFrame(tick);
    };
    this.frame = requestAnimationFrame(tick);
  }
}

/**
 * The controls of a module without a panel: a slider for each parameter that is not hidden, and a
 * check box for each switch. It has the interface of `RackkitPanel` that the pages use, so a page
 * works with both (see `makePanel`).
 */
export class RackkitSliders {
  constructor(container, info, options = {}) {
    this.info = info;
    this.onParam = options.onParam ?? (() => {});
    this.onReadout = options.onReadout ?? (() => {});
    this.values = info.params.map((param) => param.default);
    this.paramNames = info.params.map((param) => param.name);
    this.paramKeys = info.params.map((param) => param.key);
    this.outputKeys = info.outputs_list.map((output) => output.key);
    this.outputLevels = info.outputs_list.map(() => 0);
    this.outputColors = info.outputs_list.map(() => null);
    this.keyActions = [];
    /** For each parameter, the function that shows a value, or nothing for a hidden parameter */
    this.updaters = info.params.map(() => null);

    this.root = document.createElement("div");
    this.root.className = "rackkit-sliders";
    if (options.width) this.root.style.width = `${options.width}px`;
    info.params.forEach((param, index) => {
      if (!param.hidden) this.#addControl(param, index);
    });
    container.replaceChildren(this.root);
    this.values.forEach((value, index) => this.updaters[index]?.(value));
  }

  #addControl(param, index) {
    const id = `rackkit-slider-${++sliders}`;
    const label = document.createElement("label");
    label.htmlFor = id;
    label.textContent = param.name;
    const input = document.createElement("input");
    input.id = id;
    const shown = document.createElement("output");
    shown.htmlFor = id;

    if (param.type === "bool") {
      input.type = "checkbox";
      input.addEventListener("change", () => this.#change(index, input.checked ? 1 : 0));
      this.updaters[index] = (value) => {
        input.checked = value > 0.5;
        shown.textContent = logic.formatParam(param, value);
      };
    } else {
      const count = logic.steps(param);
      input.type = "range";
      input.min = "0";
      input.max = "1";
      input.step = count > 1 ? String(1 / (count - 1)) : "any";
      input.addEventListener("input", () => {
        const value = logic.positionParamValue(param, Number(input.value));
        if (value !== null) this.#change(index, value);
      });
      this.updaters[index] = (value) => {
        const position = logic.paramPosition(param, value);
        if (position !== null) input.value = String(position);
        shown.textContent = logic.formatParam(param, value);
      };
    }
    this.root.append(label, input, shown);
  }

  #change(index, value) {
    this.values[index] = value;
    this.updaters[index]?.(value);
    this.onParam(index, value);
    this.onReadout(`${this.paramNames[index]}: ${logic.formatParam(this.info.params[index], value)}`);
  }

  /** Sets a parameter from outside (for example a reset). The page is not told. */
  setParam(index, value) {
    this.values[index] = value;
    this.updaters[index]?.(value);
  }

  /** Keeps the levels of the outputs. The sliders show no LEDs. */
  setOutputLevels(levels, colors) {
    this.outputLevels = levels;
    if (colors) this.outputColors = colors;
  }

  destroy() {}
}

/** The number of the sliders on the page, for their unique ids */
let sliders = 0;

/** The panel of the module, or sliders if the module has no panel (`svgText` is empty). */
export function makePanel(container, svgText, info, options = {}) {
  return svgText ? new RackkitPanel(container, svgText, info, options) : new RackkitSliders(container, info, options);
}
