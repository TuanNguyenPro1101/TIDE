Step 39 formula witness not captured as a persisted authored formula.

The browser accepted `=1+1` and visibly rendered `2`. After saving, the UI did
not expose a formula value or formula bar for the authored cell, so this is not
reported as a formula PASS. The two indicator bindings and the column period
band were saved and later visible in the published read-only editor.
