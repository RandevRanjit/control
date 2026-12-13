import { parseVaultHosts } from "@control/client-runtime/secret-request";
import type { EnvironmentId, ProjectId, VaultSecret } from "@control/contracts";
import { useState } from "react";

import { useProjects } from "../../state/entities";
import { secretsEnvironment } from "../../state/secrets";
import { useAtomCommand } from "../../state/use-atom-command";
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
import { Label } from "../ui/label";

/**
 * Adds a token to the vault, or changes one. Mount it with a `key` so each opening starts empty.
 * A saved value is never shown again; leaving it empty keeps it. `pasted` fills it in from a
 * token pasted into the composer, whose Cancel pastes it after all.
 */
export function SecretDialog({
  environmentId,
  secret,
  pasted,
  onClose,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly secret?: VaultSecret | undefined;
  readonly pasted?:
    | {
        readonly name: string;
        readonly value: string;
        readonly hosts: string;
        readonly envVar: string;
      }
    | undefined;
  readonly onClose: () => void;
  readonly onSaved: (name: string) => void;
}) {
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const save = useAtomCommand(secretsEnvironment.save, "Save secret");
  const [name, setName] = useState(secret?.name ?? pasted?.name ?? "");
  const [value, setValue] = useState(pasted?.value ?? "");
  const [hosts, setHosts] = useState(secret?.hosts.join(", ") ?? pasted?.hosts ?? "");
  const [envVar, setEnvVar] = useState(secret?.envVar ?? pasted?.envVar ?? "");
  const [projectIds, setProjectIds] = useState<readonly ProjectId[] | null>(
    secret?.projectIds ?? null,
  );
  const [saving, setSaving] = useState(false);
  const parsedHosts = parseVaultHosts(hosts);
  const canSave =
    name.trim() !== "" &&
    (secret !== undefined || value.trim() !== "") &&
    parsedHosts.length > 0 &&
    !saving;

  const submit = async () => {
    if (!canSave) return;
    setSaving(true);
    const result = await save({
      environmentId,
      input: {
        name: name.trim().toLowerCase(),
        ...(value.trim() === "" ? {} : { value: value.trim() }),
        hosts: parsedHosts as [string, ...string[]],
        ...(envVar.trim() === "" ? {} : { envVar: envVar.trim().toUpperCase() }),
        ...(projectIds === null ? {} : { projectIds }),
      },
    });
    setSaving(false);
    if (result._tag !== "Success") return;
    onSaved(result.value.name);
    onClose();
  };

  const toggleProject = (projectId: ProjectId, checked: boolean) =>
    setProjectIds((current) => {
      const next = (current ?? []).filter((id) => id !== projectId);
      return checked ? [...next, projectId] : next;
    });

  return (
    <Dialog open onOpenChange={(open) => !open && onClose()}>
      <DialogPopup className="max-w-md">
        <DialogHeader>
          <DialogTitle>
            {secret !== undefined
              ? `Update ${secret.name}`
              : pasted !== undefined
                ? "Keep this token in the vault?"
                : "Add secret"}
          </DialogTitle>
          <DialogDescription>
            Agents get a stand-in instead of the value. Control swaps the real one in only on
            requests to the hosts below.
          </DialogDescription>
        </DialogHeader>
        <DialogPanel>
          <form
            id="vault-secret"
            className="grid gap-4"
            onSubmit={(event) => {
              event.preventDefault();
              // Opened from the composer, this form sits inside the composer's in React's tree;
              // its submit must not send the message too.
              event.stopPropagation();
              void submit();
            }}
          >
            <div className="grid gap-1.5">
              <Label htmlFor="vault-secret-name">Name</Label>
              <Input
                id="vault-secret-name"
                placeholder="github"
                autoComplete="off"
                spellCheck={false}
                disabled={secret !== undefined}
                value={name}
                onChange={(event) => setName(event.target.value)}
                autoFocus={secret === undefined}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="vault-secret-value">Value</Label>
              <Input
                id="vault-secret-value"
                type="password"
                autoComplete="off"
                placeholder={secret === undefined ? undefined : "Leave empty to keep the saved one"}
                value={value}
                onChange={(event) => setValue(event.target.value)}
                autoFocus={secret !== undefined}
              />
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="vault-secret-hosts">Hosts</Label>
              <Input
                id="vault-secret-hosts"
                placeholder="api.github.com, github.com"
                autoComplete="off"
                spellCheck={false}
                value={hosts}
                onChange={(event) => setHosts(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                The only sites the value is ever sent to.
              </p>
            </div>
            <div className="grid gap-1.5">
              <Label htmlFor="vault-secret-env">Variable</Label>
              <Input
                id="vault-secret-env"
                placeholder="GH_TOKEN"
                autoComplete="off"
                spellCheck={false}
                value={envVar}
                onChange={(event) => setEnvVar(event.target.value)}
              />
              <p className="text-xs text-muted-foreground">
                Where agents&rsquo; tools look for it. Optional.
              </p>
            </div>
            <fieldset className="grid gap-2">
              <legend className="mb-1.5 text-sm font-medium">Projects</legend>
              <label className="flex cursor-pointer items-center gap-2 text-sm">
                <Checkbox
                  checked={projectIds === null}
                  onCheckedChange={(checked) => setProjectIds(checked === true ? null : [])}
                />
                All projects
              </label>
              {projectIds === null
                ? null
                : projects.map((project) => (
                    <label
                      key={project.id}
                      className="flex cursor-pointer items-center gap-2 text-sm"
                    >
                      <Checkbox
                        checked={projectIds.includes(project.id)}
                        onCheckedChange={(checked) => toggleProject(project.id, checked === true)}
                      />
                      <span className="truncate">{project.title}</span>
                    </label>
                  ))}
            </fieldset>
          </form>
        </DialogPanel>
        <DialogFooter variant="bare">
          <Button variant="outline" onClick={onClose}>
            {pasted === undefined ? "Cancel" : "Paste it"}
          </Button>
          <Button type="submit" form="vault-secret" disabled={!canSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
