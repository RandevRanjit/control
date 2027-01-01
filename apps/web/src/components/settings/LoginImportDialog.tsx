import { loginOrigin } from "@control/shared/preview";
import { useState } from "react";

import { Button } from "../ui/button";
import { Checkbox } from "../ui/checkbox";
import {
  Dialog,
  DialogDescription,
  DialogFooter,
  DialogHeader,
  DialogPanel,
  DialogPopup,
  DialogTitle,
} from "../ui/dialog";
import { Input } from "../ui/input";
import { loginsBridge } from "./loginsBridge";
import type { readPasswordsExport } from "./passwordsExport";

type ExportedLogin = NonNullable<ReturnType<typeof readPasswordsExport>>[number];

/**
 * Copies the logins the owner ticks from a password export into the desktop app's saved logins, one
 * for each site. Each keeps its address, which can be changed to the sign-in page's own.
 */
export function LoginImportDialog({
  logins,
  onClose,
  onImported,
}: {
  readonly logins: readonly ExportedLogin[];
  readonly onClose: () => void;
  readonly onImported: () => void;
}) {
  const [filter, setFilter] = useState("");
  // Ticked logins by their row, with the address to save them for.
  const [chosen, setChosen] = useState<ReadonlyMap<number, string>>(new Map());
  const [importing, setImporting] = useState(false);
  const [imported, setImported] = useState<{ saved: number; failed: number } | null>(null);
  const needle = filter.trim().toLowerCase();
  const shown = logins
    .map((login, index) => ({ login, index }))
    .filter(({ login }) =>
      [login.title, login.site, login.username].some((text) => text.toLowerCase().includes(needle)),
    );
  // A site has one saved login, so ticking them all takes its first, the last used.
  const firsts = shown.filter(
    ({ login }, position) =>
      shown.findIndex((other) => other.login.site === login.site) === position,
  );
  const chosenSites = new Set(chosen.values());
  const allChosen = firsts.length > 0 && firsts.every(({ login }) => chosenSites.has(login.site));
  const canImport =
    chosen.size > 0 && !importing && [...chosen.values()].every((site) => loginOrigin(site));

  const choose = (index: number, site: string | null) =>
    setChosen((current) => {
      const next = new Map(current);
      if (site === null) next.delete(index);
      else {
        for (const [other, taken] of current) if (taken === site) next.delete(other);
        next.set(index, site);
      }
      return next;
    });

  const chooseAll = (checked: boolean) =>
    setChosen((current) => {
      const next = new Map(current);
      if (!checked) for (const { index } of shown) next.delete(index);
      else
        for (const { login, index } of firsts)
          if (!chosenSites.has(login.site)) next.set(index, login.site);
      return next;
    });

  const importChosen = async () => {
    if (!canImport || !loginsBridge) return;
    setImporting(true);
    let saved = 0;
    let failed = 0;
    for (const [index, site] of chosen) {
      const login = logins[index];
      const origin = loginOrigin(site);
      if (login === undefined || origin === null) continue;
      try {
        await loginsBridge.save({
          site: origin,
          username: login.username,
          password: login.password,
        });
        saved += 1;
      } catch {
        failed += 1;
      }
    }
    setImporting(false);
    setImported({ saved, failed });
    onImported();
  };

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-lg">
        <DialogHeader>
          <DialogTitle>Import logins</DialogTitle>
          <DialogDescription>
            {imported === null
              ? "Tick the logins the browser should sign in with. Change an address to the sign-in page's own when it differs, such as login.tudelft.nl."
              : `Imported ${imported.saved} ${imported.saved === 1 ? "login" : "logins"}${imported.failed > 0 ? `; ${imported.failed} couldn't be saved` : ""}. Now delete the exported file: it holds every password unencrypted.`}
          </DialogDescription>
        </DialogHeader>
        {imported === null ? (
          <DialogPanel>
            <div className="grid gap-3">
              <Input
                aria-label="Filter"
                placeholder="Filter"
                autoComplete="off"
                spellCheck={false}
                value={filter}
                onChange={(event) => setFilter(event.target.value)}
                autoFocus
              />
              <label className="flex cursor-pointer items-center gap-2 px-1 text-sm">
                <Checkbox
                  checked={allChosen}
                  disabled={firsts.length === 0}
                  onCheckedChange={(checked) => chooseAll(checked === true)}
                />
                All {firsts.length} {firsts.length === 1 ? "site" : "sites"}
              </label>
              <div className="grid max-h-96 gap-1 overflow-y-auto">
                {shown.map(({ login, index }) => {
                  const site = chosen.get(index);
                  return (
                    <div key={index} className="grid gap-1 rounded-md px-1 py-1.5">
                      <label className="flex min-w-0 cursor-pointer items-center gap-2 text-sm">
                        <Checkbox
                          checked={site !== undefined}
                          onCheckedChange={(checked) =>
                            choose(index, checked === true ? login.site : null)
                          }
                        />
                        <span className="truncate text-foreground">
                          {login.title || login.site}
                        </span>
                        <span className="truncate text-muted-foreground">{login.username}</span>
                      </label>
                      {site === undefined ? null : (
                        <Input
                          aria-label={`Address for ${login.title || login.site}`}
                          autoComplete="off"
                          spellCheck={false}
                          value={site}
                          onChange={(event) => choose(index, event.target.value)}
                        />
                      )}
                    </div>
                  );
                })}
              </div>
            </div>
          </DialogPanel>
        ) : null}
        <DialogFooter variant="bare">
          {imported === null ? (
            <>
              <Button variant="outline" onClick={onClose}>
                Cancel
              </Button>
              <Button disabled={!canImport} onClick={() => void importChosen()}>
                Import {chosen.size > 0 ? chosen.size : ""}
              </Button>
            </>
          ) : (
            <Button onClick={onClose}>Done</Button>
          )}
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
