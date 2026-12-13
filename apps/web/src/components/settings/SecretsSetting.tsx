import type { EnvironmentId, VaultSecret } from "@control/contracts";
import { useAtomValue } from "@effect/atom-react";
import { MoreVertical, Plus as PlusIcon } from "lucide-react";
import { useState } from "react";

import { formatRelativeTimeLabel } from "~/timestampFormat";
import { cn } from "~/lib/utils";

import { usePrimaryEnvironmentId } from "../../state/environments";
import { useEnvironmentQuery } from "../../state/query";
import { secretsEnvironment } from "../../state/secrets";
import { useAtomCommand } from "../../state/use-atom-command";
import { Badge } from "../ui/badge";
import { Button } from "../ui/button";
import { Menu, MenuItem, MenuPopup, MenuTrigger } from "../ui/menu";
import { SecretDialog } from "./SecretDialog";
import { SettingsRow } from "./settingsLayout";
import { searchableSetting } from "./settingsSearch";

/** The vault's tokens on this Mac's server. No value ever reaches this page. */
export function SecretsSetting() {
  const environmentId = usePrimaryEnvironmentId();
  return environmentId === null ? null : <SecretsList environmentId={environmentId} />;
}

function SecretsList({ environmentId }: { readonly environmentId: EnvironmentId }) {
  const query = useEnvironmentQuery(secretsEnvironment.list({ environmentId, input: {} }));
  const canChange = useAtomValue(secretsEnvironment.save.permissionAtom(environmentId));
  const remove = useAtomCommand(secretsEnvironment.remove, "Remove secret");
  const [editing, setEditing] = useState<VaultSecret | "new" | null>(null);
  const secrets = query.data ?? [];

  return (
    <SettingsRow
      {...searchableSetting("vault-secrets")}
      description="Tokens your agents use without seeing them, such as a GitHub or Hugging Face key. Encrypted with your Keychain."
      control={
        <Button size="sm" variant="outline" disabled={!canChange} onClick={() => setEditing("new")}>
          <PlusIcon />
          Add
        </Button>
      }
    >
      {query.error ? (
        <p role="alert" className="mt-2 mb-2 text-sm text-destructive">
          {query.error}
        </p>
      ) : null}
      {secrets.length > 0 ? (
        <div className="mt-2 mb-2 overflow-hidden rounded-lg border border-border/60">
          {secrets.map((secret, index) => (
            <div
              key={secret.name}
              className={cn(
                "flex items-center gap-3 px-3 py-2",
                index > 0 && "border-t border-border/60",
              )}
            >
              <span className="flex min-w-0 flex-1 items-center gap-2">
                <span className="truncate text-sm text-foreground">{secret.name}</span>
                <span className="truncate text-sm text-muted-foreground">
                  {secret.hosts.join(", ")}
                </span>
              </span>
              {secret.askEachTime ? <Badge variant="outline">Asks</Badge> : null}
              {secret.lastUsedAt ? (
                <span className="shrink-0 text-xs text-muted-foreground">
                  Used {formatRelativeTimeLabel(secret.lastUsedAt)}
                </span>
              ) : null}
              {canChange ? (
                <Menu>
                  <MenuTrigger
                    render={
                      <Button
                        size="icon-xs"
                        variant="ghost-muted"
                        aria-label={`${secret.name} options`}
                      />
                    }
                  >
                    <MoreVertical />
                  </MenuTrigger>
                  <MenuPopup align="end">
                    <MenuItem onClick={() => setEditing(secret)}>Update</MenuItem>
                    <MenuItem
                      variant="destructive"
                      onClick={() =>
                        void remove({ environmentId, input: { name: secret.name } }).then(
                          query.refresh,
                        )
                      }
                    >
                      Remove
                    </MenuItem>
                  </MenuPopup>
                </Menu>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}
      {editing ? (
        <SecretDialog
          environmentId={environmentId}
          {...(editing === "new" ? {} : { secret: editing })}
          onClose={() => setEditing(null)}
          onSaved={query.refresh}
        />
      ) : null}
    </SettingsRow>
  );
}
