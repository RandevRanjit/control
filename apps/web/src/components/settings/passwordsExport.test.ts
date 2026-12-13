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

  it("refuses a file that isn't the Passwords export", () => {
    expect(readPasswordsExport("name,value\na,b")).toBeNull();
  });
});
