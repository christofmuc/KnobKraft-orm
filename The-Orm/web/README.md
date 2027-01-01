# Web editor for Windows

This optional view shares the Editor tab's parameter model. The native drag-and-drop editor stays open. Use the **Web editor** button to open a second window, then edit a knob, a range input or a choice. The search box filters both views. Double-clicking a knob restores the value at the last snapshot. The window closes on a synth change.

## Build and run

Use the usual KnobKraft Windows x64 build with the Edge WebView2 runtime installed. Pass these extra CMake cache entries when configuring, adjusting the second entry to point at the expanded NuGet package.

~~~powershell
-DORM_WEB_EDITOR=ON
-DORM_WEBVIEW2_SDK=C:/Users/you/.nuget/packages/microsoft.web.webview2/1.0.1245.22
~~~

The SDK directory should contain build/native/include/WebView2.h and build/native/x64/WebView2LoaderStatic.lib. The static loader still requires the Edge WebView2 runtime. Builds without the option keep JUCE browser support disabled. No Node installation or local HTTP server is needed.

Build the optional WebEditorSmoke target and run its executable in an interactive Windows session. It opens the real window with two synthetic parameters, edits a signed slider, checks the native tree, changes a native choice and verifies the SVG and select, then replaces and clears the patch. Exit code zero indicates success. No synth or MIDI device is required.

For a manual integration check, select the Korg DW-8000 adaptation, load a patch, then open the Editor tab and Web editor. Try changing the same parameter from the native and browser views. Load another patch and confirm the values refresh. Clearing the patch disables editing. MIDI output and patch writes are handled by the existing adaptation, with the same limitations as the native view. The C++ Rev2 write and message methods on this branch are stubs.

## Implementation

- WebEditor gets the existing TypedNamedValue objects and their ValueTree. It supplies names, ranges, indexed choices and current values. View indices are local to the current editor. Patch generations prevent late edits crossing patch changes.
- The browser accepts snapshots and silent changes. Valid edits write one property on the message thread, using the existing UpdateSynthListener for patch and MIDI work. Native notifications are coalesced with AsyncUpdater.
- editor.js draws a grid of SVG knobs alongside a list of sliders and choices. SVG markup uses generated geometry and numeric identifiers. Parameter names are inserted via textContent. No external SVG, user JS, Ctrlr resources or synth-specific fixtures are loaded.
- The page and modules are compiled into the executable. The resource provider serves only the listed files and navigation is restricted to the built-in page. The view exposes only ready and edit events.
- The two modules and license under rackkit/ are from [Rackkit](https://codeberg.org/backtail/rackkit/src/commit/5eaeb055d556729467743850efd787deb7cc1ba4/web), copyright Max Genson, under the [MIT license](rackkit/rackkit-LICENSE.txt). The license is also accessible in the running editor.

Future work includes reviewed SVG authoring support, platform testing beyond Windows and native undo. Keep editor resources separate from any unlicensed panel archives.
