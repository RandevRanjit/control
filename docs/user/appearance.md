# Appearance and themes

On web and desktop, open **Settings → Appearance** to choose a theme and follow the system
appearance or stay in light or dark mode. To use different themes for light and dark mode, select
the corresponding preview within each theme. Appearance preferences are saved separately on each
device or browser.

On web and desktop, use **Change theme** in the command palette to select a theme without leaving the thread.
Press **Cmd+Option+A** on macOS or **Ctrl+Alt+A** on Windows/Linux to open the theme picker directly.
Use **Change appearance** in the command palette to choose System, Light, or Dark independently of
the theme. **Cmd+Option+Shift+A** on macOS or **Ctrl+Alt+Shift+A** on Windows/Linux cycles through
those modes. Customize these shortcuts under **Settings → Keybindings**.

On mobile, open **Settings → Appearance**. Mobile has its own themes and text,
code, and terminal preferences. It does not follow environment themes or defaults.

On Android 12 or newer, choose the **Material You** theme in Appearance to use colors from
your wallpaper. Selecting another theme replaces those colors. Like other themes, Material You
can be selected separately for light and dark appearances.
Android uses **Material You Layout** by default unless you have turned it off in Appearance.
It changes shapes, spacing, and controls independently
of the selected theme.

## Composer context

Git-backed projects show branch and worktree controls below the composer while you create a thread.
The controls retreat as the composer docks after you send the first message.

Turn on **Composer context** to keep those controls visible after the thread starts. This preference
applies to the web and desktop clients.

## Glow

While Claude works, a blue light circles the composer and another runs down the right panel's edge.
The composer's ring also shows, still, while you type in it. **Composer glow** and **Panel glow** in
**Settings → Appearance** turn each off; the edge still lights up when Claude needs you. **Composer pointer light** sets how bright the light around your
pointer is over the composer, from 0% (off) to 200%. Reduce motion turns the pointer's light off
too. On web and desktop only.

## Math

**Render math**, on by default in **Settings → Appearance**, typesets LaTeX in a thread's messages
and in Markdown previews. On the iPhone the switch is under **Settings → Appearance → Text**. It reads
`$…$`, `$$…$$`, `\(…\)`, and `\[…\]`, outside of code.
Fenced `math` blocks also render. Formulas work in tables, including absolute-value bars.
Dollar amounts such as `$5 and $10` stay text; write `\$` to keep any other dollar sign literal.
Wide formulas scroll horizontally while the surrounding text wraps; on the iPhone, only display
formulas do. On web and desktop, copying a
formula or exporting a table preserves the TeX; on the iPhone, a paragraph holding a formula
copies as plain text without it.

With Render math on, the composer keeps TeX source editable, including when rich text is
enabled, and a `$skill` or `@file` inside a formula stays text. The Render math preference is
saved separately on each device.

## Motion

The main sidebar, right panel, and terminal drawer slide open and closed, and menus fade in. When you
switch threads, the new one appears once it's ready, rising into place from where it sits in the
list; Settings slides in from the right. Moving between threads keeps each thread's own panel state
without replaying its transitions.

Turn on **Reduce motion** to make panels, menus and thread changes instant and hold the status lights
still. It also stops smooth scrolling, the shimmer on running tools, the fade on streaming text and
diffs, icon morphs, and the terminal cursor's blink. It's on whenever reduced motion is enabled in your
operating system.

## Custom themes

On web and desktop, choose **Create theme** to adjust a palette, or import a CONTROL or VS Code
theme. The theme editor's color picker lets you select an area of the app to find the color to
change. Export your theme as JSON to share it.

## Environment themes

Environment themes and defaults come from the server serving your web app or the desktop app's
main local environment. Additional connections do not use them.

Select a published theme in **Settings → Appearance** to follow its palette as the server updates
it. **Duplicate** makes an independent copy you can edit. A saved custom theme with the same ID
takes precedence. If the server stops publishing the selected theme, CONTROL falls back to its
standard theme.

Run this on the server to set a default and switch connected clients to it:

```bash
ctrl theme set nightfall
```

Clients that are offline apply it when they reconnect. Each client applies the setting once;
choosing another theme afterward sticks until the next `ctrl theme set`. Run the command again to
reapply it, even if the name is unchanged.

`ctrl theme clear` removes the default without changing anyone's current theme. `ctrl theme show` lists
the default and published themes.

### Publish a theme

Save a theme exported from CONTROL into `~/.control/userdata/themes/` on the server, or the `themes`
directory under your custom state directory. The filename supplies the theme ID: `nightfall.json`
can be selected with `ctrl theme set nightfall`. Keep the filename stable when updating its colors.
Do not use `system`, `light`, `dark`, or a built-in theme's ID.

For an integration that generates a palette, this shorter format also works:

```json
{
  "name": "Nightfall",
  "appearance": "dark",
  "canvas": "#1a1b26",
  "accent": "#7aa2f7",
  "colors": {
    "terminalSelection": "#292e42",
    "error": "#f7768e"
  }
}
```

Set `appearance` to `light` or `dark` and supply hex colors for `canvas` and `accent`. CONTROL
generates the rest. The optional `colors` overrides use the names in the theme editor's advanced
view.

Write updates to a temporary file and rename it into place so clients never read a partial theme.
Invalid files are not published.
