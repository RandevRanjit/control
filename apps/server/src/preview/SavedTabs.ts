/**
 * The owner's browser tabs on disk, so a server restart brings them back with their history.
 * Agents' tabs end with the session that owns them, and Incognito leaves nothing behind.
 */
import {
  INCOGNITO_BROWSER_PROFILE_ID,
  PreviewHistory,
  PreviewSessionSnapshot,
} from "@control/contracts";
import * as Effect from "effect/Effect";
import * as FileSystem from "effect/FileSystem";
import * as Path from "effect/Path";
import * as Schema from "effect/Schema";

import { writeFileStringAtomically } from "../atomicWrite.ts";
import * as ServerConfig from "../config.ts";

const SavedTab = Schema.Struct({
  snapshot: PreviewSessionSnapshot,
  history: Schema.optional(PreviewHistory),
});
export type SavedTab = typeof SavedTab.Type;

const SavedTabsFile = Schema.fromJsonString(Schema.Array(SavedTab));
const decode = Schema.decodeUnknownEffect(SavedTabsFile);
const encode = Schema.encodeEffect(SavedTabsFile);

const isSaved = ({ snapshot }: SavedTab) =>
  snapshot.runtime === "server" &&
  snapshot.automationOwner === undefined &&
  snapshot.profileId !== INCOGNITO_BROWSER_PROFILE_ID &&
  snapshot.navStatus._tag !== "Idle";

/** The tab as a fresh server finds it: nothing renders it yet, and its page is still to load. */
const restored = ({ snapshot, history }: SavedTab): SavedTab => {
  const { headless: _headless, streamed: _streamed, ...tab } = snapshot;
  const { navStatus } = snapshot;
  return {
    snapshot: {
      ...tab,
      navStatus:
        navStatus._tag === "Idle"
          ? navStatus
          : { _tag: "Loading", url: navStatus.url, title: navStatus.title },
      canGoBack: history !== undefined && history.index > 0,
      canGoForward: history !== undefined && history.index < history.entries.length - 1,
    },
    history,
  };
};

export const make = Effect.gen(function* () {
  const fs = yield* FileSystem.FileSystem;
  const path = yield* Path.Path;
  const config = yield* ServerConfig.ServerConfig;
  const filePath = path.join(config.stateDir, "browser-tabs.json");
  let written: string | null = null;

  return {
    /** Starts with no tabs when the file can't be read. */
    load: Effect.gen(function* () {
      if (!(yield* fs.exists(filePath))) return [];
      return (yield* decode(yield* fs.readFileString(filePath))).map(restored);
    }).pipe(
      Effect.catch((cause) =>
        Effect.logWarning("could not read the saved browser tabs", { cause }).pipe(
          Effect.as<ReadonlyArray<SavedTab>>([]),
        ),
      ),
    ),
    save: (tabs: ReadonlyArray<SavedTab>) =>
      Effect.gen(function* () {
        const contents = yield* encode(tabs.filter(isSaved));
        if (contents === written) return;
        yield* writeFileStringAtomically({ filePath, contents });
        written = contents;
      }).pipe(
        Effect.provideService(FileSystem.FileSystem, fs),
        Effect.provideService(Path.Path, path),
        Effect.catch((cause) => Effect.logWarning("could not save the browser tabs", { cause })),
      ),
  };
});
