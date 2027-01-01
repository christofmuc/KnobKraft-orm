import pytest

import KorgDW8000 as dw


def test_parameter_edits_preserve_surrounding_midi_and_generate_live_messages():
    payload = [0] * 51
    prefix = dw.program_change(2, 9)
    suffix = dw.createStoreToProgramMessage(2, 9)
    patch = prefix + dw.convertFromLegacyFormat(2, payload) + suffix
    assert dw.setParameterValues(patch, [
        {"param_id": 1, "value": "Sine"}, {"param_id": 2, "value": 21}
    ]) == (True, patch)
    payload[1:3] = [15, 21]
    assert patch == prefix + dw.convertFromLegacyFormat(2, payload) + suffix
    assert dw.parameterValues(payload, False) == dw.parameterValues(patch, False)
    assert dw.createSetValueMessages(2, patch, [1, 2]) == [
        0xf0, 0x42, 0x32, 0x03, 0x41, 1, 15, 0xf7,
        0xf0, 0x42, 0x32, 0x03, 0x41, 2, 21, 0xf7,
    ]


def test_invalid_edits_leave_the_patch_unchanged():
    patch = [0] * 51
    with pytest.raises(ValueError):
        dw.setParameterValues(patch, [{"param_id": 1, "value": "Sine"}, {"param_id": 2, "value": 32}])
    assert patch == [0] * 51
    assert not dw.setParameterValues(patch, [{"param_id": -1, "value": 4}])
    assert dw.createSetValueMessages(0, patch, [-1]) == []
    assert dw.createSetValueMessages(0, [0xf0, 0xf7], [1]) == []


@pytest.mark.parametrize("index", [1.5, -0.5])
def test_fractional_choice_rejects_entire_batch(index):
    patch = [0] * 51
    with pytest.raises(ValueError):
        dw.setParameterValues(patch, [{"param_id": 2, "value": 21}, {"param_id": 0, "value": index}])
    assert patch == [0] * 51
