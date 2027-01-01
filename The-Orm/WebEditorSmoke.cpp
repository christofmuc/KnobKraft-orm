#include "WebEditor.h"
#include "Matrix1000.h"

// Run the shipping WebView2 bridge against a native Matrix patch with an
// in-memory MIDI destination. No device discovery or real MIDI output.
class WebEditorSmoke final : public juce::JUCEApplication, private juce::Timer
{
public:
    const juce::String getApplicationName() override { return "KnobKraft Web Editor Smoke Test"; }
    const juce::String getApplicationVersion() override { return "1"; }

    void initialise(const juce::String&) override
    {
        setApplicationReturnValue(1);
        synth = std::make_shared<midikraft::Matrix1000>();
        original = synth->patchFromPatchData(midikraft::Synth::PatchData(134, 0), MidiProgramNumber::invalidProgram());
        editor = std::make_unique<WebEditor>();
        load();
        editor->setVisible(true);
        browser = dynamic_cast<juce::WebBrowserComponent*>(editor->getContentComponent());
        if (!browser) return quit();
        startTimer(100);
    }

    void shutdown() override { editor.reset(); }

private:
    void load()
    {
        editor->load(synth, original, MidiProgramNumber::invalidProgram(), "Matrix-1000 test",
                     MidiChannel::fromZeroBase(0), [this](const auto& messages) {
            for (const auto& m : messages)
                sent.emplace_back(m.getRawData(), m.getRawData() + m.getRawDataSize());
            return true;
        });
    }

    void timerCallback() override
    {
        if (++ticks > 300) return quit();
        if (pending) return;
        pending = true;
        const char* scripts[] = {
            R"JS((() => {
                const input = document.querySelectorAll('#list label')[16]?.querySelector('input');
                if (!input || !document.querySelector('#p16_pointer') ||
                    document.querySelector('#list').childElementCount !== 146) return false;
                input.value = -17;
                input.dispatchEvent(new Event('input'));
                return document.querySelector('#value-p16').textContent === '-17';
            })())JS",
            R"JS((() => { document.querySelector('#live').click(); return true; })())JS",
            R"JS((() => {
                if (document.querySelector('#live').getAttribute('aria-pressed') !== 'true') return false;
                document.querySelector('#p16').dispatchEvent(new MouseEvent('dblclick'));
                const mode = document.querySelector('#list select');
                mode.value = '2';
                mode.dispatchEvent(new Event('input'));
                return document.querySelectorAll('#list label')[16].querySelector('input').value === '0' &&
                       document.querySelector('#value-p0').textContent === 'Unison';
            })())JS",
            R"JS(document.querySelector('#live').getAttribute('aria-pressed') === 'false' &&
                  document.querySelector('#list select')?.value === '0')JS",
            R"JS(document.querySelector('#list').childElementCount === 0 && document.querySelector('#live').disabled)JS"
        };
        browser->evaluateJavascript(scripts[phase], [this](const auto& result) {
            pending = false;
            if (!result.getResult() || !static_cast<bool>(*result.getResult())) return;
            if (phase == 0 && !sent.empty()) return quit();
            if (phase == 2)
            {
                if (sent.size() != 3 || sent[0].size() != 275 || sent[0][3] != 0x0d ||
                    sent[0][43] != 15 || sent[0][44] != 14 ||
                    sent[1] != Bytes{0xf0, 0x10, 0x06, 0x06, 12, 0, 0xf7} ||
                    sent[2] != Bytes{0xf0, 0x10, 0x06, 0x06, 48, 2, 0xf7} ||
                    original->data() != Bytes(134, 0)) return quit();
                load();
            }
            if (phase == 3) editor->clear();
            if (phase == 4)
            {
                if (sent.size() == 3) setApplicationReturnValue(0);
                return quit();
            }
            ++phase;
        });
    }

    using Bytes = midikraft::Synth::PatchData;
    std::shared_ptr<midikraft::Synth> synth;
    std::shared_ptr<midikraft::DataFile> original;
    std::vector<Bytes> sent;
    std::unique_ptr<WebEditor> editor;
    juce::WebBrowserComponent* browser = nullptr;
    int phase = 0, ticks = 0;
    bool pending = false;
};

START_JUCE_APPLICATION(WebEditorSmoke)
