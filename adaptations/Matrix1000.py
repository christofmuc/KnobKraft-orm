#
#   Copyright (c) 2020 Christof Ruch. All rights reserved.
#
#   Dual licensed: Distributed under Affero GPL license by default, an MIT license is available for purchase
#

# Note that for real life usage the native C++ implementation of the Matrix1000 is more powerful and should be used
# This is an example adaption to show how a fully working adaption can look like
from functools import cache
from typing import List

import knobkraft
import testing


def name():
    return "Matrix 1000 Adaptation"


def adaptationId():
    return "oberheim.matrix1000"


def createDeviceDetectMessage(channel):
    # This is a sysex generic device detect message
    return [0xf0, 0x7e, channel, 0x06, 0x01, 0xf7]


def needsChannelSpecificDetection():
    return True


def channelIfValidDeviceResponse(message):
    # The Matrix 1000 answers with 15 bytes
    if (len(message) == 15
            and message[0] == 0xf0  # Sysex
            and message[1] == 0x7e  # Non-realtime
            and message[3] == 0x06  # Device request
            and message[4] == 0x02  # Device request reply
            and message[5] == 0x10  # Oberheim
            and message[6] == 0x06  # Matrix
            and message[7] == 0x00
            and message[8] == 0x02  # Family member Matrix 1000
            and message[9] == 0x00):
        # Extract the current MIDI channel from index 2 of the message
        return message[2]
    return -1


def createEditBufferRequest(channel):
    return [0xf0, 0x10, 0x06, 0x04, 4, 0, 0xf7]


def isEditBufferDump(message):
    return (len(message) > 3
            and message[0] == 0xf0
            and message[1] == 0x10  # Oberheim
            and message[2] == 0x06  # Matrix
            and message[3] == 0x0d)  # Single Program to Edit Buffer message


def bankDescriptors():
    banks = [{"bank": x, "name": bankName(x), "size": 100, "isROM": x >= 2, "type": "Patch"} for x in range(10)]
    return banks


def bankAndProgramFromPatchNumber(patchNo):
    return patchNo // 100, patchNo % 100


def createBankSelect(bank):
    return [0xf0, 0x10, 0x06, 0x0a, bank, 0xf7]


def createProgramDumpRequest(channel, patchNo):
    bank, program = bankAndProgramFromPatchNumber(patchNo)
    return createBankSelect(bank) + [0xf0, 0x10, 0x06, 0x04, 1, program, 0xf7]


def isSingleProgramDump(message):
    return (len(message) > 3
            and message[0] == 0xf0
            and message[1] == 0x10  # Oberheim
            and message[2] == 0x06  # Matrix
            and message[3] == 0x01)  # Single Patch Data


def nameFromDump(message):
    if isSingleProgramDump(message) or isEditBufferDump(message):
        # To extract the name from the Matrix 1000 program dump, we
        # need to correctly de-nibble and then force the first 8 bytes into ASCII
        patchData = denibble(message, 5, len(message) - 2)
        # The Matrix 6 stores only 6 bit of ASCII, folding the letters into the range 0 to 31
        return ''.join([chr(x if x >= 32 else x + 0x40) for x in patchData[0:8]])
    raise Exception("Neither edit buffer nor program dump")


def renamePatch(message, new_name):
    if isSingleProgramDump(message) or isEditBufferDump(message):
        # The Matrix 1000 stores only 6 bit of ASCII, folding the letters into the range 0 to 31
        valid_name = [ord(x) if ord(x) < 0x60 else (ord(x) - 0x20) for x in new_name]
        new_name_nibbles = nibble([(valid_name[i] & 0x7f) if i < len(new_name) else 0x20 for i in range(8)])
        return rebuildChecksum(message[0:5] + new_name_nibbles + message[21:])
    raise Exception("Neither edit buffer nor program dump can't be converted")


def numberFromDump(message) -> int:
    if isSingleProgramDump(message):
        print(f"it is a single program dump: {message[4]}")
        return message[4]
    print(message)
    return -1


def convertToEditBuffer(channel, message):
    if isEditBufferDump(message):
        return message
    if isSingleProgramDump(message):
        # Both are "single patch data", but must be converted to "single patch data to edit buffer"
        return message[0:3] + [0x0d] + [0x00] + message[5:]
    raise Exception("Neither edit buffer nor program dump can't be converted")


def convertToProgramDump(channel, message, patchNo):
    if isSingleProgramDump(message) or isEditBufferDump(message):
        bank, program = bankAndProgramFromPatchNumber(patchNo)
        # Variant 1: Send the edit buffer and then a store edit buffer message
        return convertToEditBuffer(channel, message) + [0xf0, 0x10, 0x06, 0x0e, bank, program, 0, 0xf7]
        # Variant 2: Send a bank select and then a SinglePatchData package
        # return createBankSelect(bank) + message[0:4] + [program] + message[5:]
    raise Exception("Neither edit buffer nor program dump can't be converted")


def legacyLoadSupportedExtensions() -> List[str]:
    # This is a fake legacy loader for testing: treat regular sysex bytes as "legacy" input.
    return [".syx"]


def loadPatchesFromLegacyData(data: List[int], filename: str = "") -> List[List[int]]:
    if filename and not filename.lower().endswith(".syx"):
        # Example use of filename context: reject unsupported legacy file types early.
        return []

    patches = []
    for message in knobkraft.splitSysex(data):
        if isSingleProgramDump(message) or isEditBufferDump(message):
            patches.append(message)

    # Also support a single full message passed directly without needing to split.
    if len(patches) == 0 and (isSingleProgramDump(data) or isEditBufferDump(data)):
        patches.append(data)
    return patches


def bankName(bank_number):
    return "%03d-%03d" % (bank_number * 100, (bank_number + 1) * 100 - 1)


def rebuildChecksum(message):
    if isSingleProgramDump(message) or isEditBufferDump(message):
        data = denibble(message, 5, len(message) - 2)
        checksum = sum(data) & 0x7f
        return message[:-2] + [checksum, 0xf7]
    raise Exception("rebuildChecksum only implemented for single patch data yet")


def denibble(message, start, stop):
    return [message[x] | (message[x + 1] << 4) for x in range(start, stop, 2)]


def nibble(message):
    result = []
    for b in message:
        result.append(b & 0x0f)
        result.append((b & 0xf0) >> 4)
    return result


_LFO_WAVES = [
    "Triangle",
    "Up Sawtooth",
    "Down Sawtooth",
    "Square",
    "Random",
    "Noise",
    "Sampled Modulation",
    "Not Used",
]

_MODULATION_SOURCES = [
    "Unused Modulation",
    "Env 1",
    "Env 2",
    "Env 3",
    "LFO 1",
    "LFO 2",
    "Vibrato",
    "Ramp 1",
    "Ramp 2",
    "Keyboard",
    "Portamento",
    "Tracking Generator",
    "Keyboard Gate",
    "Velocity",
    "Release Velocity",
    "Pressure",
    "Pedal 1",
    "Pedal 2",
    "Lever 1",
    "Lever 2",
    "Lever 3",
]

_MODULATION_DESTINATIONS = [
    "Unused Modulation",
    "DCO 1 Frequency",
    "DCO 1 Pulse Width",
    "DCO 1 Waveshape",
    "DCO 2 Frequency",
    "DCO 2 Pulse Width",
    "DCO 2 Waveshape",
    "Mix Level",
    "VCF FM Amount",
    "VCF Frequency",
    "VCF Resonance",
    "VCA 1 Level",
    "VCA 2 Level",
    "Env 1 Delay",
    "Env 1 Attack",
    "Env 1 Decay",
    "Env 1 Release",
    "Env 1 Amplitude",
    "Env 2 Delay",
    "Env 2 Attack",
    "Env 2 Decay",
    "Env 2 Release",
    "Env 2 Amplitude",
    "Env 3 Delay",
    "Env 3 Attack",
    "Env 3 Decay",
    "Env 3 Release",
    "Env 3 Amplitude",
    "LFO 1 Speed",
    "LFO 1 Amplitude",
    "LFO 2 Speed",
    "LFO 2 Amplitude",
    "Portamento Time",
]

_KEYBOARD_MODES = ["Reassign", "Rotate", "Unison", "Reassign with Rob"]
_SYNC_MODES = ["No Sync", "Soft", "Medium", "Hard"]
_LAG_MODES = ["Constant Speed", "Constant Time", "Exponential 1", "Exponential 2"]
_LFO_TRIGGERS = ["No Trigger", "Single Trigger", "Multi Trigger", "External Trigger"]
_RAMP_MODES = ["Single Trigger", "Multi Trigger", "External Trigger", "External Gated"]
_OFF_ON = ["Off", "On"]
_MOD_SOURCE_INDEXES = tuple(range(104, 132, 3))


def _nonzero(payload, value):
    del payload
    return value != 0


def _portamento_enabled(payload, value):
    del value
    return bool(payload[21] & 0x01 or payload[23] & 0x01 or payload[29] & 0x01)


def _raw_mask_enabled(index, mask):
    return lambda payload, value: bool(payload[index] & mask)


def _modulation_source_used(source_code):
    return lambda payload, value: any(payload[index] == source_code for index in _MOD_SOURCE_INDEXES)


def _parameter_specs():
    specs = []

    def add(name, index, bits, choices=None, bit=None, active=None):
        specs.append({
            "param_id": len(specs),
            "name": name,
            "index": index,
            "bits": bits,
            "choices": choices,
            "bit": bit,
            "active": active,
        })

    add("Keyboard Mode", 8, 2, _KEYBOARD_MODES)
    add("DCO 1 Initial Frequency", 9, 6)
    add("DCO 1 Initial Waveshape", 10, 6, active=_raw_mask_enabled(13, 0x02))
    add("DCO 1 Initial Pulse Width", 11, 6, active=_raw_mask_enabled(13, 0x01))
    add("DCO 1 Pitch Bend", 12, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO 1 Vibrato", 12, 1, _OFF_ON, bit=1, active=_nonzero)
    add("DCO 1 Pulse Wave", 13, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO 1 Variable Wave", 13, 1, _OFF_ON, bit=1, active=_nonzero)
    add("DCO 2 Initial Frequency", 14, 6)
    add("DCO 2 Initial Waveshape", 15, 6, active=_raw_mask_enabled(18, 0x02))
    add("DCO 2 Initial Pulse Width", 16, 6, active=_raw_mask_enabled(18, 0x01))
    add("DCO 2 Pitch Bend", 17, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO 2 Vibrato", 17, 1, _OFF_ON, bit=1, active=_nonzero)
    add("DCO 2 Pulse Wave", 18, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO 2 Variable Wave", 18, 1, _OFF_ON, bit=1, active=_nonzero)
    add("DCO 2 Noise", 18, 1, _OFF_ON, bit=2, active=_nonzero)
    add("DCO 2 Detune", 19, -6, active=_raw_mask_enabled(18, 0x03))
    add("Oscillator Mix", 20, 6)
    add("DCO 1 Portamento", 21, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO 1 Click", 22, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO 2 Portamento", 23, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO 2 Keyboard Tracking", 23, 1, _OFF_ON, bit=1, active=_nonzero)
    add("DCO 2 Click", 24, 1, _OFF_ON, bit=0, active=_nonzero)
    add("DCO Sync Mode", 25, 2, _SYNC_MODES, active=_nonzero)
    add("VCF Initial Frequency", 26, 7)
    add("VCF Initial Resonance", 27, 6)
    add("VCF Lever 1", 28, 1, _OFF_ON, bit=0, active=_nonzero)
    add("VCF Vibrato", 28, 1, _OFF_ON, bit=1, active=_nonzero)
    add("VCF Portamento", 29, 1, _OFF_ON, bit=0, active=_nonzero)
    add("VCF Keyboard Tracking", 29, 1, _OFF_ON, bit=1, active=_nonzero)
    add("VCF FM Initial Amount", 30, 6)
    add("VCA 1 Initial Amount", 31, 6)
    add("Portamento Initial Rate", 32, 6, active=_portamento_enabled)
    add("Portamento Lag Mode", 33, 2, _LAG_MODES, active=_portamento_enabled)
    add("Legato Portamento", 34, 1, _OFF_ON, active=_portamento_enabled)
    add("LFO 1 Initial Speed", 35, 6)
    add("LFO 1 Trigger", 36, 2, _LFO_TRIGGERS)
    add("LFO 1 Lag", 37, 1, _OFF_ON)
    add("LFO 1 Waveshape", 38, 3, _LFO_WAVES)
    add("LFO 1 Retrigger Point", 39, 5)
    add("LFO 1 Sampled Source Number", 40, 5)
    add("LFO 1 Initial Amplitude", 41, 6)
    add("LFO 2 Initial Speed", 42, 6)
    add("LFO 2 Trigger", 43, 2, _LFO_TRIGGERS)
    add("LFO 2 Lag", 44, 1, _OFF_ON)
    add("LFO 2 Waveshape", 45, 3, _LFO_WAVES)
    add("LFO 2 Retrigger Point", 46, 5)
    add("LFO 2 Sampled Source Number", 47, 5)
    add("LFO 2 Initial Amplitude", 48, 6)

    for envelope in range(1, 4):
        base = 49 + ((envelope - 1) * 9)
        add(f"Env {envelope} Reset", base, 1, _OFF_ON, bit=0, active=_nonzero)
        add(f"Env {envelope} Multi Trigger", base, 1, _OFF_ON, bit=1, active=_nonzero)
        add(f"Env {envelope} External Trigger", base, 1, _OFF_ON, bit=2, active=_nonzero)
        add(f"Env {envelope} Initial Delay Time", base + 1, 6)
        add(f"Env {envelope} Initial Attack Time", base + 2, 6)
        add(f"Env {envelope} Initial Decay Time", base + 3, 6)
        add(f"Env {envelope} Sustain Level", base + 4, 6)
        add(f"Env {envelope} Initial Release Time", base + 5, 6)
        add(f"Env {envelope} Initial Amplitude", base + 6, 6)
        add(f"Env {envelope} Gated LFO Trigger", base + 7, 1, _OFF_ON, bit=0, active=_nonzero)
        add(f"Env {envelope} LFO Trigger", base + 7, 1, _OFF_ON, bit=1, active=_nonzero)
        add(f"Env {envelope} DADR Mode", base + 8, 1, _OFF_ON, bit=0, active=_nonzero)
        add(f"Env {envelope} Freerun", base + 8, 1, _OFF_ON, bit=1, active=_nonzero)

    tracking_used = _modulation_source_used(11)
    add("Tracking Generator Input Source", 76, 5, _MODULATION_SOURCES, active=tracking_used)
    for point in range(1, 6):
        add(f"Tracking Point {point}", 76 + point, 6, active=tracking_used)

    ramp_1_used = lambda payload, value: (
        payload[97] != 0 or any(payload[index] == 7 for index in _MOD_SOURCE_INDEXES)
    )
    ramp_2_used = lambda payload, value: (
        payload[98] != 0 or any(payload[index] == 8 for index in _MOD_SOURCE_INDEXES)
    )
    add("Ramp 1 Rate", 82, 6, active=ramp_1_used)
    add("Ramp 1 Mode", 83, 2, _RAMP_MODES, active=ramp_1_used)
    add("Ramp 2 Rate", 84, 6, active=ramp_2_used)
    add("Ramp 2 Mode", 85, 2, _RAMP_MODES, active=ramp_2_used)

    fixed_modulations = [
        ("DCO 1 Frequency by LFO 1 Amount", 86, _nonzero),
        ("DCO 1 Pulse Width by LFO 2 Amount", 87,
         lambda payload, value: value != 0 and bool(payload[13] & 0x01)),
        ("DCO 2 Frequency by LFO 1 Amount", 88, _nonzero),
        ("DCO 2 Pulse Width by LFO 2 Amount", 89, _nonzero),
        ("VCF Frequency by Env 1 Amount", 90, _nonzero),
        ("VCF Frequency by Pressure Amount", 91, _nonzero),
        ("VCA 1 by Velocity Amount", 92, _nonzero),
        ("VCA 2 by Env 2 Amount", 93, _nonzero),
        ("Env 1 Amplitude by Velocity Amount", 94, _nonzero),
        ("Env 2 Amplitude by Velocity Amount", 95, _nonzero),
        ("Env 3 Amplitude by Velocity Amount", 96, _nonzero),
        ("LFO 1 Amplitude by Ramp 1 Amount", 97, _nonzero),
        ("LFO 2 Amplitude by Ramp 2 Amount", 98, _nonzero),
        ("Portamento Rate by Velocity Amount", 99, _portamento_enabled),
        ("VCF FM Amount by Env 3 Amount", 100, _nonzero),
        ("VCF FM Amount by Pressure Amount", 101, _nonzero),
        ("LFO 1 Speed by Pressure Amount", 102, _nonzero),
        ("LFO 2 Speed by Keyboard Amount", 103, _nonzero),
    ]
    for parameter_name, index, active in fixed_modulations:
        add(parameter_name, index, -7, active=active)

    for bus in range(10):
        source_index = 104 + (bus * 3)
        bus_active = lambda payload, value, index=source_index: (
            payload[index] != 0 and payload[index + 2] != 0
        )
        add(f"Matrix Modulation Bus {bus} Source", source_index, 5,
            _MODULATION_SOURCES, active=bus_active)
        add(f"Matrix Modulation Bus {bus} Amount", source_index + 1, -7,
            active=bus_active)
        add(f"Matrix Modulation Bus {bus} Destination", source_index + 2, 6,
            _MODULATION_DESTINATIONS, active=bus_active)

    return specs


_MATRIX_PARAMETER_SPECS = _parameter_specs()
_MATRIX_SPEC_BY_ID = {spec["param_id"]: spec for spec in _MATRIX_PARAMETER_SPECS}


def _decode_parameter_value(payload, spec):
    raw_value = payload[spec["index"]]
    if spec["bit"] is not None:
        raw_value = (raw_value >> spec["bit"]) & 0x01
    elif spec["bits"] < 0 and raw_value >= 0x80:
        raw_value -= 0x100
    elif spec["bits"] > 0:
        raw_value &= (1 << spec["bits"]) - 1
    return raw_value


def _encode_parameter_value(value, spec):
    choices = spec["choices"]
    if choices is not None:
        if isinstance(value, str):
            try:
                value = choices.index(value)
            except ValueError:
                raise ValueError(f"{value!r} is not a valid value for {spec['name']}")
        elif not isinstance(value, int) or not 0 <= value < len(choices):
            raise ValueError(f"{value!r} is not a valid value for {spec['name']}")
    if not isinstance(value, int):
        raise ValueError(f"{value!r} is not an integer value for {spec['name']}")
    if spec["bit"] is not None:
        minimum, maximum = 0, 1
    elif spec["bits"] < 0:
        magnitude_bits = abs(spec["bits"])
        minimum, maximum = -(1 << (magnitude_bits - 1)), (1 << (magnitude_bits - 1)) - 1
    else:
        minimum, maximum = 0, (1 << spec["bits"]) - 1
    if not minimum <= value <= maximum:
        raise ValueError(
            f"{value!r} is outside {minimum}..{maximum} for {spec['name']}"
        )
    return value & 0xff


def _parameter_payload(patch):
    if not (isSingleProgramDump(patch) or isEditBufferDump(patch)):
        return None
    if len(patch) != 275 or patch[-1] != 0xF7:
        return None
    payload = denibble(patch, 5, len(patch) - 2)
    return payload


@cache
def parameterDefinitions():
    definitions = []
    for spec in _MATRIX_PARAMETER_SPECS:
        definition = {
            "param_id": spec["param_id"],
            "name": spec["name"],
            "description": spec["name"],
        }
        if spec["choices"] is not None:
            definition["param_type"] = "choice"
            definition["values"] = list(spec["choices"])
        else:
            definition["param_type"] = "value"
            if spec["bits"] < 0:
                magnitude_bits = abs(spec["bits"])
                definition["values"] = [
                    -(1 << (magnitude_bits - 1)),
                    (1 << (magnitude_bits - 1)) - 1,
                ]
            else:
                definition["values"] = [0, (1 << spec["bits"]) - 1]
        definitions.append(definition)
    return definitions


def parameterValues(patch, onlyActive=False):
    payload = _parameter_payload(patch)
    if payload is None:
        return []
    values = []
    for spec in _MATRIX_PARAMETER_SPECS:
        value = _decode_parameter_value(payload, spec)
        active = spec["active"]
        if onlyActive and active is not None and not active(payload, value):
            continue
        # Activity predicates need the numeric code, before 0 becomes "Off" or "No Sync".
        choices = spec["choices"]
        if choices is not None and 0 <= value < len(choices):
            value = choices[value]
        values.append({"param_id": spec["param_id"], "value": value})
    return values


def setParameterValues(patch, new_values=None):
    if new_values is None:
        return False
    if not new_values:
        return True
    payload = _parameter_payload(patch)
    if payload is None:
        return False
    applied = False
    for entry in new_values:
        spec = _MATRIX_SPEC_BY_ID.get(entry.get("param_id"))
        if spec is None:
            return False
        raw_value = _encode_parameter_value(entry.get("value"), spec)
        index = spec["index"]
        if spec["bit"] is not None:
            mask = 1 << spec["bit"]
            payload[index] = (payload[index] & ~mask) | ((raw_value & 0x01) << spec["bit"])
        elif spec["bits"] > 0:
            mask = (1 << spec["bits"]) - 1
            payload[index] = (payload[index] & ~mask) | raw_value
        else:
            payload[index] = raw_value
        applied = True
    if not applied:
        return False
    patch[:] = rebuildChecksum(patch[:5] + nibble(payload) + patch[-2:])
    return True, patch


# Test data picked up by test_adaptation.py
def make_test_data():
    import binascii
    patch_from_device = "f01006011002040e040b0402030a0300020103060302000c0000000901030001000c00000000000300020000000f0101000000010000000000040600000000010000000000020302000000080200000100060000000d000f030a03000000000000000009000f0300000000000000000f030d020f030000000000000000000000000f030d0204010000000000000f03080200000f030203080200000000090008020f000f010f020f03000000000000000000000000000000000f03000005000e0102030f030f03000000000000000000000000000000000000000001000f030b0003000f03040000000000000002000f030b000b000f030c000400010209000400020004000a00090c01000a000f03040057f7"
    patch_message = list(binascii.unhexlify(patch_from_device))

    def programs(data) -> List[testing.ProgramTestData]:
        yield testing.ProgramTestData(message=patch_message, name='BNK2: 16', number=16, rename_name="NEW NAME")

    def inspect_legacy_patches(adaptation, patches):
        assert len(patches) == 1
        assert adaptation.isSingleProgramDump(patches[0])
        assert adaptation.nameFromDump(patches[0]) == 'BNK2: 16'

    # Matrix1000 only has uppercase letters, so we need to specify a rename target name for the test
    # Flag for the generic tests that converting a program dump to a program dump might yield a new result, as there are two different
    # ways to express a program dump and we cannot guarantee that this always is idempotent
    return testing.TestData(program_generator=programs, not_idempotent=True,
                            legacy_loader_cases=[
                                testing.LegacyLoaderTestData(file_extension=".syx", file_content=patch_message,
                                                             expected_patch_count=1, patch_inspector=inspect_legacy_patches)
                            ])
