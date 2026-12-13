/**
 * SecretProxy - agents use vault secrets without holding them.
 *
 * A session gets a stand-in (`ctrlsec_<name>_<hex>`) wherever its tools look for each secret
 * its project may use, plus settings that send gh, git and known SDKs through this proxy. The
 * proxy swaps a stand-in for the value only on a request to one of that secret's hosts and
 * refuses it anywhere else, so a printed or stolen stand-in is worth nothing. Requests without
 * a stand-in pass through untouched.
 *
 * gh reaches it over a unix socket (gh's `http_unix_socket` speaks plain HTTP there, with the
 * site in `Host`); everything else over 127.0.0.1, with the site as the first path segment.
 *
 * @module SecretProxy
 */
import {
  type ProjectId,
  type ThreadId,
  type VaultError,
  type VaultSecret,
} from "@control/contracts";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- Effect's Crypto has no sync random bytes.
import * as NodeCrypto from "node:crypto";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- the proxy is a plain Node HTTP server.
import * as NodeHttp from "node:http";
// @effect-diagnostics-next-line nodeBuiltinImport:off
import * as NodeHttps from "node:https";
import * as NodeOS from "node:os";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";
import * as Path from "effect/Path";

import * as ServerConfig from "../config.ts";
import { makeRedactor } from "./redact.ts";
import * as SecretVault from "./SecretVault.ts";

const STAND_IN = /ctrlsec_[a-z0-9-]+_[0-9a-f]{24}/g;
/** Sites whose SDKs take their base URL from the environment. */
const BASE_URL_VARIABLES: Readonly<Record<string, string>> = { "huggingface.co": "HF_ENDPOINT" };
/** Headers that describe one connection, not the request. */
const HOP_BY_HOP = new Set([
  "connection",
  "keep-alive",
  "proxy-connection",
  "transfer-encoding",
  "upgrade",
  "te",
  "trailer",
  "expect",
  "host",
]);

const basicCredential = (token: string) =>
  `Basic ${Buffer.from(`x-access-token:${token}`).toString("base64")}`;

const BASIC = /^Basic\s+(\S+)$/i;

/** Every stand-in a header value carries, including inside a Basic credential. */
const standInsIn = (value: string): ReadonlyArray<string> => {
  const encoded = BASIC.exec(value)?.[1];
  const decoded = encoded === undefined ? "" : Buffer.from(encoded, "base64").toString("utf8");
  return [...(value.match(STAND_IN) ?? []), ...(decoded.match(STAND_IN) ?? [])];
};

const swapIn = (value: string, values: ReadonlyMap<string, string>) => {
  const replace = (text: string) =>
    text.replace(STAND_IN, (standIn) => values.get(standIn) ?? standIn);
  const encoded = BASIC.exec(value)?.[1];
  if (encoded === undefined) return replace(value);
  const decoded = Buffer.from(encoded, "base64").toString("utf8");
  return `Basic ${Buffer.from(replace(decoded)).toString("base64")}`;
};

export class SecretProxy extends Context.Service<
  SecretProxy,
  {
    readonly port: number;
    readonly socketPath: string;
    /**
     * The secrets a thread's project may use, and the environment that gives its tools
     * stand-ins for them. Empty when there are none. A thread keeps its stand-ins.
     */
    readonly standIns: (input: {
      readonly threadId: ThreadId;
      readonly projectId: ProjectId;
    }) => Effect.Effect<
      {
        readonly secrets: ReadonlyArray<VaultSecret>;
        readonly environment: Readonly<Record<string, string>>;
      },
      VaultError
    >;
    /** Blanks every vault value in a tool's output; none when it held none. */
    readonly redact: <A>(output: A) => Effect.Effect<Option.Option<A>, VaultError>;
  }
>()("@control/server/secrets/SecretProxy") {}

/** Starts a listener for the scope's lifetime. */
const listen = (
  server: NodeHttp.Server,
  at: string | { readonly port: 0; readonly host: string },
) =>
  Effect.acquireRelease(
    Effect.callback<void>((resume) => {
      server.once("error", (error) => resume(Effect.die(error)));
      if (typeof at === "string") server.listen(at, () => resume(Effect.void));
      else server.listen(at.port, at.host, () => resume(Effect.void));
    }),
    () =>
      Effect.callback<void>((resume) => {
        server.close(() => resume(Effect.void));
        server.closeAllConnections();
      }),
  );

/** `upstream` names where a host's requests go; tests point it at a local server. */
export const make = (options: { readonly upstream?: (host: string) => string } = {}) =>
  Effect.gen(function* () {
    const vault = yield* SecretVault.SecretVault;
    const config = yield* ServerConfig.ServerConfig;
    const fileSystem = yield* FileSystem.FileSystem;
    const path = yield* Path.Path;
    const runPromise = Effect.runPromiseWith(yield* Effect.context<never>());
    const upstreamOf = options.upstream ?? ((host: string) => `https://${host}`);
    /** Who each stand-in was given to. */
    const owners = new Map<
      string,
      { readonly threadId: ThreadId; readonly projectId: ProjectId; readonly name: string }
    >();
    const issued = new Map<string, string>();

    yield* fileSystem.makeDirectory(config.secretsDir, { recursive: true }).pipe(Effect.orDie);
    // Unix socket paths are capped near 100 bytes, which a state dir can pass; one per state dir.
    const socketPath = path.join(
      NodeOS.tmpdir(),
      `control-vault-${NodeCrypto.createHash("sha256").update(config.secretsDir).digest("hex").slice(0, 12)}.sock`,
    );
    const ghConfigDir = path.join(config.secretsDir, "gh");

    const refuse = (res: NodeHttp.ServerResponse, message: string) => {
      res.writeHead(403, { "content-type": "text/plain; charset=utf-8" });
      res.end(`${message}\n`);
    };

    const serve =
      (mode: "path" | "host") =>
      async (req: NodeHttp.IncomingMessage, res: NodeHttp.ServerResponse) => {
        const url = req.url ?? "/";
        const routed = mode === "path" ? /^\/([^/?#]+)(.*)$/.exec(url) : null;
        if (mode === "path" && routed === null) {
          refuse(res, "Send requests to /<host>/<path>.");
          return;
        }
        const host = (routed?.[1] ?? req.headers.host ?? "").replace(/:\d+$/, "").toLowerCase();
        const target =
          routed === null ? url : routed[2]?.startsWith("/") ? routed[2] : `/${routed[2] ?? ""}`;

        const headers: Record<string, string | Array<string>> = {};
        const found = new Set<string>();
        for (const [name, value] of Object.entries(req.headers)) {
          if (value === undefined || HOP_BY_HOP.has(name)) continue;
          headers[name] = value;
          for (const one of Array.isArray(value) ? value : [value]) {
            for (const standIn of standInsIn(one)) found.add(standIn);
          }
        }

        const values = new Map<string, string>();
        const used: Array<{ readonly name: string; readonly threadId: ThreadId }> = [];
        for (const standIn of found) {
          const owner = owners.get(standIn);
          if (owner === undefined) {
            refuse(res, "That vault stand-in isn't valid. Call secret_list for the current ones.");
            return;
          }
          const secret = (await runPromise(vault.list.pipe(Effect.orElseSucceed(() => [])))).find(
            (candidate) => candidate.name === owner.name,
          );
          if (secret !== undefined && !secret.hosts.includes(host)) {
            refuse(res, `The ${secret.name} secret is only sent to ${secret.hosts.join(", ")}.`);
            return;
          }
          const entry = await runPromise(
            vault
              .use({ name: owner.name, projectId: owner.projectId })
              .pipe(Effect.orElseSucceed(() => Option.none())),
          );
          if (Option.isNone(entry)) {
            refuse(res, `The ${owner.name} secret is no longer in the vault for this project.`);
            return;
          }
          values.set(standIn, entry.value.value);
          used.push({ name: owner.name, threadId: owner.threadId });
        }
        for (const [name, value] of Object.entries(headers)) {
          headers[name] = Array.isArray(value)
            ? value.map((one) => swapIn(one, values))
            : swapIn(value, values);
        }
        headers.host = host;

        const origin = new URL(upstreamOf(host));
        const client = origin.protocol === "https:" ? NodeHttps : NodeHttp;
        const upstream = client.request(
          {
            protocol: origin.protocol,
            hostname: origin.hostname,
            ...(origin.port === "" ? {} : { port: Number(origin.port) }),
            method: req.method,
            path: target,
            headers,
          },
          (upstreamRes) => {
            const responseHeaders = { ...upstreamRes.headers };
            for (const name of ["connection", "keep-alive", "transfer-encoding"]) {
              delete responseHeaders[name];
            }
            const location = responseHeaders.location;
            if (mode === "path" && location !== undefined) {
              responseHeaders.location = location.startsWith(`https://${host}/`)
                ? `${proxyOrigin}/${host}/${location.slice(`https://${host}/`.length)}`
                : location.startsWith("/") && !location.startsWith("//")
                  ? `/${host}${location}`
                  : location;
            }
            res.writeHead(upstreamRes.statusCode ?? 502, responseHeaders);
            upstreamRes.pipe(res);
            for (const use of used) {
              void runPromise(
                Effect.logInfo("Vault secret used").pipe(
                  Effect.annotateLogs({
                    secret: use.name,
                    threadId: use.threadId,
                    method: req.method ?? "",
                    host,
                    path: target.split("?")[0] ?? "",
                    status: upstreamRes.statusCode ?? 0,
                  }),
                ),
              );
            }
          },
        );
        upstream.on("error", (error) => {
          if (!res.headersSent) res.writeHead(502, { "content-type": "text/plain; charset=utf-8" });
          res.end(`Could not reach ${host}: ${error.message}\n`);
        });
        req.pipe(upstream);
      };

    const handler =
      (mode: "path" | "host") => (req: NodeHttp.IncomingMessage, res: NodeHttp.ServerResponse) => {
        serve(mode)(req, res).catch((error: unknown) => {
          if (!res.headersSent) res.writeHead(500, { "content-type": "text/plain; charset=utf-8" });
          res.end(`The vault proxy failed: ${String(error)}\n`);
        });
      };

    const tcp = NodeHttp.createServer(handler("path"));
    yield* listen(tcp, { port: 0, host: "127.0.0.1" });
    const port = (tcp.address() as { readonly port: number }).port;
    const proxyOrigin = `http://127.0.0.1:${port}`;
    yield* fileSystem.remove(socketPath).pipe(Effect.ignore);
    yield* listen(NodeHttp.createServer(handler("host")), socketPath);
    yield* fileSystem.chmod(socketPath, 0o600).pipe(Effect.orDie);

    // gh reads its settings from GH_CONFIG_DIR: the owner's own, plus the socket. Its logins stay
    // behind, so GH_TOKEN's stand-in is the only credential it has.
    const ownGhConfig = yield* fileSystem
      .readFileString(path.join(NodeOS.homedir(), ".config", "gh", "config.yml"))
      .pipe(Effect.orElseSucceed(() => ""));
    yield* fileSystem.makeDirectory(ghConfigDir, { recursive: true }).pipe(Effect.orDie);
    yield* fileSystem
      .writeFileString(
        path.join(ghConfigDir, "config.yml"),
        [
          ...ownGhConfig
            .split("\n")
            .filter((line) => line.trim() !== "" && !line.startsWith("http_unix_socket:")),
          `http_unix_socket: ${socketPath}`,
          "",
        ].join("\n"),
      )
      .pipe(Effect.orDie);

    const standIns: SecretProxy["Service"]["standIns"] = (input) =>
      Effect.gen(function* () {
        const secrets = (yield* vault.list).filter(
          (secret) =>
            secret.projectIds === undefined || secret.projectIds.includes(input.projectId),
        );
        if (secrets.length === 0) return { secrets, environment: {} };
        const environment: Record<string, string> = { CONTROL_VAULT_PROXY: proxyOrigin };
        const git: Array<readonly [string, string]> = [];
        for (const secret of secrets) {
          const key = `${input.threadId}\u0000${secret.name}`;
          const standIn =
            issued.get(key) ??
            `ctrlsec_${secret.name}_${NodeCrypto.randomBytes(12).toString("hex")}`;
          issued.set(key, standIn);
          owners.set(standIn, { ...input, name: secret.name });
          if (secret.envVar !== undefined) environment[secret.envVar] = standIn;
          for (const host of secret.hosts) {
            git.push([`url.${proxyOrigin}/${host}/.insteadOf`, `https://${host}/`]);
            git.push([
              `http.${proxyOrigin}/${host}/.extraHeader`,
              `Authorization: ${basicCredential(standIn)}`,
            ]);
            const baseUrlVariable = BASE_URL_VARIABLES[host];
            if (baseUrlVariable !== undefined) {
              environment[baseUrlVariable] = `${proxyOrigin}/${host}`;
            }
          }
          if (secret.hosts.includes("api.github.com")) environment.GH_CONFIG_DIR = ghConfigDir;
        }
        environment.GIT_CONFIG_COUNT = String(git.length);
        git.forEach(([name, value], index) => {
          environment[`GIT_CONFIG_KEY_${index}`] = name;
          environment[`GIT_CONFIG_VALUE_${index}`] = value;
        });
        return { secrets, environment };
      }).pipe(Effect.withSpan("SecretProxy.standIns"));

    const redact: SecretProxy["Service"]["redact"] = (output) =>
      vault.values.pipe(
        Effect.map((values) => {
          const redacted = makeRedactor(values)(output);
          return redacted.changed ? Option.some(redacted.value) : Option.none();
        }),
      );

    return SecretProxy.of({ port, socketPath, standIns, redact });
  });

export const layerWith = (options: Parameters<typeof make>[0]) =>
  Layer.effect(SecretProxy, make(options));

export const layer = layerWith({});
