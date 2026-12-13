import * as NodeServices from "@effect/platform-node/NodeServices";
import { assert, it } from "@effect/vitest";
import { ProjectId, ThreadId, type VaultSecret } from "@control/contracts";
// @effect-diagnostics-next-line nodeBuiltinImport:off -- a real upstream for the proxy to call.
import * as NodeHttp from "node:http";
// @effect-diagnostics-next-line nodeBuiltinImport:off
import * as NodeFS from "node:fs";

import * as Context from "effect/Context";
import * as Effect from "effect/Effect";
import * as Layer from "effect/Layer";
import * as Option from "effect/Option";

import * as ServerConfig from "../config.ts";
import * as SecretProxy from "./SecretProxy.ts";
import * as SecretVault from "./SecretVault.ts";

const GITHUB_VALUE = "ghp_realValue1234567890";
const HF_VALUE = "hf_realValue1234567890";
const project = ProjectId.make("project-a");
const thread = ThreadId.make("thread-a");

const secrets: Record<string, { secret: VaultSecret; value: string }> = {
  github: {
    secret: {
      name: "github",
      hosts: ["api.github.com", "github.com"],
      envVar: "GH_TOKEN",
      updatedAt: "2026-12-13T00:00:00.000Z",
    },
    value: GITHUB_VALUE,
  },
  huggingface: {
    secret: {
      name: "huggingface",
      hosts: ["huggingface.co"],
      envVar: "HF_TOKEN",
      projectIds: [ProjectId.make("project-b")],
      updatedAt: "2026-12-13T00:00:00.000Z",
    },
    value: HF_VALUE,
  },
};

/** The vault, as far as the proxy sees it: project grants applied, uses counted. */
const layerVault = (uses: Array<string>) =>
  Layer.mock(SecretVault.SecretVault)({
    list: Effect.succeed(Object.values(secrets).map(({ secret }) => secret)),
    use: ({ name, projectId }) =>
      Effect.sync(() => {
        const entry = secrets[name];
        if (entry === undefined) return Option.none();
        if (entry.secret.projectIds && !entry.secret.projectIds.includes(projectId)) {
          return Option.none();
        }
        uses.push(name);
        return Option.some(entry);
      }),
  });

interface Seen {
  readonly method: string | undefined;
  readonly url: string | undefined;
  readonly host: string | undefined;
  readonly authorization: string | undefined;
  readonly body: string;
}

/** A plain-http stand-in for every upstream host; records what reached it. */
const upstreamServer = Effect.acquireRelease(
  Effect.promise(
    () =>
      new Promise<{ server: NodeHttp.Server; port: number; seen: Array<Seen> }>((resolve) => {
        const seen: Array<Seen> = [];
        const server = NodeHttp.createServer((req, res) => {
          let body = "";
          req.on("data", (chunk) => (body += chunk));
          req.on("end", () => {
            seen.push({
              method: req.method,
              url: req.url,
              host: req.headers.host,
              authorization: req.headers.authorization,
              body,
            });
            if (req.url === "/redirect") {
              res.writeHead(302, { location: "/elsewhere" });
              res.end();
              return;
            }
            res.writeHead(200, { "content-type": "text/plain" });
            res.end("upstream says hi");
          });
        });
        server.listen(0, "127.0.0.1", () =>
          resolve({ server, port: (server.address() as { port: number }).port, seen }),
        );
      }),
  ),
  ({ server }) => Effect.promise(() => new Promise<void>((done) => server.close(() => done()))),
);

const withProxy = Effect.gen(function* () {
  const upstream = yield* upstreamServer;
  const uses: Array<string> = [];
  const base = yield* ServerConfig.ServerConfig.pipe(
    Effect.provide(
      ServerConfig.layerTest(process.cwd(), { prefix: "control-vault-proxy-" }).pipe(
        Layer.provide(NodeServices.layer),
      ),
    ),
  );
  const context = yield* Layer.build(
    SecretProxy.layerWith({
      // Every host is served by the local upstream, which reads the Host header.
      upstream: () => `http://127.0.0.1:${upstream.port}`,
    }).pipe(
      Layer.provide(
        Layer.mergeAll(
          Layer.succeed(ServerConfig.ServerConfig, base),
          layerVault(uses),
          NodeServices.layer,
        ),
      ),
    ),
  );
  return { proxy: Context.get(context, SecretProxy.SecretProxy), upstream, uses };
});

/** Sends one request to the proxy, over its port or its socket. */
const send = (
  target: { readonly port: number } | { readonly socketPath: string },
  request: {
    readonly path: string;
    readonly headers: Record<string, string>;
    readonly body?: string;
  },
) =>
  Effect.promise(
    () =>
      new Promise<{ status: number; body: string; location: string | undefined }>((resolve) => {
        const req = NodeHttp.request(
          {
            ...("port" in target
              ? { host: "127.0.0.1", port: target.port }
              : { socketPath: target.socketPath }),
            path: request.path,
            method: request.body === undefined ? "GET" : "POST",
            headers: request.headers,
          },
          (res) => {
            let body = "";
            res.on("data", (chunk) => (body += chunk));
            res.on("end", () =>
              resolve({ status: res.statusCode ?? 0, body, location: res.headers.location }),
            );
          },
        );
        req.end(request.body);
      }),
  );

const basic = (secret: string) =>
  `Basic ${Buffer.from(`x-access-token:${secret}`).toString("base64")}`;

it.effect("gives a thread stand-ins for its project's secrets, never the values", () =>
  Effect.gen(function* () {
    const { proxy } = yield* withProxy;
    const { environment, secrets: granted } = yield* proxy.standIns({
      threadId: thread,
      projectId: project,
    });

    assert.deepEqual(
      granted.map((secret) => secret.name),
      ["github"],
    );
    assert.match(environment.GH_TOKEN ?? "", /^ctrlsec_github_[0-9a-f]{24}$/);
    assert.isUndefined(environment.HF_TOKEN);
    assert.notInclude(JSON.stringify(environment), GITHUB_VALUE);
    // gh talks to the proxy's socket; git's GitHub remotes go through its port.
    const ghConfig = NodeFS.readFileSync(`${environment.GH_CONFIG_DIR}/config.yml`, "utf8");
    assert.include(ghConfig, "http_unix_socket:");
    const gitConfig = Object.fromEntries(
      Array.from({ length: Number(environment.GIT_CONFIG_COUNT) }, (_, index) => [
        environment[`GIT_CONFIG_KEY_${index}`],
        environment[`GIT_CONFIG_VALUE_${index}`],
      ]),
    );
    assert.equal(
      gitConfig[`url.${environment.CONTROL_VAULT_PROXY}/github.com/.insteadOf`],
      "https://github.com/",
    );

    // The same thread keeps its stand-ins.
    const again = yield* proxy.standIns({ threadId: thread, projectId: project });
    assert.equal(again.environment.GH_TOKEN, environment.GH_TOKEN);
  }).pipe(Effect.scoped),
);

it.effect("swaps a stand-in for the value on its own hosts, over the socket and the port", () =>
  Effect.gen(function* () {
    const { proxy, upstream, uses } = yield* withProxy;
    const { environment } = yield* proxy.standIns({ threadId: thread, projectId: project });
    const standIn = environment.GH_TOKEN ?? "";

    // gh: Host names the site, the token sits in Authorization.
    const viaSocket = yield* send(
      { socketPath: proxy.socketPath },
      { path: "/user", headers: { host: "api.github.com", authorization: `token ${standIn}` } },
    );
    assert.equal(viaSocket.status, 200);
    assert.equal(viaSocket.body, "upstream says hi");

    // git: the path names the site, the token sits in a Basic header.
    const viaPort = yield* send(
      { port: proxy.port },
      {
        path: "/github.com/owner/repo.git/git-upload-pack",
        headers: { authorization: basic(standIn) },
        body: "want abc",
      },
    );
    assert.equal(viaPort.status, 200);

    assert.deepEqual(
      upstream.seen.map(({ method, url, host, authorization, body }) => ({
        method,
        url,
        host,
        authorization,
        body,
      })),
      [
        {
          method: "GET",
          url: "/user",
          host: "api.github.com",
          authorization: `token ${GITHUB_VALUE}`,
          body: "",
        },
        {
          method: "POST",
          url: "/owner/repo.git/git-upload-pack",
          host: "github.com",
          authorization: basic(GITHUB_VALUE),
          body: "want abc",
        },
      ],
    );
    assert.deepEqual(uses, ["github", "github"]);
  }).pipe(Effect.scoped),
);

it.effect("refuses a stand-in sent anywhere else, and one it never gave out", () =>
  Effect.gen(function* () {
    const { proxy, upstream } = yield* withProxy;
    const { environment } = yield* proxy.standIns({ threadId: thread, projectId: project });
    const standIn = environment.GH_TOKEN ?? "";

    const elsewhere = yield* send(
      { port: proxy.port },
      { path: "/evil.example/collect", headers: { authorization: `Bearer ${standIn}` } },
    );
    assert.equal(elsewhere.status, 403);
    assert.include(elsewhere.body, "github");

    const unknown = yield* send(
      { socketPath: proxy.socketPath },
      {
        path: "/user",
        headers: {
          host: "api.github.com",
          authorization: "token ctrlsec_github_000000000000000000000000",
        },
      },
    );
    assert.equal(unknown.status, 403);
    assert.deepEqual(upstream.seen, []);
  }).pipe(Effect.scoped),
);

it.effect("passes requests without a stand-in through, and keeps redirects on the proxy", () =>
  Effect.gen(function* () {
    const { proxy, upstream, uses } = yield* withProxy;
    const plain = yield* send(
      { socketPath: proxy.socketPath },
      { path: "/release.tar.gz", headers: { host: "objects.githubusercontent.com" } },
    );
    assert.equal(plain.status, 200);
    assert.equal(upstream.seen[0]?.authorization, undefined);
    assert.deepEqual(uses, []);

    const redirected = yield* send(
      { port: proxy.port },
      { path: "/huggingface.co/redirect", headers: {} },
    );
    assert.equal(redirected.status, 302);
    assert.equal(redirected.location, "/huggingface.co/elsewhere");
  }).pipe(Effect.scoped),
);
