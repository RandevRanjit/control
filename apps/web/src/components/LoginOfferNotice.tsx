import type { DesktopLoginOffer } from "@control/contracts";
import { useEffect } from "react";

import { loginsBridge } from "./settings/loginsBridge";
import { toastManager } from "./ui/toast";

const titleFor = ({ username, replaces }: DesktopLoginOffer) =>
  replaces === null
    ? "Save this login?"
    : replaces === username
      ? "Update this login?"
      : `Replace the login for ${replaces}?`;

/**
 * Asks to save a login typed in the browser, and stays until it is answered. The desktop app holds
 * the password; this page never sees it.
 */
export function LoginOfferNotice() {
  useEffect(() => {
    const open = new Map<string, ReturnType<typeof toastManager.add>>();
    const unsubscribe = loginsBridge?.onOffer?.((offer) => {
      const { origin } = offer;
      const earlier = open.get(origin);
      if (earlier !== undefined) toastManager.close(earlier);
      const site = new URL(origin).host;
      const answer = (save: boolean) => {
        toastManager.close(id);
        open.delete(origin);
        void loginsBridge?.answerOffer?.({ origin, save }).then(
          () => {
            if (save) toastManager.add({ type: "success", title: `Login saved for ${site}` });
          },
          () => {
            if (save)
              toastManager.add({
                type: "error",
                title: "This login wasn't saved",
                description: "Check that Control may use your Keychain, then sign in again.",
              });
          },
        );
      };
      const id = toastManager.add({
        title: titleFor(offer),
        description: (
          <>
            {/* Over a white page the muted text alone is hard to read. */}
            <span className="block text-foreground">
              {offer.username} on {site}
            </span>
            Control signs you and your agents in with it.
          </>
        ),
        timeout: 0,
        actionProps: { children: "Save", onClick: () => answer(true) },
        data: {
          actionLayout: "stacked-end",
          onClose: () => answer(false),
          secondaryActionProps: { children: "Dismiss", onClick: () => answer(false) },
          secondaryActionVariant: "ghost",
        },
      });
      open.set(origin, id);
    });
    return unsubscribe;
  }, []);
  return null;
}
