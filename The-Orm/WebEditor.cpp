#include "WebEditor.h"
#include "EditorResources.h"
#include "Capability.h"
#include "EditBufferCapability.h"
#include <map>

namespace {
using Browser = juce::WebBrowserComponent;

class LocalBrowser final : public Browser
{
public:
    using Browser::Browser;
    bool pageAboutToLoad(const juce::String& url) override
    {
        return url == getResourceProviderRoot() || url == "about:blank";
    }
    void newWindowAttemptingToLoad(const juce::String&) override {}
};

std::optional<Browser::Resource> resource(const juce::String& path)
{
    using namespace EditorResources;
    auto bytes = [](const char* data, int length, const char* mime) {
        auto* start = reinterpret_cast<const std::byte*>(data);
        return Browser::Resource{{start, start + length}, mime};
    };
    if (path == "/") return bytes(index_html, index_htmlSize, "text/html");
    if (path == "/editor.js") return bytes(editor_js, editor_jsSize, "text/javascript");
    if (path == "/rackkit/rackkit-panel.js") return bytes(rackkitpanel_js, rackkitpanel_jsSize, "text/javascript");
    if (path == "/rackkit/rackkit-logic.js") return bytes(rackkitlogic_js, rackkitlogic_jsSize, "text/javascript");
    if (path == "/rackkit/rackkit-LICENSE.txt") return bytes(rackkitLICENSE_txt, rackkitLICENSE_txtSize, "text/plain");
    return std::nullopt;
}
}

WebEditor::WebEditor()
    : DocumentWindow("KnobKraft Web Editor", juce::Colour(0xff141d26), allButtons)
{
    setUsingNativeTitleBar(true);
    setResizable(true, false);
    setResizeLimits(720, 440, 5000, 4000);
    auto options = Browser::Options{}
        .withBackend(Browser::Options::Backend::webview2)
        .withWinWebView2Options(Browser::Options::WinWebView2{}.withUserDataFolder(
            juce::File::getSpecialLocation(juce::File::userApplicationDataDirectory)
                .getChildFile("KnobKraft/WebEditor")))
        .withNativeIntegrationEnabled()
        .withKeepPageLoadedWhenBrowserIsHidden()
        .withResourceProvider(resource)
        .withEventListener("ready", [this](juce::var) { ready = true; snapshot(); })
        .withEventListener("live", [this](juce::var version) { toggleLive(version); })
        .withEventListener("edit", [this](juce::var edit) { apply(edit); });

    if (Browser::areOptionsSupported(options))
    {
        browser = new LocalBrowser(options);
        setContentOwned(browser, false);
        browser->goToURL(Browser::getResourceProviderRoot());
    }
    else
        setContentOwned(new juce::Label({}, "Microsoft Edge WebView2 runtime is required."), false);

    centreWithSize(1060, 700);
}

WebEditor::~WebEditor()
{
    clearContentComponent();
}

void WebEditor::closeButtonPressed()
{
    setVisible(false);
    clear();
}

void WebEditor::visibilityChanged()
{
    DocumentWindow::visibilityChanged();
    if (isShowing()) snapshot();
}

void WebEditor::clear()
{
    ++generation;
    live = false;
    output = {};
    controls.clear();
    working.reset();
    parameters.reset();
    synth.reset();
    setName("KnobKraft Web Editor");
    snapshot();
}

void WebEditor::load(std::shared_ptr<midikraft::Synth> device, std::shared_ptr<midikraft::DataFile> patch,
                     MidiProgramNumber program, const juce::String& title, MidiChannel midiChannel, Output send)
{
    clear();
    if (!device || !patch) return;
    synth = std::move(device);
    setName("KnobKraft Web Editor - " + title);
    parameters = midikraft::Capability::hasCapability<midikraft::SynthParametersCapability>(synth);
    if (!parameters) return;
    working = synth->patchFromPatchData(patch->data(), program);
    if (!working || working == patch) return;
    channel = midiChannel;
    // Show inactive parameters too, so switches can be turned back on.
    std::map<int, juce::var> values;
    for (const auto& v : parameters->getParameterValues(working, false))
        values.emplace(v.param_id, v.value);
    for (const auto& d : parameters->getParameterDefinitions())
    {
        const auto it = values.find(d.param_id);
        if (it == values.end() || !d.values.isArray()) continue;
        const auto& value = it->second;
        Control c {d.param_id, juce::String(d.name), 0, 0, 0, 0, {}};
        if (d.param_type == midikraft::CHOICE)
        {
            for (const auto& label : *d.values.getArray()) c.choices.add(label.toString());
            c.maximum = c.choices.size() - 1;
            c.value = value.isString() ? c.choices.indexOf(value.toString()) : static_cast<int>(value);
        }
        else if (d.param_type == midikraft::VALUE && d.values.size() == 2 && value.isInt())
        {
            c.minimum = d.values[0];
            c.maximum = d.values[1];
            c.value = value;
        }
        else continue;
        if (c.value < c.minimum || c.value > c.maximum) continue;
        c.initial = c.value;
        controls.push_back(std::move(c));
    }
    if (!controls.empty() && channel.isValid() && midikraft::Capability::hasCapability<midikraft::EditBufferCapability>(synth))
        output = std::move(send);
    snapshot();
}

void WebEditor::snapshot()
{
    if (!ready || !isShowing()) return;
    juce::Array<juce::var> definitions;
    for (const auto& c : controls)
    {
        auto* d = new juce::DynamicObject();
        d->setProperty("name", c.name);
        d->setProperty("min", c.minimum);
        d->setProperty("max", c.maximum);
        d->setProperty("value", c.value);
        d->setProperty("initial", c.initial);
        if (!c.choices.isEmpty()) d->setProperty("choices", juce::var(c.choices));
        definitions.add(juce::var(d));
    }
    browser->emitEventIfBrowserIsVisible("snapshot", juce::Array<juce::var>{
        generation, definitions, static_cast<bool>(output), live, synth ? juce::String(synth->getName()) : juce::String() });
}

void WebEditor::report(const juce::String& status)
{
    browser->emitEventIfBrowserIsVisible("status", juce::Array<juce::var>{generation, live, status});
}

void WebEditor::toggleLive(const juce::var& version)
{
    if (!ready || !isShowing() || !output || !version.isInt() || (int)version != generation) return;
    if (live)
    {
        live = false;
        return report("Live MIDI stopped. Edits stay in the working copy.");
    }
    auto buffer = midikraft::Capability::hasCapability<midikraft::EditBufferCapability>(synth);
    if (!buffer) return;
    const auto messages = buffer->patchToSysex(working);
    live = !messages.empty() && output(messages);
    report(live ? "Edit buffer sent. Live MIDI enabled." : "Send failed. Check MIDI output and reselect the patch.");
}

void WebEditor::apply(const juce::var& edit)
{
    if (!ready || !isShowing() || !working || !edit.isArray() || edit.size() != 3
        || !edit[0].isInt() || !edit[1].isInt() || !edit[2].isInt()
        || (int)edit[0] != generation)
        return;

    const int index = edit[1], value = edit[2];
    if (index < 0 || static_cast<size_t>(index) >= controls.size()) return;
    auto& c = controls[index];
    if (value == c.value) return;
    if (value < c.minimum || value > c.maximum ||
        !parameters->setParameterValues(working, {{c.id, c.choices.isEmpty() ? juce::var(value) : juce::var(c.choices[value])}}))
    {
        snapshot();
        return report("This parameter is read-only or the change was rejected.");
    }
    c.value = value;
    if (live)
    {
        const auto messages = parameters->createSetValueMessages(channel, working, {c.id});
        if (messages.empty() || !output(messages))
        {
            live = false;
            report("Live MIDI stopped. Change kept locally. Check output or resend the edit buffer.");
        }
    }
}
