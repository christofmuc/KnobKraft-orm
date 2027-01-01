#include "doctest/doctest.h"
#include "GenericAdaptation.h"
#include "Patch.h"
#include "Rev2.h"
#include "Rev2Patch.h"
#include <pybind11/embed.h>

namespace py = pybind11;
using midikraft::SynthParametersCapability;

TEST_CASE("native Rev2 parameters include the last choice and both independent layers") {
    midikraft::Rev2 synth;
    midikraft::Synth::PatchData data(2046, 0);
    data[4] = 4;
    data[1024 + 4] = 1;
    data[1024 + 140] = 52;
    auto patch = std::make_shared<midikraft::Rev2Patch>(data, MidiProgramNumber::invalidProgram());
    const auto defs = synth.getParameterDefinitions();
    const auto values = synth.getParameterValues(patch, false);
    REQUIRE(values.size() == defs.size());
    REQUIRE_FALSE(values.empty());
    CHECK(synth.getParameterValues(patch, true).size() == defs.size() / 2);
    for (size_t i = 0; i < defs.size(); ++i) {
        CHECK(values[i].param_id == defs[i].param_id);
        if (defs[i].name == "Layer A Osc 1 Shape Mod") {
            CHECK(defs[i].values.size() == 5);
            CHECK(values[i].value.toString() == "Pulse");
            CHECK(values[i + defs.size() / 2].value.toString() == "Saw");
        }
        if (defs[i].name == "Layer B Seq Track 1") {
            CHECK(values[i].value.size() == 16);
            CHECK((int)values[i].value[0] == 52);
        }
    }
    CHECK(values.back().value.size() == 64);
    CHECK((int)values.back().value[63] == 0);
    const auto features = synth.createFeatureVector(patch);
    REQUIRE_FALSE(features.empty());
    patch->setAt(231, 1);
    CHECK(synth.getParameterValues(patch, true).size() == defs.size());
    CHECK(synth.createFeatureVector(patch).size() == features.size());
    CHECK(synth.getParameterValues(nullptr, false).empty());
}

TEST_CASE("native Rev2 init dump values fit the published parameter definitions") {
    midikraft::Rev2 synth;
    auto patch = std::make_shared<midikraft::Rev2Patch>(); // Bundled Rev2_InitPatch.syx
    const auto defs = synth.getParameterDefinitions();
    const auto values = synth.getParameterValues(patch, false);
    const auto features = synth.createFeatureVector(patch);
    REQUIRE(values.size() == defs.size());
    size_t offset = 0;
    int lfos = 0, noteTracks = 0, velocityTracks = 0;
    for (size_t i = 0; i < defs.size(); ++i) {
        const auto& d = defs[i];
        const auto& value = values[i].value;
        CAPTURE(d.name);
        if (d.name.ends_with("LFO 1 Freq")) {
            ++lfos;
            CHECK((int)d.values[1] == 150);
            CHECK((int)value == 134);
            CHECK(features.at(offset) == doctest::Approx(134.0 / 150));
        }
        if (d.name.ends_with("Poly Seq Note 1")) {
            ++noteTracks;
            REQUIRE(value.size() == 64);
            CHECK(value[2].toString() == "Tie");
            REQUIRE(d.values.size() == 256);
            CHECK(d.values[255].toString() == "Tie");
            CHECK(features.at(offset + 2 * 256 + 255) == 1.0f);
        }
        if (d.name.find("Poly Seq Vel") != std::string::npos) {
            ++velocityTracks;
            CHECK((int)d.values[0] == 0);
            CHECK((int)d.values[1] == 255);
            if (d.name.ends_with("Vel 1")) {
                CHECK((int)value[0] == 255);
                CHECK((int)value[7] == 0);
            }
        }
        const bool choices = d.param_type == midikraft::CHOICE || d.param_type == midikraft::CHOICE_LIST;
        offset += (value.isArray() ? value.size() : 1) * (choices ? d.values.size() : 1);
    }
    CHECK(offset == features.size());
    CHECK(lfos == 2);
    CHECK(noteTracks == 2);
    CHECK(velocityTracks == 12);
}

TEST_CASE("parameter capability requires both read hooks and allows read-only adaptations") {
    py::scoped_interpreter python;
    std::shared_ptr<SynthParametersCapability> params;
    for (const auto* hook : {"def parameterDefinitions(): return []", "def parameterValues(p, a): return []"}) {
        auto partial = knobkraft::GenericAdaptation::fromBinaryCode("partial_params",
            std::string("def name(): return 'Partial'\n") + hook);
        REQUIRE(partial);
        CHECK_FALSE(partial->hasCapability(params));
    }

    auto synth = knobkraft::GenericAdaptation::fromBinaryCode("parameter_reader", R"(
def name(): return 'Reader'
def parameterDefinitions():
    return [dict(param_id=42, name='Wave', param_type='choice', values=['Off','On'], cc_number=74),
            dict(param_id=17, name='Steps', param_type='list', values=[-64,63], nrpn_number=255)]
def parameterValues(data, active):
    assert data == [1,2]
    return [dict(param_id=42, value='On')] + ([] if active else [dict(param_id=17, value=[-5,6])])
)");
    REQUIRE(synth);
    REQUIRE(synth->hasCapability(params));
    SynthParametersCapability* raw = nullptr;
    REQUIRE(synth->hasCapability(&raw));
    CHECK(raw == params.get());
    auto definitions = params->getParameterDefinitions();
    REQUIRE(definitions.size() == 2);
    CHECK(definitions[0].param_id == 42);
    CHECK(definitions[0].param_type == midikraft::ParamType::CHOICE);
    CHECK(definitions[0].values[1].toString() == "On");
    CHECK(definitions[0].cc_number.value() == 74);
    CHECK(definitions[1].param_type == midikraft::ParamType::LIST);
    CHECK(definitions[1].nrpn_number.value() == 255);
    auto patch = std::make_shared<midikraft::DataFile>(0, midikraft::Synth::PatchData{1,2});
    CHECK(params->getParameterValues(patch, true).size() == 1);
    auto all = params->getParameterValues(patch, false);
    REQUIRE(all.size() == 2);
    CHECK((int)all[1].value[0] == -5);
    CHECK_FALSE(params->setParameterValues(patch, {{42, 0}}));
    CHECK(params->createSetValueMessages(MidiChannel::fromZeroBase(0), patch, {42}).empty());
    CHECK(params->createFeatureVector(patch).empty());
}

TEST_CASE("parameter writes commit validated bytes only and recover from Python exceptions") {
    py::scoped_interpreter python;
    auto synth = knobkraft::GenericAdaptation::fromBinaryCode("parameter_writer", R"(
def name(): return 'Writer'
def parameterDefinitions(): return []
def parameterValues(patch, active): return []
def setParameterValues(patch, edits):
    assert edits[0]['param_id'] == 17
    value = edits[0]['value']
    patch[0] = 99
    if value == 0: return False, patch
    if value == 1: raise ValueError('rejected')
    if value == 2: return True, [256]
    if value == 3: return True
    if value == [1,2]: return True, [5,6]
    return [7,8]
def createSetValueMessages(channel, data, ids):
    if ids == [99]: return [0xb0, 74, 12, 0xf0, 1]
    assert channel == 3 and ids == [17]
    return [0xb0 | channel, 74, data[0]]
def createFeatureVector(data): return [0.25, 0.75]
)");
    REQUIRE(synth);
    std::shared_ptr<SynthParametersCapability> params;
    REQUIRE(synth->hasCapability(params));
    auto patch = std::make_shared<midikraft::DataFile>(0, midikraft::Synth::PatchData{3,4});
    for (int value : {0,1,2}) {
        CHECK_FALSE(params->setParameterValues(patch, {{17, value}}));
        CHECK(patch->data().at(0) == 3);
        CHECK(PyErr_Occurred() == nullptr);
    }
    REQUIRE(params->setParameterValues(patch, {{17, 3}}));
    CHECK(patch->data().at(0) == 99);
    REQUIRE(params->setParameterValues(patch, {{17, juce::Array<juce::var>{1,2}}}));
    CHECK(patch->data().at(0) == 5);
    REQUIRE(params->setParameterValues(patch, {{17, "On"}}));
    CHECK(params->createSetValueMessages(MidiChannel::fromZeroBase(3), patch, {99}).empty());
    auto messages = params->createSetValueMessages(MidiChannel::fromZeroBase(3), patch, {17});
    REQUIRE(messages.size() == 1);
    CHECK(messages[0].getChannel() == 4);
    CHECK(messages[0].getControllerNumber() == 74);
    CHECK(messages[0].getControllerValue() == 7);
    CHECK(params->createFeatureVector(patch).at(1) == 0.75f);
}
