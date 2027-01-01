# Saved logins

The desktop app's browser can sign in to a site for you, in your tabs and in the tabs your agents
drive.

Sign in to a site once and CONTROL asks whether to **Save this login?**, at the top right, as soon as
the site lets you in. It stays there until you answer. If the site already has a saved login, it says
what saving would replace. **Dismiss** keeps it quiet about that login until CONTROL restarts. It
doesn't ask in Incognito, or when the page never shows a username.

You can also save one yourself: on the sign-in page, open the browser's **⋮** menu and choose **Save
login…**, or add it under **Settings → Integrations → Logins**. Use the address of the sign-in page
itself, which for a university or work account is often not the site you were heading for.

To bring logins over from another browser or the Passwords app, export them there as a CSV file, then
choose **Import** under **Settings → Integrations → Logins**:

| From              | Export                                                   |
| ----------------- | -------------------------------------------------------- |
| Zen and Firefox   | **Passwords** in the menu, then **⋯ → Export Passwords** |
| Chrome and others | **Password Manager → Settings → Export passwords**       |
| Passwords app     | **File → Export All Passwords**                          |

Tick the ones you want, or **All**, which takes the account you used last where a site has several.
Then delete the exported file: it holds every password unencrypted. Your agents are signed in on
every site you import. CONTROL doesn't read the Passwords app live, because the only way in would let
any program on your Mac read every password too.

CONTROL fills in and sends a login only on the exact `https` address it was saved for, once per page,
and never in Incognito. Agents use it without asking. They are told when to wait for it, and a code
sent by text message is still yours to type.

If a site asks again straight away, CONTROL takes it that the login was turned down, marks it
**Turned down** and stops using it. Choose **Update** to change the password or **Retry** to try the
same one again.

Passwords are encrypted with a key in your Mac's Keychain and can't be shown again, only replaced.
They stay on this Mac. A tab that runs in the background browser, as an agent's does while the
window is closed, still signs in: the desktop app hands the login to its own server only to fill
that page. A server running without the desktop app has no saved logins.
