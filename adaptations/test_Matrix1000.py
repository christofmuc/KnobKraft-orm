import Matrix1000


def _example_patch():
    test_data = Matrix1000.make_test_data()
    return list(next(iter(test_data.programs)).message.byte_list)


def _definition_by_name():
    return {
        definition["name"]: definition
        for definition in Matrix1000.parameterDefinitions()
    }


def _value_by_id(patch, only_active=False):
    return {
        entry["param_id"]: entry["value"]
        for entry in Matrix1000.parameterValues(patch, only_active)
    }


def test_parameter_model_covers_all_stored_matrix_parameters():
    definitions = Matrix1000.parameterDefinitions()

    assert len(definitions) == 146
    assert [definition["param_id"] for definition in definitions] == list(range(146))
    assert definitions[0]["name"] == "Keyboard Mode"
    assert definitions[-1]["name"] == "Matrix Modulation Bus 9 Destination"


def test_parameter_values_can_report_only_active_controls():
    patch = _example_patch()

    assert len(Matrix1000.parameterValues(patch)) == 146
    active = _value_by_id(patch, only_active=True)
    definitions = _definition_by_name()
    assert definitions["DCO 1 Variable Wave"]["param_id"] not in active
    assert definitions["DCO Sync Mode"]["param_id"] not in active
    assert active[definitions["DCO 1 Pulse Wave"]["param_id"]] == "On"


def test_setting_bitfield_preserves_sibling_and_rebuilds_checksum():
    patch = _example_patch()
    definitions = _definition_by_name()
    pitch_bend_id = definitions["DCO 1 Pitch Bend"]["param_id"]
    vibrato_id = definitions["DCO 1 Vibrato"]["param_id"]
    before = _value_by_id(patch)
    new_value = "Off" if before[pitch_bend_id] == "On" else "On"

    assert Matrix1000.setParameterValues(
        patch, [{"param_id": pitch_bend_id, "value": new_value}]
    )

    after = _value_by_id(patch)
    assert after[pitch_bend_id] == new_value
    assert after[vibrato_id] == before[vibrato_id]
    assert patch[-2] == sum(Matrix1000.denibble(patch, 5, len(patch) - 2)) & 0x7f


def test_setting_signed_modulation_amount_roundtrips():
    patch = _example_patch()
    definition = _definition_by_name()["VCF Frequency by Env 1 Amount"]

    assert Matrix1000.setParameterValues(
        patch, [{"param_id": definition["param_id"], "value": -64}]
    )

    assert _value_by_id(patch)[definition["param_id"]] == -64


def test_unsigned_fields_ignore_unrelated_upper_bits():
    patch = _example_patch()
    definitions = _definition_by_name()
    keyboard_mode = definitions["Keyboard Mode"]

    value = _value_by_id(patch)[keyboard_mode["param_id"]]

    assert value in keyboard_mode["values"]
    edit = Matrix1000.convertToEditBuffer(0, patch)
    data = Matrix1000.denibble(edit, 5, len(edit) - 2)
    data[8] = 0xfc
    edit[5:-2] = Matrix1000.nibble(data)
    assert Matrix1000.setParameterValues(edit, [{"param_id": 0, "value": "Unison"}])
    assert Matrix1000.denibble(edit, 5, len(edit) - 2)[8] == 0xfe
    assert Matrix1000.isEditBufferDump(edit)
    assert Matrix1000.parameterValues(edit[:-1]) == []


def test_active_portamento_and_ramp_parameters_follow_all_native_uses():
    patch = _example_patch()
    definitions = _definition_by_name()
    changes = [
        {"param_id": definitions["DCO 1 Portamento"]["param_id"], "value": "On"},
        {"param_id": definitions["VCF Portamento"]["param_id"], "value": "Off"},
        {
            "param_id": definitions["LFO 1 Amplitude by Ramp 1 Amount"]["param_id"],
            "value": 1,
        },
    ]
    assert Matrix1000.setParameterValues(patch, changes)
    active_ids = _value_by_id(patch, only_active=True)

    assert definitions["Portamento Initial Rate"]["param_id"] in active_ids
    assert definitions["Ramp 1 Rate"]["param_id"] in active_ids
