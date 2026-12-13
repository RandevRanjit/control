# Vault

The vault keeps tokens such as a GitHub or Hugging Face key, so your agents can use them without
ever seeing them.

Add one under **Settings → Integrations → Vault**:

- **Name:** what it's called, such as `github`.
- **Value:** the token itself. It can't be shown again, only replaced.
- **Hosts:** the only sites it is ever sent to, such as `api.github.com, github.com`.
- **Variable:** where tools look for it, such as `GH_TOKEN` or `HF_TOKEN`.
- **Projects:** every project by default, or only the ones you tick.

When an agent asks for a secret on a card in the chat, tick **Keep it in the vault** to save it for
later chats as well. Paste a token into the composer and CONTROL offers to keep it in the vault
instead; **Paste it** puts it in the message after all.

An agent's chat gets a stand-in in that variable, never the token. `gh`, `git` and Hugging Face
tools are pointed at CONTROL, which swaps in the real token only on requests to that secret's
hosts. A stand-in sent anywhere else is refused, so a printed or stolen one is worth nothing.
Agents can list what they have with `secret_list`. Chats started before you add a secret pick it up
from there. If a token still turns up in what a tool returns, say from a file an agent read, it is
blanked to `‹secret:name›` before the agent or the chat sees it.

Tokens are encrypted with a key that the desktop app keeps in your Mac's Keychain. A server running
without the desktop app keeps its key next to the vault instead.
