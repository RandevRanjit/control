import { describe, expect, it } from "vite-plus/test";

import { readPasswordsExport } from "./passwordsExport";

const HEADER = "Title,URL,Username,Password,Notes,OTPAuth";

describe("readPasswordsExport", () => {
  it("reads the Passwords app's export, quotes and all", () => {
    const csv = [
      `﻿${HEADER}`,
      `TU Delft,https://login.tudelft.nl/sso/login?x=1,ada@tudelft.nl,"pa,ss""word",,`,
      `Notes,https://overleaf.com/login,ada,secret,"two`,
      `lines",`,
    ].join("\r\n");
    expect(readPasswordsExport(csv)).toEqual([
      {
        title: "TU Delft",
        site: "https://login.tudelft.nl",
        username: "ada@tudelft.nl",
        password: 'pa,ss"word',
      },
      { title: "Notes", site: "https://overleaf.com", username: "ada", password: "secret" },
    ]);
  });

  it("skips what can't sign in on its own: no https address, no username or no password", () => {
    const csv = [
      HEADER,
      "Router,http://192.168.1.1,admin,admin,,",
      "Wifi,,,hunter22,,",
      "Bank,https://bank.example,,pin,,",
    ].join("\n");
    expect(readPasswordsExport(csv)).toEqual([]);
  });

  it("reads Zen's and Firefox's export, the last used login first", () => {
    const csv = [
      `"url","username","password","httpRealm","formActionOrigin","guid","timeCreated","timeLastUsed","timePasswordChanged"`,
      `"https://shop.example","old","one",,"https://shop.example","{1}","1600000000000","1600000000000","1600000000000"`,
      `"https://shop.example","ada","t""wo",,"https://shop.example","{2}","1600000000000","1700000000000","1600000000000"`,
      `"chrome://FirefoxAccounts","ada","token","Firefox Accounts",,"{3}","1","1800000000000","1"`,
    ].join("\r\n");
    expect(readPasswordsExport(csv)).toEqual([
      { title: "", site: "https://shop.example", username: "ada", password: 't"wo' },
      { title: "", site: "https://shop.example", username: "old", password: "one" },
    ]);
  });

  it("reads the export of Chrome and the browsers built on it, in the file's order", () => {
    const csv =
      "name,url,username,password,note\nshop,https://shop.example/login,ada,one,\nbank,https://bank.example/,ada,two,";
    expect(readPasswordsExport(csv)).toEqual([
      { title: "shop", site: "https://shop.example", username: "ada", password: "one" },
      { title: "bank", site: "https://bank.example", username: "ada", password: "two" },
    ]);
  });

  it("refuses a file that isn't a password export", () => {
    expect(readPasswordsExport("name,value\na,b")).toBeNull();
  });
});
