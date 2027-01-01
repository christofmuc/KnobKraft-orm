#include "doctest/doctest.h"
#include "GenericAdaptation.h"
#include "Matrix1000.h"
#include "Matrix1000Patch.h"

#include <filesystem>
#include <pybind11/embed.h>
#include <pybind11/stl.h>

namespace {
	using namespace midikraft;
	namespace py = pybind11;

	Synth::PatchData bytes(const MidiMessage& message)
	{
		return { message.getRawData(), message.getRawData() + message.getRawDataSize() };
	}

	TEST_CASE("Matrix-1000 native parameter definitions, reads and writes match the Python adaptation") {
		py::scoped_interpreter python;
		const auto path = std::filesystem::path(KNOBKRAFT_TEST_SOURCE_DIR) / "adaptations";
		py::module_::import("sys").attr("path").attr("insert")(0, path.string());
		auto adaptation = std::make_shared<knobkraft::GenericAdaptation>("Matrix1000");
		std::shared_ptr<SynthParametersCapability> reference;
		REQUIRE(adaptation->hasCapability(reference));
		auto matrix = std::make_shared<Matrix1000>();
		auto native = Capability::hasCapability<SynthParametersCapability>(matrix);
		REQUIRE(native);

		// Start both implementations from the same real device dump in Matrix1000.py.
		auto fixture = py::module_::import("Matrix1000").attr("make_test_data")();
		auto program = py::list(fixture.attr("programs"))[0].cast<py::object>();
		auto dump = program.attr("message").attr("byte_list").cast<Synth::PatchData>();
		REQUIRE(dump.size() == 275);
		auto patch = matrix->patchFromProgramDumpSysex({ MidiMessage(dump.data(), static_cast<int>(dump.size()), 0.0) });
		REQUIRE(patch);
		REQUIRE(patch->data().size() == 134);
		auto pythonPatch = std::make_shared<DataFile>(0, dump);
		auto compareDump = [&]() {
			auto message = matrix->patchToProgramDumpSysex(patch, MidiProgramNumber::fromZeroBase(dump[4]));
			REQUIRE(message.size() == 1);
			CHECK(bytes(message.front()) == pythonPatch->data());
		};
		auto compareValues = [&]() {
			for (bool active : {false, true}) {
				const auto actual = native->getParameterValues(patch, active);
				const auto expected = reference->getParameterValues(pythonPatch, active);
				REQUIRE(actual.size() == expected.size());
				if (!active) REQUIRE(actual.size() == 146);
				for (size_t i = 0; i < actual.size(); ++i) {
					CAPTURE(i);
					CAPTURE(active);
					CHECK(actual[i].param_id == expected[i].param_id);
					CHECK(actual[i].value.equalsWithSameType(expected[i].value));
				}
			}
		};
		compareDump();
		compareValues();
		// Oscillator-only portamento and fixed ramp modulation have no
		// corresponding filter flag or modulation bus in this configuration.
		const std::vector<ParamVal> routing = {
			{DCO_1_Fixed_Modulations_Portamento, "On"}, {DCO_2_Fixed_Modulations_Portamento, "Off"},
			{VCF_Keyboard_Modulation_Portamento, "Off"}, {LFO_1_Amp_by_Ramp_1_Amount, -17}
		};
		REQUIRE(native->setParameterValues(patch, routing));
		REQUIRE(reference->setParameterValues(pythonPatch, routing));
		compareDump();
		compareValues();
		const auto defs = native->getParameterDefinitions();
		const auto expected = reference->getParameterDefinitions();
		REQUIRE(defs.size() == 146);
		REQUIRE(expected.size() == defs.size());
		for (size_t i = 0; i < defs.size(); ++i) {
			const auto& d = defs[i];
			CAPTURE(i);
			CAPTURE(d.name);
			REQUIRE(d.param_id == expected[i].param_id);
			CHECK(d.name == expected[i].name);
			CHECK(d.description == expected[i].description);
			REQUIRE(d.param_type == expected[i].param_type);
			REQUIRE(d.values == expected[i].values);
			// Exercise both bounds or every choice. Compare the entire dump
			// after each edit, including adjacent fields and the checksum.
			for (const auto& value : *d.values.getArray()) {
				CAPTURE(value.toString().toStdString());
				const std::vector<ParamVal> edit = {{d.param_id, value}};
				REQUIRE(native->setParameterValues(patch, edit));
				REQUIRE(reference->setParameterValues(pythonPatch, edit));
				compareDump();
			}
		}
		compareValues();
		for (const int index : {0, 1}) {
			std::vector<ParamVal> edits;
			for (const auto& d : defs) edits.push_back({d.param_id, d.values[index]});
			REQUIRE(native->setParameterValues(patch, edits));
			REQUIRE(reference->setParameterValues(pythonPatch, edits));
			compareDump();
			compareValues();
		}
	}

	TEST_CASE("Matrix-1000 rejects incomplete patches and invalid batches without partial edits") {
		Matrix1000 matrix;
		auto patch = matrix.patchFromPatchData(Synth::PatchData(134, 0), MidiProgramNumber::invalidProgram());
		const auto original = patch->data();
		for (const auto& invalid : std::vector<ParamVal>{{-1, 0}, {146, 0}, {Keyboard_mode, "Unknown"},
				{Keyboard_mode, 4}, {DCO_2_Detune, -33}, {DCO_2_Detune, 32}, {VCF_Initial_Frequency_LSB, 128},
				{VCF_Initial_Frequency_LSB, 1.5}, {MM_Bus_0_Destination_Code, 33}}) {
			CHECK_FALSE(matrix.setParameterValues(patch, {{VCF_Initial_Frequency_LSB, 100}, invalid}));
			CHECK(patch->data() == original);
		}
		patch->setData(Synth::PatchData(133, 0));
		CHECK(matrix.getParameterValues(patch, false).empty());
		CHECK_FALSE(matrix.setParameterValues(patch, {{Keyboard_mode, 1}}));
		CHECK(matrix.createSetValueMessages(MidiChannel::fromZeroBase(0), patch, {Keyboard_mode}).empty());
		CHECK(matrix.getParameterValues(nullptr, true).empty());
	}

	TEST_CASE("Matrix-1000 preserves packed flags and sends one live edit per parameter or modulation path") {
		Matrix1000 matrix;
		auto data = Synth::PatchData(134, 0);
		data[18] = 0x82;
		data[26] = 0x80;
		auto patch = matrix.patchFromPatchData(data, MidiProgramNumber::invalidProgram());
		REQUIRE(matrix.setParameterValues(patch, {
			{DCO_2_Waveform_Enable_Pulse, "On"}, {DCO_2_Waveform_Enable_Noise, 1},
			{VCF_Initial_Frequency_LSB, 127}, {DCO_2_Detune, -32},
			{Matrix_Modulation_Bus_9_Source_Code, "Env 1"}, {M_Bus_9_Amount, -1},
			{MM_Bus_9_Destination_Code, "Portamento Time"}
		}));
		CHECK(patch->at(18) == 0x87);
		CHECK(patch->at(26) == 0xff);
		const auto channel = MidiChannel::fromZeroBase(4);
		auto messages = matrix.createSetValueMessages(channel, patch, {
			DCO_2_Waveform_Enable_Pulse, DCO_2_Waveform_Enable_Noise, VCF_Initial_Frequency_LSB, DCO_2_Detune,
			Matrix_Modulation_Bus_9_Source_Code, M_Bus_9_Amount, MM_Bus_9_Destination_Code
		});
		REQUIRE(messages.size() == 4);
		CHECK(bytes(messages[0]) == Synth::PatchData{0xf0, 0x10, 0x06, 0x06, 16, 7, 0xf7});
		CHECK(bytes(messages[1]) == Synth::PatchData{0xf0, 0x10, 0x06, 0x06, 21, 127, 0xf7});
		CHECK(bytes(messages[2]) == Synth::PatchData{0xf0, 0x10, 0x06, 0x06, 12, 96, 0xf7});
		CHECK(bytes(messages[3]) == Synth::PatchData{0xf0, 0x10, 0x06, 0x0b, 9, 1, 127, 32, 0xf7});
		CHECK(matrix.createSetValueMessages(channel, patch, {Keyboard_mode, -1}).empty());
		patch->setAt(132, 64);
		CHECK(matrix.createSetValueMessages(channel, patch, {Keyboard_mode, M_Bus_9_Amount}).empty());
		patch->setAt(19, 32);
		CHECK(matrix.createSetValueMessages(channel, patch, {DCO_2_Detune}).empty());
	}
}
