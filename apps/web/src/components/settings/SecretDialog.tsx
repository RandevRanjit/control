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
import { Switch } from "../ui/switch";

/**
 * Adds a token to the vault, or changes one. Mount it with a `key` so each opening starts empty.
 * A saved value is never shown again; leaving it empty keeps it.
 */
export function SecretDialog({
  environmentId,
  secret,
  onClose,
  onSaved,
}: {
  readonly environmentId: EnvironmentId;
  readonly secret?: VaultSecret | undefined;
  readonly onClose: () => void;
  readonly onSaved: () => void;
}) {
  const projects = useProjects().filter((project) => project.environmentId === environmentId);
  const save = useAtomCommand(secretsEnvironment.save, "Save secret");
  const [name, setName] = useState(secret?.name ?? "");
  const [value, setValue] = useState("");
  const [hosts, setHosts] = useState(secret?.hosts.join(", ") ?? "");
  const [envVar, setEnvVar] = useState(secret?.envVar ?? "");
  const [projectIds, setProjectIds] = useState<readonly ProjectId[] | null>(
    secret?.projectIds ?? null,
  );
  const [askEachTime, setAskEachTime] = useState(secret?.askEachTime ?? false);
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
        askEachTime,
      },
    });
    setSaving(false);
    if (result._tag !== "Success") return;
    onSaved();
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
          <DialogTitle>{secret === undefined ? "Add secret" : `Update ${secret.name}`}</DialogTitle>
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
            <label className="flex cursor-pointer items-center justify-between gap-3 text-sm">
              <span>
                <span className="block font-medium">Ask each time</span>
                <span className="block text-xs text-muted-foreground">
                  Every use waits for your yes in the thread.
                </span>
              </span>
              <Switch checked={askEachTime} onCheckedChange={setAskEachTime} />
            </label>
          </form>
        </DialogPanel>
        <DialogFooter variant="bare">
          <Button variant="outline" onClick={onClose}>
            Cancel
          </Button>
          <Button type="submit" form="vault-secret" disabled={!canSave}>
            Save
          </Button>
        </DialogFooter>
      </DialogPopup>
    </Dialog>
  );
}
