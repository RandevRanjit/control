import * as NodeModule from "node:module";

import { expect, it } from "vite-plus/test";

const require = NodeModule.createRequire(import.meta.url);
const configPluginsRequire = NodeModule.createRequire(
  NodeModule.createRequire(require.resolve("expo-sharing/package.json")).resolve(
    "@expo/config-plugins/package.json",
  ),
);
const xcode = configPluginsRequire("xcode");
const { addPbxGroup: addWidgetsGroup } = require("expo-widgets/plugin/build/ios/xcode/addPbxGroup");
const { addPbxGroup: addShareGroup } = require("expo-sharing/plugin/build/ios/xcode/addPbxGroup");

// Prebuild runs expo-widgets' Xcode mod before expo-sharing's (see the plugin
// order in app.config.ts). Both groups hold a file at the path `Info.plist`,
// and Xcode refuses to open a project whose file reference sits in two groups.
it("gives the share extension its own Info.plist file reference", () => {
  const project = xcode.project("project.pbxproj");
  project.hash = {
    project: {
      objects: {
        PBXGroup: { MAIN: { isa: "PBXGroup", children: [], sourceTree: '"<group>"' } },
        PBXFileReference: {},
        PBXBuildFile: {},
      },
    },
  };

  addWidgetsGroup(project, {
    targetName: "ExpoWidgetsTarget",
    widgetFiles: ["Info.plist", "index.swift"],
  });
  addShareGroup(
    project,
    "expo-sharing-extension",
    { swiftFiles: ["ShareIntoViewController.swift"], sharedFiles: [] },
    "/ios",
  );

  const groups = Object.values(project.hash.project.objects.PBXGroup).filter(
    (group) => typeof group === "object",
  ) as { children: { value: string }[] }[];
  const children = groups.flatMap((group) => group.children.map((child) => child.value));
  const fileReferences = project.hash.project.objects.PBXFileReference;
  const sharedFileReferences = children.filter(
    (uuid, index) => fileReferences[uuid] && children.indexOf(uuid) !== index,
  );

  expect(sharedFileReferences).toEqual([]);
});
