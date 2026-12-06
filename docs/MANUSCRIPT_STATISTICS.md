# Manuscript Statistics add-on

Opt-in, local-only and read-only. Mac: Settings > Add-ons > Installed features. iPad: Settings > Add-ons. Enable Manuscript Statistics, then open Exposition and use the chart button in the manuscript footer. Turning it off hides the button without changing the manuscript or its vault.

Counts the entire currently edited Markdown source (not rendered prose or research cards), including link destinations. Unicode letters and numbers count as words; internal apostrophes and hyphens stay together. Characters are Swift extended grapheme clusters. Reading time and pages round up at 200 words/minute and 250 words/page. These are estimates, not print layout measurements.

Run `scripts/test.sh ManuscriptStatistics` on macOS. Verify the toggle, popover, live unsaved text, empty documents and persistence across relaunch on both Mac and iPad before release. Do not publish a Library catalog entry as available until a release contains this feature.
