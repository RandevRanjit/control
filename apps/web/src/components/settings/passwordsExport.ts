import { loginOrigin } from "@control/shared/preview";

/** Rows of a CSV file: quoted commas, doubled quotes and line breaks inside quotes kept. */
function parseCsv(text: string): string[][] {
  const rows: string[][] = [];
  let row: string[] = [];
  let cell = "";
  let quoted = false;
  for (let index = text.charCodeAt(0) === 0xfeff ? 1 : 0; index < text.length; index++) {
    const char = text[index];
    if (quoted) {
      if (char === '"' && text[index + 1] === '"') {
        cell += '"';
        index++;
      } else if (char === '"') quoted = false;
      else cell += char;
    } else if (char === '"') quoted = true;
    else if (char === ",") {
      row.push(cell);
      cell = "";
    } else if (char === "\n" || char === "\r") {
      if (char === "\r" && text[index + 1] === "\n") index++;
      row.push(cell);
      rows.push(row);
      row = [];
      cell = "";
    } else cell += char;
  }
  if (cell !== "" || row.length > 0) rows.push([...row, cell]);
  return rows;
}

/**
 * The https logins in a password export, each with its site's origin, the last used first where the
 * file says. Null when the file isn't one. Takes the Passwords app's (`Title,URL,Username,Password`),
 * Zen's and Firefox's (`url,username,password,…,timeLastUsed`) and Chromium's
 * (`name,url,username,password`).
 */
export function readPasswordsExport(text: string) {
  const [header, ...rows] = parseCsv(text);
  const names = header?.map((cell) => cell.trim().toLowerCase()) ?? [];
  const url = names.indexOf("url");
  const username = names.indexOf("username");
  const password = names.indexOf("password");
  if (url < 0 || username < 0 || password < 0) return null;
  const title = names.findIndex((name) => name === "title" || name === "name");
  const lastUsed = names.indexOf("timelastused");
  const usedAt = (row: readonly string[]) => Number(row[lastUsed]) || 0;
  return rows
    .toSorted((one, other) => usedAt(other) - usedAt(one))
    .flatMap((row) => {
      const site = loginOrigin(row[url] ?? "");
      const entry = {
        title: row[title] ?? "",
        username: row[username] ?? "",
        password: row[password] ?? "",
      };
      return site === null || entry.username === "" || entry.password === ""
        ? []
        : [{ ...entry, site }];
    });
}
