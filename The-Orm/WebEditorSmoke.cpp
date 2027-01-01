#include "WebEditor.h"

// Runs the actual embedded page and native bridge without opening MIDI devices.
class WebEditorSmoke final : public juce::JUCEApplication, private juce::Timer
{
public:
    const juce::String getApplicationName() override { return "KnobKraft Web Editor Smoke Test"; }
    const juce::String getApplicationVersion() override { return "1"; }

    void initialise(const juce::String&) override
    {
        setApplicationReturnValue(1);
        model.push_back(std::make_shared<TypedNamedValue>("Signed amount", "Test", 0, -63, 63));
        model.push_back(std::make_shared<TypedNamedValue>("Mode", "Test", 0,
            std::map<int, std::string>{{0, "Off"}, {1, "On"}}));
        model.addToValueTree(tree);
        editor = std::make_unique<WebEditor>(model, tree, true);
        editor->setVisible(true);
        browser = dynamic_cast<juce::WebBrowserComponent*>(editor->getContentComponent());
        if (!browser) return quit();
        startTimer(100);
    }

    void shutdown() override { editor.reset(); }

private:
    void timerCallback() override
    {
        if (++ticks > 200) return quit();
        if (pending) return;
        pending = true;
        const char* scripts[] = {
            R"JS((() => {
                const input = document.querySelector('#list input');
                if (!input || !document.querySelector('#p0_pointer')) return false;
                input.value = -17;
                input.dispatchEvent(new Event('input'));
                return true;
            })())JS",
            R"JS(document.querySelector('#value-p0')?.textContent === '-17' &&
                  document.querySelector('#value-p1')?.textContent === 'On' &&
                  document.querySelector('#list select')?.value === '1')JS",
            R"JS(document.querySelector('#value-p0')?.textContent === '42' &&
                  document.querySelector('#list input')?.value === '42')JS",
            R"JS(document.querySelector('#list')?.childElementCount === 0)JS"
        };
        browser->evaluateJavascript(scripts[phase], [this](const auto& result) {
            pending = false;
            if (!result.getResult() || !static_cast<bool>(*result.getResult())) return;
            switch (phase)
            {
                case 0:
                    model[1]->value().setValue(1);
                    break;
                case 1:
                    if ((int)tree["Signed amount"] != -17) return quit();
                    tree.setProperty("Signed amount", 42, nullptr);
                    editor->patchChanged(true);
                    break;
                case 2:
                    editor->patchChanged(false);
                    break;
                case 3:
                    setApplicationReturnValue(0);
                    return quit();
            }
            ++phase;
        });
    }

    TypedNamedValueSet model;
    juce::ValueTree tree {"UIMODEL"};
    std::unique_ptr<WebEditor> editor;
    juce::WebBrowserComponent* browser = nullptr;
    int phase = 0, ticks = 0;
    bool pending = false;
};

START_JUCE_APPLICATION(WebEditorSmoke)
