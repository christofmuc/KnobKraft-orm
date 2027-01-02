"""Parameter-aware Sequential Prophet Rev2 adaptation.

SysEx framing is delegated to GenericSequential.  The parameter table mirrors
the native Rev2 implementation in synths/sequential-rev2/Rev2Patch.cpp.  Values
remain native until PatchTrans applies semantic or calibrated mappings.
"""

from __future__ import annotations

from functools import cache
from pathlib import Path
import sys

from sequential import GenericSequential
import testing


DEVICE_ID = 0x2F
LAYER_SIZE = 1024
DECODED_SIZE = 2048
TRANSMITTED_SIZE = 2046

_generic = GenericSequential(
    "Sequential Prophet Rev2 (parameter-aware)", DEVICE_ID, 8, 128,
    name_len=20, name_position=235,
    blank_out_zones=[(1259, 20)],
    friendlyBankName=lambda bank: ("U" if bank < 4 else "F") + str((bank % 4) + 1),
    numberOfLayers=2,
    layerNameIndex=[(235, 20), (1259, 20)],
)
_generic.install(sys.modules[__name__])


def adaptationId():
    return "sequential.prophet_rev2"


_OFF_ON = ["Off", "On"]
_OSC_SHAPES = ["Off", "Sawtooth", "Sawtooth + Triangle", "Triangle", "Pulse"]
_LFO_SHAPES = ["Triangle", "Reverse Sawtooth", "Sawtooth", "Square", "Random"]
_GLIDE_MODES = ["Fixed Rate", "Fixed Rate A", "Fixed Time", "Fixed Time A"]
_FILTER_POLES = ["2-pole (12 dB/octave)", "4-pole (24 dB/octave)"]
_KEY_MODES = ["Low Note", "High Note", "Last Note", "Low Retrigger", "High Retrigger", "Last Retrigger"]
_CLOCK_DIVIDES = ["Half Note", "Quarter Note", "8th Note", "8th Half Swing", "8th Full Swing", "8th Triplet", "16th Note", "16th Half Swing", "16th Full Swing", "16th Triplet", "32nd Note", "32nd Triplet", "64th Triplet"]
_ARP_MODES = ["Up", "Down", "Up + Down", "Random", "Assign"]
_FX_TYPES = ["Off", "Mono Delay", "Stereo Delay", "BBD Delay", "Chorus", "High Phaser", "Low Phaser", "Maestro Phaser", "Flanger 1", "Flanger 2", "Reverb", "Ring Modulator", "Distortion", "High-pass Filter"]
_LAYER_MODES = ["Single", "Stacked", "Split"]
_MOD_SOURCES = ["Off", "Sequencer Track 1", "Sequencer Track 2", "Sequencer Track 3", "Sequencer Track 4", "LFO 1", "LFO 2", "LFO 3", "LFO 4", "Filter Envelope", "Amplifier Envelope", "Envelope 3", "Pitch Bend", "Mod Wheel", "Pressure", "Breath", "Foot Controller", "Expression", "Velocity", "Note Number", "Noise", "DC", "Audio Output"]
_MOD_DESTINATIONS = ["Off", "Oscillator 1 Frequency", "Oscillator 2 Frequency", "All Oscillator Frequency", "Oscillator Mix", "Noise Level", "Sub Oscillator Level", "Oscillator 1 Shape", "Oscillator 2 Shape", "All Oscillator Shape", "Filter Cutoff", "Filter Resonance", "Filter Audio Mod", "VCA Level", "Pan", "LFO 1 Frequency", "LFO 2 Frequency", "LFO 3 Frequency", "LFO 4 Frequency", "All LFO Frequency", "LFO 1 Amount", "LFO 2 Amount", "LFO 3 Amount", "LFO 4 Amount", "All LFO Amount", "Filter Envelope Amount", "Amplifier Envelope Amount", "Envelope 3 Amount", "All Envelope Amount", "Filter Envelope Attack", "Amplifier Envelope Attack", "Envelope 3 Attack", "All Envelope Attack", "Filter Envelope Decay", "Amplifier Envelope Decay", "Envelope 3 Decay", "All Envelope Decay", "Filter Envelope Release", "Amplifier Envelope Release", "Envelope 3 Release", "All Envelope Release", "Modulation 1 Amount", "Modulation 2 Amount", "Modulation 3 Amount", "Modulation 4 Amount", "Modulation 5 Amount", "Modulation 6 Amount", "Modulation 7 Amount", "Modulation 8 Amount", "Oscillator Slop", "Effect Mix", "Effect Parameter 1", "Effect Parameter 2", "Sequencer Slew"]


def _parameter_specs():
    specs = []

    def add(name, index, minimum=0, maximum=127, choices=None, active=None, length=None):
        specs.append({"name": name, "index": index, "minimum": minimum,
                      "maximum": maximum, "choices": choices,
                      "active": active, "length": length})

    add("Oscillator 1 Frequency", 0, 0, 120)
    add("Oscillator 1 Fine Tune", 2, 0, 100)
    add("Oscillator 1 Shape", 4, choices=_OSC_SHAPES)
    add("Oscillator 1 Pulse Width", 6, 0, 99, active=lambda d, o: d[o + 4] == 4)
    add("Oscillator 1 Glide", 8)
    add("Oscillator 1 Keyboard", 10, choices=_OFF_ON)
    add("Oscillator 1 Note Reset", 12, choices=_OFF_ON)
    add("Oscillator 2 Frequency", 1, 0, 120)
    add("Oscillator 2 Fine Tune", 3, 0, 100)
    add("Oscillator 2 Shape", 5, choices=_OSC_SHAPES)
    add("Oscillator 2 Pulse Width", 7, 0, 99, active=lambda d, o: d[o + 5] == 4)
    add("Oscillator 2 Glide", 9)
    add("Oscillator 2 Keyboard", 11, choices=_OFF_ON)
    add("Oscillator 2 Note Reset", 13, choices=_OFF_ON)
    add("Oscillator Mix", 14)
    add("Sub Oscillator Level", 15)
    add("Noise Level", 16)
    add("Oscillator Sync", 17, choices=_OFF_ON)
    add("Glide Mode", 18, choices=_GLIDE_MODES)
    add("Glide On", 19, choices=_OFF_ON)
    add("Pitch Bend Range", 20, 0, 12)
    add("Oscillator Slop", 21)
    add("Filter Cutoff", 22, 0, 164)
    add("Filter Resonance", 23)
    add("Filter Keyboard Amount", 24)
    add("Filter Audio Mod", 25)
    add("Filter Poles", 26, choices=_FILTER_POLES)
    add("VCA Initial Level", 27)
    add("Program Volume", 28)
    add("Pan Spread", 29)
    add("Envelope 3 Destination", 30, choices=_MOD_DESTINATIONS)
    add("Envelope 3 Repeat", 31, choices=_OFF_ON)
    add("Filter Envelope Amount", 32, 0, 254)
    add("Amplifier Envelope Amount", 33)
    add("Envelope 3 Amount", 34, 0, 254)
    add("Filter Envelope Velocity", 35)
    add("Amplifier Envelope Velocity", 36)
    add("Envelope 3 Velocity", 37)
    for stage, base in (("Delay", 38), ("Attack", 41), ("Decay", 44), ("Sustain", 47), ("Release", 50)):
        add(f"Filter Envelope {stage}", base)
        add(f"Amplifier Envelope {stage}", base + 1)
        add(f"Envelope 3 {stage}", base + 2)
    for lfo in range(1, 5):
        add(f"LFO {lfo} Frequency", 52 + lfo, 0, 150)
        add(f"LFO {lfo} Shape", 56 + lfo, choices=_LFO_SHAPES)
        add(f"LFO {lfo} Amount", 60 + lfo)
        add(f"LFO {lfo} Destination", 64 + lfo, choices=_MOD_DESTINATIONS)
        add(f"LFO {lfo} Clock Sync", 68 + lfo, choices=_OFF_ON)
        add(f"LFO {lfo} Key Sync", 72 + lfo, choices=_OFF_ON)
    for slot in range(1, 9):
        source_index = 76 + slot
        add(f"Modulation {slot} Source", source_index, choices=_MOD_SOURCES,
            active=lambda d, o, i=source_index: d[o + i] != 0 and d[o + i + 16] != 0)
        add(f"Modulation {slot} Amount", 84 + slot, 0, 254,
            active=lambda d, o, i=source_index: d[o + i] != 0 and d[o + i + 16] != 0)
        add(f"Modulation {slot} Destination", 92 + slot, choices=_MOD_DESTINATIONS,
            active=lambda d, o, i=source_index: d[o + i] != 0 and d[o + i + 16] != 0)
    for name, amount_index, destination_index in (
        ("Mod Wheel", 101, 102), ("Pressure", 103, 104),
        ("Breath", 105, 106), ("Velocity", 107, 108), ("Foot", 109, 110)):
        add(f"{name} Amount", amount_index, 0, 254,
            active=lambda d, o, i=destination_index: d[o + i] != 0)
        add(f"{name} Destination", destination_index, choices=_MOD_DESTINATIONS,
            active=lambda d, o, i=destination_index: d[o + i] != 0)
    for track in range(1, 5):
        add(f"Gated Sequencer Track {track} Destination", 110 + track, choices=_MOD_DESTINATIONS)
    add("Effect Type", 115, choices=_FX_TYPES)
    add("Effect On", 116, choices=_OFF_ON)
    add("Effect Mix", 117)
    add("Effect Parameter 1", 118, 0, 255)
    add("Effect Parameter 2", 119, 0, 127)
    add("Effect Clock Sync", 120, choices=_OFF_ON)
    add("Key Mode", 122, choices=_KEY_MODES)
    add("Unison On", 123, choices=_OFF_ON)
    add("Unison Mode", 124, 0, 16)
    add("Tempo", 130, 30, 250)
    add("Clock Divide", 131, choices=_CLOCK_DIVIDES)
    add("Arpeggiator Mode", 132, choices=_ARP_MODES)
    add("Arpeggiator Octaves", 133, 0, 2)
    add("Arpeggiator Repeats", 134, 0, 3)
    add("Arpeggiator Relatch", 135, choices=_OFF_ON)
    add("Arpeggiator On", 136, choices=_OFF_ON)
    add("Sequencer Mode", 137, choices=["Gated", "Polyphonic"])
    add("Gated Sequencer Mode", 138, choices=["Normal", "No Reset", "No Gate", "No Gate/Reset", "Key Step"])
    for track in range(1, 5):
        add(f"Gated Sequencer Track {track} Steps", 124 + (track * 16), length=16)
    add("Unison Detune", 208)
    add("Pan Modulation Mode", 209, choices=["Alternate", "Fixed"])
    # SysEx stores whole bytes, including 255 for tied notes and zero for
    # unused velocities. Keep the raw codes intact across unpacking and edits.
    for voice in range(1, 7):
        start = 256 + ((voice - 1) * 128)
        add(f"Polyphonic Sequencer Voice {voice} Notes", start, maximum=255, length=64)
        add(f"Polyphonic Sequencer Voice {voice} Velocities", start + 64, maximum=255, length=64)
    return specs


_LAYER_SPECS = _parameter_specs()
_GLOBAL_SPECS = [
    {"name": "Layer Mode", "index": 231, "minimum": 0, "maximum": 2,
     "choices": _LAYER_MODES, "active": None, "length": None, "global": True},
    {"name": "Split Point", "index": 232, "minimum": 0, "maximum": 120,
     "choices": None, "active": lambda d, o: d[231] == 2, "length": None, "global": True},
]


def _expanded_specs():
    expanded = []
    for layer, offset in (("A", 0), ("B", LAYER_SIZE)):
        for spec in _LAYER_SPECS:
            item = dict(spec)
            item.update({"layer": layer, "offset": offset,
                         "name": f"Layer {layer} {spec['name']}"})
            # Only the last two bytes of the entire dump are absent (layer B).
            if item["length"] is not None:
                item["length"] = min(item["length"], TRANSMITTED_SIZE - offset - item["index"])
            expanded.append(item)
    expanded.extend(_GLOBAL_SPECS)
    for parameter_id, spec in enumerate(expanded):
        spec["param_id"] = parameter_id
    return expanded


_SPECS = _expanded_specs()
_SPEC_BY_ID = {spec["param_id"]: spec for spec in _SPECS}


def _payload(patch):
    if not (isSingleProgramDump(patch) or isEditBufferDump(patch)):
        return None
    data = _generic.unescapeSysex(_generic.getDataBlock(patch))
    if len(data) < TRANSMITTED_SIZE:
        return None
    return data + [0] * (DECODED_SIZE - len(data))


def _decode(data, spec):
    index = spec["index"] + spec.get("offset", 0)
    length = spec["length"]
    if length is not None:
        return data[index:index + length]
    raw = data[index]
    choices = spec["choices"]
    return choices[raw] if choices is not None and raw < len(choices) else raw


def _encode(value, spec):
    choices = spec["choices"]
    if choices is not None:
        if isinstance(value, str):
            if value not in choices:
                raise ValueError(f"{value!r} is not valid for {spec['name']}")
            value = choices.index(value)
        elif type(value) is not int or not 0 <= value < len(choices):
            raise ValueError(f"Invalid choice index {value!r} for {spec['name']}")
    if spec["length"] is not None:
        if not isinstance(value, (list, tuple)) or len(value) != spec["length"]:
            raise ValueError(f"{spec['name']} requires {spec['length']} values")
        if not all(isinstance(v, int) and spec["minimum"] <= v <= spec["maximum"] for v in value):
            raise ValueError(f"invalid list value for {spec['name']}")
        return list(value)
    if not isinstance(value, int) or not spec["minimum"] <= value <= spec["maximum"]:
        raise ValueError(f"{value!r} is outside {spec['minimum']}..{spec['maximum']} for {spec['name']}")
    return value


@cache
def parameterDefinitions():
    result = []
    for spec in _SPECS:
        definition = {"param_id": spec["param_id"], "name": spec["name"],
                      "description": spec["name"]}
        if spec["length"] is not None:
            definition.update(param_type="list", values=[spec["minimum"], spec["maximum"]],
                              list_length=spec["length"],
                              test_values=[
                                  [spec["minimum"]] * spec["length"],
                                  [spec["maximum"]] * spec["length"],
                              ])
        elif spec["choices"] is not None:
            definition.update(param_type="choice", values=list(spec["choices"]))
        else:
            definition.update(param_type="value", values=[spec["minimum"], spec["maximum"]])
            if spec["maximum"] - spec["minimum"] > 16:
                definition["test_values"] = [
                    spec["minimum"],
                    (spec["minimum"] + spec["maximum"]) // 2,
                    spec["maximum"],
                ]
        if "layer" in spec:
            definition["layer"] = spec["layer"]
        result.append(definition)
    return result


def parameterValues(patch, onlyActive=False):
    data = _payload(patch)
    if data is None:
        return []
    layer_mode = data[231]
    result = []
    for spec in _SPECS:
        if onlyActive and spec.get("layer") == "B" and layer_mode == 0:
            continue
        value = _decode(data, spec)
        active = spec.get("active")
        if onlyActive and active is not None and not active(data, spec.get("offset", 0)):
            continue
        result.append({"param_id": spec["param_id"], "value": value})
    return result


def setParameterValues(patch, new_values=None):
    if new_values is None:
        return False
    if not new_values:
        return True
    data = _payload(patch)
    if data is None:
        return False
    applied = False
    for entry in new_values:
        spec = _SPEC_BY_ID.get(entry.get("param_id"))
        if spec is None:
            return False
        value = _encode(entry.get("value"), spec)
        index = spec["index"] + spec.get("offset", 0)
        if spec["length"] is None:
            data[index] = value
        else:
            data[index:index + spec["length"]] = value
        applied = True
    if not applied:
        return False
    patch[:] = _repack(patch, data)
    return True, patch


def _repack(patch, data):
    header_length = _generic.headerLen(patch)
    old_encoded = patch[header_length:-1]
    encoded = _generic.escapeSysex(data[:TRANSMITTED_SIZE])
    # The last seven-bit packing header contains unused bits for the two
    # omitted nominal bytes. Preserve them so an unchanged edit is byte exact.
    last_header = (TRANSMITTED_SIZE // 7) * 8
    encoded[last_header] = (encoded[last_header] & 0x03) | (old_encoded[last_header] & 0x7C)
    return patch[:header_length] + encoded + [0xF7]


def renamePatch(message, new_name):
    return _rename_layer(message, 0, new_name)


def setLayerName(messages, layerNo, new_name):
    return _rename_layer(messages, layerNo, new_name)


def _rename_layer(message, layer, new_name):
    data = _payload(message)
    if data is None or layer not in (0, 1):
        raise ValueError("not a Rev2 program or edit-buffer dump")
    position = 235 + (layer * LAYER_SIZE)
    for index in range(20):
        data[position + index] = ord(new_name[index]) if index < len(new_name) else ord(" ")
    return _repack(message, data)


def make_test_data():
    fixture = Path(__file__).resolve().parents[1] / "synths" / "sequential-rev2" / "resources" / "Rev2_InitPatch.syx"
    message = list(fixture.read_bytes())
    def programs(data):
        del data
        return [testing.ProgramTestData(
            message=message, name="Basic Program A", number=256,
            rename_name="PARAMETER TEST", second_layer_name="Basic Program B"
        )]
    return testing.TestData(sysex=str(fixture), program_generator=programs)
