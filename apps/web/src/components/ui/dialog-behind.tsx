import type { ComponentProps } from "react";
import { useLayoutEffect } from "react";

import { standBehind } from "~/finish";

/** A dialog's scrim. While its dialog is open the app stands back behind it (finish.css). */
function Scrim({ open, ...props }: ComponentProps<"div"> & { readonly open: boolean }) {
  useLayoutEffect(() => (open ? standBehind("dialog") : undefined), [open]);
  return <div {...props} />;
}

/** A Backdrop's `render`, for the dialogs that open over the app: Dialog, AlertDialog, Command. */
export function renderScrim(props: ComponentProps<"div">, state: { readonly open: boolean }) {
  return <Scrim {...props} open={state.open} />;
}
