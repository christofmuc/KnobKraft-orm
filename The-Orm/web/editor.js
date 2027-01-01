import { RackkitPanel } from './rackkit/rackkit-panel.js';

const backend = window.__JUCE__.backend;
const byId = id => document.getElementById(id);
const surface = byId('panel');
const list = byId('list');
const search = byId('search');
let generation, definitions = [], panel, active;
const rows = new Map();

// The SVG contains only generated numeric IDs and geometry. Adaptation text
// is inserted as textContent after Rackkit mounts the drawing.
function drawing(parameters) {
    const cols = 4;
    const boxes = [], knobs = [];
    parameters.forEach(({ key }, n) => {
        const x = n % cols * 160, y = Math.floor(n / cols) * 146;
        boxes.push(`<g transform="translate(${x} ${y})">
            <rect width="154" height="140" rx="8" fill="#202c39"/>
            <text id="name-${key}" x="77" y="23"/>
            <text id="value-${key}" x="77" y="125" fill="#7fe0c6"/>
        </g>`);
        knobs.push(`<g id="${key}" transform="translate(${x+77} ${y+71})">
            <circle r="35" fill="#0e161e"/>
            <circle r="30" fill="#344352" stroke="#647380"/>
            <path id="${key}_pointer" d="M0 -24V-10" stroke="#7fe0c6" stroke-width="4" stroke-linecap="round"/>
        </g>`);
    });
    return `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 640 ${146*Math.ceil(parameters.length/cols)}"
        text-anchor="middle" fill="#e3edf3" font-family="Segoe UI" font-size="15">
        ${boxes.join('')}<g id="knobs">${knobs.join('')}</g></svg>`;
}

function fit(element, text) {
    element.textContent = text;
    element.removeAttribute('textLength');
    if (element.getComputedTextLength() > 144) {
        element.setAttribute('lengthAdjust', 'spacingAndGlyphs');
        element.setAttribute('textLength', 144);
    }
}

function show(id, value) {
    const d = definitions[id];
    d.value = value;
    const row = rows.get(id);
    if (!row) return;
    row.input.value = value;
    const display = d.choices?.[value] ?? String(value);
    if (row.output) row.output.textContent = display;
    if (row.knob !== undefined) {
        panel.setParam(row.knob, value);
        fit(byId('value-p'+id), display);
    }
}

function edit(id, value, fromKnob) {
    const d = definitions[id], row = rows.get(id);
    if (d.value !== value) {
        show(id, value);
        backend.emitEvent('edit', [generation, id, value]);
    }
    active?.classList.remove('active');
    active = row.label;
    active.classList.add('active');
    byId('status').textContent = d.name + ' · ' + (d.choices?.[value] ?? value);
    const target = fromKnob ? active : byId('p'+id);
    target?.scrollIntoView({block:'nearest'});
}

function render() {
    panel?.destroy();
    panel = active = undefined;
    rows.clear();
    list.replaceChildren();
    surface.replaceChildren();
    const params = [];
    const query = search.value.toLowerCase().trim();
    definitions.forEach((d, id) => {
        if (!d.name.toLowerCase().includes(query)) return;
        const label = document.createElement('label');
        label.textContent = d.name;
        const input = document.createElement(d.choices ? 'select' : 'input');
        const row = {label, input};
        rows.set(id, row);
        if (d.choices) {
            d.choices.forEach((name, i) => input.add(new Option(name, i)));
        } else {
            input.type = 'range';
            input.min = d.min;
            input.max = d.max;
            row.output = document.createElement('output');
            label.append(row.output);
        }
        input.disabled = d.min === d.max;
        input.oninput = () => edit(id, Number(input.value), false);
        label.append(input);
        list.append(label);
        if (!input.disabled) {
            row.knob = params.length;
            params.push({id, key:'p'+id, name:d.name, type:d.choices?'enum':'int',
                min:d.min, max:d.max, variants:d.choices, default:d.initial});
        }
    });
    byId('count').textContent = rows.size + ' / ' + definitions.length;
    if (params.length) {
        panel = new RackkitPanel(surface, drawing(params), {params, outputs_list:[]}, {
            width: 2400,
            onParam: (index, value) => edit(params[index].id, value, true)
        });
        for (const p of params) fit(byId('name-'+p.key), p.name);
    } else {
        surface.textContent = definitions.length ? 'No editable parameters match.' : 'Select a patch from a synth with parameter support.';
    }
    for (const id of rows.keys()) show(id, definitions[id].value);
    surface.scrollTop = list.scrollTop = 0;
}

search.oninput = render;
byId('about').onclick = async () => {
    const license = byId('license');
    license.querySelector('pre').textContent = await (await fetch('rackkit/rackkit-LICENSE.txt')).text();
    license.showModal();
};
backend.addEventListener('snapshot', ([version, items]) => {
    generation = version;
    definitions = items.map(d => ({...d, initial:d.value}));
    byId('status').textContent = 'Drag or scroll a knob. Double-click to restore its loaded value.';
    render();
});
backend.addEventListener('changes', ([version, changes]) => {
    if (version === generation) for (const [id, value] of changes) show(id, value);
});
backend.emitEvent('ready', null);
