# Web editor for Windows

## Try a Matrix-1000

1. Configure the native **Oberheim Matrix 1000** in Setup and check the MIDI output. Select a library patch. The library's normal audition settings still apply.
2. Open **View → Web editor**. The title identifies the selected patch. The editor works on a private copy. Opening the window sends no MIDI.
3. Choose **Filter & amplifier** or search for **VCF Initial Frequency**. Drag the SVG knob or move the slider. Both show the same value. Double-click a knob to restore its loaded value. Search covers all sections.
4. To hear edits, click **Send & go live**. This replaces the hardware edit buffer with the working copy. Subsequent changes send individual parameter or modulation path SysEx. Check **MIDI Log** for outgoing messages. The editor does not write a program slot.
5. **Stop live MIDI** keeps the working copy in the window. Selecting another patch, reselecting a patch or closing the editor discards the copy and stops live updates. Stopping does not undo changes already sent to hardware.

If live MIDI is disabled, verify the synth's channel and output in Setup and reselect the patch. A successful send means the messages were handed to the MIDI output. The editor does not listen for hardware knob changes or acknowledgements. There is no save or undo history in this version.

## Build and test

Use the usual KnobKraft Windows x64 build with the Edge WebView2 runtime installed. Supply these extra CMake cache entries, adjusting the SDK path for your expanded NuGet package.

~~~powershell
-DORM_WEB_EDITOR=ON
-DORM_WEBVIEW2_SDK=C:/Users/you/.nuget/packages/microsoft.web.webview2/1.0.1245.22
~~~

The SDK directory should contain build/native/include/WebView2.h and build/native/x64/WebView2LoaderStatic.lib. Browser support is off by default. No Node installation or local HTTP server is needed.

Build the optional WebEditorSmoke target and run its executable in an interactive Windows session. It opens WebView2 with a synthetic native Matrix-1000 patch, checks all 146 controls, edits a signed slider, captures the edit buffer, resets the SVG knob, changes a choice and verifies the SysEx bytes. It also checks selection replacement, clearing, and preservation of the original patch. MIDI is captured in memory. Exit code zero indicates success.

## Implementation

- MainComponent follows patch selection and checks the selected patch, output and channel before sending. WebEditor clones the patch via the synth, reads scalar and choice controls through SynthParametersCapability, and maps browser indices back to parameter IDs. A generation counter rejects edits and live commands from an old patch.
- The same bridge serves Python adaptations such as the Korg DW-8000. Lists and sequencer arrays are omitted. The synth supplies ranges, choices and MIDI encoding. Rejected edits restore the working values.
- editor.js draws a Rackkit SVG grid and a synchronized generic list. Only generated numeric keys and geometry enter the SVG markup. Labels use textContent. Matrix section filters use the parameter names. No external SVG, user JS or Ctrlr assets are loaded.
- The executable embeds the page, scripts and license. The resource provider serves only the listed files and navigation is restricted to the built-in page.
- The two modules and license under rackkit/ are from [Rackkit](https://codeberg.org/backtail/rackkit/src/commit/5eaeb055d556729467743850efd787deb7cc1ba4/web), copyright Max Genson, under the [MIT license](rackkit/rackkit-LICENSE.txt). The license is accessible in the running editor.
