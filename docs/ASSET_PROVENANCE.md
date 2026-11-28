# Visual asset provenance

| Files | Source |
| --- | --- |
| `Resources/Icon.png`, `Resources/AppIcon.icns` | Notebauer’s wizard hat and index cards were drawn as original Core Graphics paths in [make-app-icon.swift](../scripts/make-app-icon.swift). The source uses geometric shapes and fixed colors without image or font inputs. The PNG was resized to the standard macOS iconset sizes (16, 32, 128, 256 and 512 points, at 1× and 2×) with `sips` and packaged with `iconutil -c icns`. This replaces the previous wizard artwork. |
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
