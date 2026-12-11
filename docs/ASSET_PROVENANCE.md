# Visual asset provenance

| Files | Source |
| --- | --- |
| `Resources/AppIcon.svg`, `Resources/Icon.png`, `Resources/AppIcon.icns` | The stacked-card N was redrawn as simple vector geometry from the project owner's supplied Notebauer logo reference. The app icon uses no embedded images or font files. [make-app-icon.sh](../scripts/make-app-icon.sh) renders the SVG master and packages the macOS icon. |
| `app-hero.jpg` | Capture of Notebauer displaying the bundled Four Card Methods vault, with “Luhmann’s slip box” open. Recaptured from the app for the Notebauer rename. |
| `app-exposition.jpg` | Capture of Notebauer’s Exposition pane with the project’s demonstration manuscript “Building a chapter from cards” and its reference cards. Introduced with the feature in `9868aac`. |
| `card-luhmann-addresses.png`, `card-luhmann-branching.png`, `card-eco-reading.png`, `card-commonplace-themes.png` | Notebauer renders of the bundled cards “Fixed addresses,” “Branching inside the sequence,” “Eco on reading cards,” and “Themes sort the box.” Their text, citations and Typst drawing code are in [Four Card Methods](../Examples/Four%20Card%20Methods). The three renders containing the former app name were regenerated from the updated cards. |
| `math-bloch.png`, `math-box.png`, `math-feynman.png`, `math-hydrogen.png`, `math-maxwell.png`, `math-saddle.png`, `math-surface.png` | Notebauer renders of the matching cards in [Math and Physics](../Examples/Math%20and%20Physics). Each diagram is generated from the formulas and Typst drawing code in the corresponding card. Introduced in `110cfd6`. |

The documentation images are in `docs/images/`. The repository history and
visible card content identify the first-party captures and renders. The two
interface captures show Notebauer and its demo text, with operating-system UI
rendered by macOS. The card renders use the bundled Typst fonts, whose licenses
are recorded in [the original font notices](../Resources/Licenses/Typst-assets-0.15.1-NOTICE.txt).

The earlier research screenshot included the removed Nabokov excerpt. The
documentation uses the existing “Eco on reading cards” render to illustrate
Research cards, and the bundled Nabokov card now uses an attributed summary.
