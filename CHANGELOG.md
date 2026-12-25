# Changes

## 0.2.0 (2026-12-25)

**A new, quieter interface**
- One slim bar with the title in a pill and the most used buttons; everything else is in one menu (`F10`) and the command palette. No status bar: the word count and the position are in the pill.
- Colors can follow the system or stay Light or Dark (settings, or the palette).
- Focus mode shows only the page. `Esc` leaves it, `F10` still opens the menu.
- `Ctrl Shift R` opens recent files.
- Notes can start with a YAML block; Arabic and Hebrew run from the right; tables show pictures.

**Fixed: lists**
- Text in lists sits in one column per level. Wrapped rows start under the text and not under the bullet, 9 and 10 line up, and nothing shifts sideways when the cursor enters a line.
- `Enter`, `Backspace`, `Tab` and `Shift Tab` keep numbers and indentation right, also for the items below.
- Lists, quotes and code can be nested in any order.

**Fixed: your files**
- Autosave, and `Ctrl S`, could save over a change another program had just made. allwrite now asks.
- `Ctrl S` replaced a file that was marked read-only.
- A note deleted by another program could turn into an empty page. The text now stays, with a notice.
- Reloading a file with mixed line endings could rewrite it by itself.
- Changing a setting removed the comments from `config.toml`, and a typing mistake in it was replaced by the defaults.

**Fixed: other**
- Dropped pictures land where you drop them on scaled screens.
- A wide table no longer makes the whole page scroll sideways.

**Lighter**
- Typing in a long note takes about 40% less time.
- A focused window no longer uses the processor while you do nothing.
- Pictures that scroll out of view leave memory at once.
