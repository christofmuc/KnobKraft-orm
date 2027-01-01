#pragma once

#include <juce_gui_extra/juce_gui_extra.h>
#include "TypedNamedValue.h"

// The window belongs to one synth. The owner replaces it when its model changes.
class WebEditor final : public juce::DocumentWindow, private juce::ValueTree::Listener,
                        private juce::AsyncUpdater
{
public:
    WebEditor(const TypedNamedValueSet&, juce::ValueTree, bool hasPatch);
    ~WebEditor() override;
    void patchChanged(bool hasPatch);
    void closeButtonPressed() override;
    void visibilityChanged() override;

private:
    void snapshot();
    void apply(const juce::var&);
    void valueTreePropertyChanged(juce::ValueTree&, const juce::Identifier&) override;
    void handleAsyncUpdate() override;

    TypedNamedValueSet parameters;
    juce::ValueTree tree;
    juce::WebBrowserComponent* browser = nullptr;
    std::vector<int> lastSent;
    int generation = 1;
    bool ready = false;
    bool loaded;
};
