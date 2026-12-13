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
 * The https logins in an export from the Passwords app (File → Export All Passwords), each with
 * the sign-in page's origin. Null when the file isn't one.
 */
export function readPasswordsExport(text: string) {
  const [header, ...rows] = parseCsv(text);
  const column = (name: string) => header?.findIndex((cell) => cell.trim() === name) ?? -1;
  const [title, url, username, password] = ["Title", "URL", "Username", "Password"].map(column);
  if ([title, url, username, password].some((index) => index === undefined || index < 0)) {
    return null;
  }
  return rows.flatMap((row) => {
    const site = loginOrigin(row[url!] ?? "");
    const entry = {
      title: row[title!] ?? "",
      site,
      username: row[username!] ?? "",
      password: row[password!] ?? "",
    };
    return site === null || entry.username === "" || entry.password === ""
      ? []
      : [{ ...entry, site }];
  });
}
