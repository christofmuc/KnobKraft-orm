from pathlib import Path

import importlib.util
import sys
import pytest


MODULE = Path(__file__).with_name("Sequential Prophet Rev2.py")
spec = importlib.util.spec_from_file_location("sequential_prophet_rev2", MODULE)
Rev2 = importlib.util.module_from_spec(spec)
sys.modules[spec.name] = Rev2
spec.loader.exec_module(Rev2)


def _patch():
    return list(next(iter(Rev2.make_test_data().programs)).message.byte_list)


def test_repacking_preserves_unused_bits_and_rejects_bad_lists_atomically():
    patch = _patch()
    patch[-4] |= 0x7c
    original = patch.copy()
    defs = _definitions_by_name()
    shape = defs["Layer B Oscillator 2 Shape"]["param_id"]
    steps = defs["Layer A Gated Sequencer Track 1 Steps"]["param_id"]
    with pytest.raises(ValueError):
        Rev2.setParameterValues(patch, [{"param_id": shape, "value": "Pulse"},
                                        {"param_id": steps, "value": [1, 2]}])
    assert patch == original
    assert Rev2.setParameterValues(patch, [{"param_id": shape, "value": _values_by_id(patch)[shape]}])
    assert patch == original


def _definitions_by_name():
    return {item["name"]: item for item in Rev2.parameterDefinitions()}


def _values_by_id(patch, only_active=False):
    return {item["param_id"]: item["value"] for item in Rev2.parameterValues(patch, only_active)}


def test_parameter_model_covers_both_layers_and_global_mode():
    definitions = Rev2.parameterDefinitions()
    names = {item["name"] for item in definitions}

    assert len(definitions) == 304
    assert "Layer A Oscillator 1 Shape" in names
    assert "Layer B Effect Type" in names
    assert "Layer A Polyphonic Sequencer Voice 6 Velocities" in names
    assert "Layer Mode" in names


def test_single_mode_only_reports_layer_a_as_active():
    patch = _patch()
    definitions = _definitions_by_name()
    active = _values_by_id(patch, only_active=True)

    assert definitions["Layer A Oscillator 1 Shape"]["param_id"] in active
    assert definitions["Layer B Oscillator 1 Shape"]["param_id"] not in active


def test_layer_b_scalar_and_layer_a_list_roundtrip_independently():
    patch = _patch()
    definitions = _definitions_by_name()
    shape = definitions["Layer B Oscillator 2 Shape"]
    steps = definitions["Layer A Gated Sequencer Track 1 Steps"]
    before = _values_by_id(patch)
    replacement_steps = list(range(16))

    assert Rev2.setParameterValues(patch, [
        {"param_id": shape["param_id"], "value": "Pulse"},
        {"param_id": steps["param_id"], "value": replacement_steps},
    ])
    after = _values_by_id(patch)

    assert after[shape["param_id"]] == "Pulse"
    assert after[steps["param_id"]] == replacement_steps
    assert after[definitions["Layer A Oscillator 2 Shape"]["param_id"]] == before[
        definitions["Layer A Oscillator 2 Shape"]["param_id"]
    ]


def test_final_velocity_cells_are_transmitted_only_for_layer_a():
    patch = _patch()
    defs = _definitions_by_name()
    a, b = [defs[f"Layer {layer} Polyphonic Sequencer Voice 6 Velocities"] for layer in "AB"]
    assert (a["list_length"], b["list_length"]) == (64, 62)
    values = _values_by_id(patch)
    velocities = values[a["param_id"]]
    velocities[-2:] = [128, 255]
    assert Rev2.setParameterValues(patch, [{"param_id": a["param_id"], "value": velocities}])
    assert Rev2._payload(patch)[1022:1024] == [128, 255]
    assert _values_by_id(patch)[b["param_id"]] == values[b["param_id"]]
    with pytest.raises(ValueError):
        Rev2.setParameterValues(patch, [{"param_id": b["param_id"], "value": velocities}])


def test_numeric_choice_indices_are_limited_to_defined_labels():
    patch = _patch()
    shape = _definitions_by_name()["Layer A Oscillator 1 Shape"]["param_id"]
    assert Rev2.setParameterValues(patch, [{"param_id": shape, "value": 4}])
    assert _values_by_id(patch)[shape] == "Pulse"
    before = patch.copy()
    for invalid in (-1, 5, 127, 1.5):
        with pytest.raises(ValueError):
            Rev2.setParameterValues(patch, [{"param_id": shape, "value": 0},
                                           {"param_id": shape, "value": invalid}])
        assert patch == before
