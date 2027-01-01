#pragma once

#include <juce_gui_extra/juce_gui_extra.h>
#include "DetailedParametersCapability.h"
#include "Synth.h"

// A session owns a private patch copy. Only a host-supplied output can send MIDI.
class WebEditor final : public juce::DocumentWindow
{
public:
    using Output = std::function<bool(const std::vector<juce::MidiMessage>&)>;
    WebEditor();
    ~WebEditor() override;
    void closeButtonPressed() override;
    void visibilityChanged() override;
    void load(std::shared_ptr<midikraft::Synth>, std::shared_ptr<midikraft::DataFile>,
              MidiProgramNumber, const juce::String& title, MidiChannel, Output);
    void clear();

private:
    struct Control {
        int id;
        juce::String name;
        int minimum, maximum, initial, value;
        juce::StringArray choices;
    };
    void snapshot();
    void apply(const juce::var&);
    void toggleLive(const juce::var&);
    void report(const juce::String&);

    juce::WebBrowserComponent* browser = nullptr;
    std::shared_ptr<midikraft::Synth> synth;
    std::shared_ptr<midikraft::SynthParametersCapability> parameters;
    std::shared_ptr<midikraft::DataFile> working;
    MidiChannel channel = MidiChannel::invalidChannel();
    Output output;
    std::vector<Control> controls;
    int generation = 0;
    bool ready = false, live = false;
};
