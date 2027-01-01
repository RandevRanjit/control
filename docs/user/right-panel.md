# Right panel

The right panel sits beside a thread. Open it with the panel toggle in the thread's head or
`mod+alt+b`. It has five tabs:

- **Outputs**: what the agent made for you to read or look at in this thread, newest turn first:
  pages it published, files and screenshots it sent, and the documents, pictures and builds it filed
  from the folder with Control's `output_add` tool. Control doesn't guess them, and code stays in
  Git. The newest turn starts open; click an older turn to open it. Pick an output to see it
  underneath, with Markdown shown rendered. A turn's number (T22) also sits under the arrow of the
  prompt that started it, so you can find the prompt behind an output.
- **Folder**: the thread's folder as a tree at the left. A file you click opens at its right, as a
  tab over the file. Files with uncommitted changes carry Git's letter (M, A, D, R), and their
  folders a dot. The button at the start of the tabs hides the tree and shows it again; in a narrow
  panel it shows the tree on its own, and a click on a file brings the file back.
- **Browser**: pages the agent or you opened, and devices. Use **+** for another page or a device.
- **Git**: **Graph** shows the branch's commits beside its upstream and default branch; click a
  commit for its message and files, and a file to open it in Folder. **Diff** opens on what the
  latest turn changed; its menu picks another turn, **Changes** against a branch, or uncommitted
  work. Each file is marked M, A, D or R. **PR** holds the pull requests.
- **Terminal**: the thread's own shells.

A tab's icon glows when something is behind it: blue while the agent is using it or a command runs
there, green for a result you haven't opened yet, and red when a shell ended badly. Opening the tab
clears it.

## Browser pages

Go back and forward with the arrows, `mod+[` and `mod+]` while the page or its address has the
keyboard, a mouse's side buttons, or on a Mac a two-finger swipe. A swipe follows your trackpad's
**Swipe between pages** setting, and a page that scrolls sideways keeps it until it reaches its edge.
While a page loads, the reload button is **Stop**.

Your pages are still there after CONTROL restarts, each with its back and forward history, and load
when you open their chat. A page that crashes comes back the same way. Incognito pages and pages an
agent opened are not kept, and deleting a chat forgets its pages. A page the server runs in its own
browser, as it does while the desktop app is closed, comes back without its history.

## Tabs

With nothing open, the panel shows Git. A tab remembers what it last showed. When a tab holds more
than one page, file or shell, they show as a row under the tabs; middle-click one or use its menu to
close it. `mod+t` opens a new page, or a new shell while Terminal is on show. The command palette
has **Show outputs**, **Show folder**, **Show browser** and **Show Git**, plus **Show Git graph** and
**Show Git diff**. Each tab has a shortcut that shows it, or hides the panel when it's already on show:
`mod+alt+o` Outputs, `mod+alt+f` Folder, `mod+shift+j` Browser, `mod+d` Git and `mod+j` Terminal.
