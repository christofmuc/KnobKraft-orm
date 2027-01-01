#include "WebEditor.h"
#include "EditorResources.h"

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

WebEditor::WebEditor(const TypedNamedValueSet& model, juce::ValueTree state, bool hasPatch)
    : DocumentWindow("KnobKraft Web Editor", juce::Colour(0xff141d26), allButtons),
      parameters(model), tree(state), loaded(hasPatch)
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
        .withEventListener("edit", [this](juce::var edit) { apply(edit); });

    if (Browser::areOptionsSupported(options))
    {
        browser = new LocalBrowser(options);
        setContentOwned(browser, false);
        tree.addListener(this);
        browser->goToURL(Browser::getResourceProviderRoot());
    }
    else
        setContentOwned(new juce::Label({}, "Microsoft Edge WebView2 runtime is required."), false);

    centreWithSize(1060, 700);
}

WebEditor::~WebEditor()
{
    tree.removeListener(this);
    cancelPendingUpdate();
    clearContentComponent();
}

void WebEditor::closeButtonPressed() { setVisible(false); }

void WebEditor::visibilityChanged()
{
    DocumentWindow::visibilityChanged();
    if (isShowing()) snapshot();
}

void WebEditor::patchChanged(bool hasPatch)
{
    loaded = hasPatch;
    ++generation;
    snapshot();
}

void WebEditor::snapshot()
{
    if (!ready || !isShowing()) return;
    juce::Array<juce::var> definitions;
    lastSent.clear();
    if (loaded)
    {
        for (const auto& p : parameters)
        {
            auto* d = new juce::DynamicObject();
            d->setProperty("name", p->name());
            d->setProperty("min", p->minValue());
            d->setProperty("max", p->maxValue());
            const int value = tree[p->name()];
            lastSent.push_back(value);
            d->setProperty("value", value);
            if (p->valueType() == ValueType::Lookup)
            {
                juce::Array<juce::var> labels;
                for (auto& [index, label] : p->lookup())
                    labels.add(juce::String(label));
                d->setProperty("choices", labels);
            }
            definitions.add(juce::var(d));
        }
    }
    browser->emitEventIfBrowserIsVisible("snapshot", juce::Array<juce::var>{generation, definitions});
}

void WebEditor::apply(const juce::var& edit)
{
    if (!ready || !isShowing() || !loaded || !edit.isArray() || edit.size() != 3
        || !edit[0].isInt() || !edit[1].isInt() || !edit[2].isInt()
        || (int) edit[0] != generation)
        return;

    const int index = edit[1], value = edit[2];
    if (index < 0 || index >= (int) lastSent.size()) return;
    const auto& p = parameters[index];
    if (value < p->minValue() || value > p->maxValue()) return;

    // EditorView's existing listener owns the working patch and outbound MIDI.
    lastSent[index] = value;
    tree.setProperty(p->name(), value, nullptr);
}

void WebEditor::valueTreePropertyChanged(juce::ValueTree&, const juce::Identifier&)
{
    // Coalesce a burst of native edits and only touch WebView2 on the message thread.
    triggerAsyncUpdate();
}

void WebEditor::handleAsyncUpdate()
{
    if (!ready || !loaded || !isShowing()) return;
    juce::Array<juce::var> changes;
    for (size_t i = 0; i < lastSent.size(); ++i)
    {
        const int value = tree[parameters[i]->name()];
        if (value != lastSent[i])
        {
            changes.add(juce::Array<juce::var>{(int)i, value});
            lastSent[i] = value;
        }
    }
    if (!changes.isEmpty())
        browser->emitEventIfBrowserIsVisible("changes", juce::Array<juce::var>{generation, changes});
}
