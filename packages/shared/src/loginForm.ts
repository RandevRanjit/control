/** What a login page is asking for. */
export type LoginFormKind = "credentials" | "password" | "username";

export interface LoginFormRequest {
  readonly origin: string;
  /** How long to wait for the form; a page may draw it after it loads. */
  readonly waitMs: number;
  /** Fills and submits the form when it is still this kind. Absent, it only looks. */
  readonly fill?: {
    readonly kind: LoginFormKind;
    readonly username: string;
    readonly password: string;
  };
}

/**
 * Code for the page's isolated world that finds its login form, and fills and submits it in one
 * step. Resolves to the form's kind, or null when there is none to sign in with: a sign-up or
 * change-password form, a field someone already typed in, or a page on another origin.
 */
export const loginFormCode = (request: LoginFormRequest) => `(async ({ origin, waitMs, fill }) => {
  const usable = (input) =>
    !input.disabled &&
    !input.readOnly &&
    input.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const inputs = (root, selector) => [...root.querySelectorAll(selector)].filter(usable);
  const tokens = (input) => (input.getAttribute("autocomplete") ?? "").toLowerCase().split(/\\s+/);
  const TEXT = 'input:not([type]), input[type="text"], input[type="email"], input[type="tel"]';

  const find = () => {
    const passwords = inputs(document, 'input[type="password"]');
    if (passwords.length > 1) return null;
    const [password] = passwords;
    if (password) {
      if (password.value !== "" || tokens(password).includes("new-password")) return null;
      const username = inputs(password.form ?? document, TEXT)
        .filter((input) => input.compareDocumentPosition(password) & Node.DOCUMENT_POSITION_FOLLOWING)
        .at(-1);
      return { kind: username ? "credentials" : "password", username, password, form: password.form };
    }
    const usernames = inputs(document, TEXT).filter((input) => tokens(input).includes("username"));
    if (usernames.length !== 1 || usernames[0].value !== "") return null;
    return { kind: "username", username: usernames[0], form: usernames[0].form };
  };
  const pause = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
  const type = (input, value) => {
    input.value = value;
    input.dispatchEvent(new InputEvent("input", { bubbles: true, inputType: "insertText", data: value }));
    input.dispatchEvent(new Event("change", { bubbles: true }));
  };

  const deadline = performance.now() + waitMs;
  let found = find();
  while (!found && performance.now() < deadline) {
    await pause(200);
    found = find();
  }
  if (!found || location.origin !== origin) return null;
  if (!fill) return found.kind;
  if (found.kind !== fill.kind) return null;
  const { form } = found;
  const target = new URL(form?.getAttribute("action") ?? "", document.baseURI);
  if (target.protocol !== "https:") return null;

  if (found.username) type(found.username, fill.username);
  if (found.password) type(found.password, fill.password);
  if (!form) return found.kind;
  const last = found.password ?? found.username;
  const buttons = [
    ...form.querySelectorAll('button[type="submit"], button:not([type]), input[type="submit"]'),
  ];
  const submit =
    buttons.find(
      (button) => last.compareDocumentPosition(button) & Node.DOCUMENT_POSITION_FOLLOWING,
    ) ?? buttons[0];
  // A page may enable its button only after it has seen the input.
  for (let tries = 0; submit?.disabled && tries < 20; tries += 1) await pause(50);
  if (submit && !submit.disabled) submit.click();
  else form.requestSubmit();
  return found.kind;
})(${JSON.stringify(request)})`;

/** A login someone typed and sent. A page that asks for one part at a time leaves the other empty. */
export interface TypedLogin {
  readonly origin: string;
  readonly username: string;
  readonly password: string;
}

// A password someone chose to see is a text field from then on, so each one is remembered once it
// is typed in. The set lives on the isolated world's global, which the page can't reach.
const PASSWORD_FIELDS = `
  const typed = (globalThis.controlPasswordFields ??= new Set());
  const shown = (input) => input.checkVisibility({ opacityProperty: true, visibilityProperty: true });
  const passwords = () =>
    [...document.querySelectorAll("input")].filter(
      (input) => (input.type === "password" || typed.has(input)) && shown(input),
    );`;

/** Code for the page's isolated world: whether the page still shows a password field. */
export const passwordShownCode = `(() => {${PASSWORD_FIELDS}
  return passwords().length > 0;
})()`;

/**
 * Code for the page's isolated world that resolves to the next {@link TypedLogin}: the form is
 * sent, Enter is pressed in one of its fields, or a button is clicked with one filled in.
 */
export const typedLoginCode = `new Promise((resolve) => {${PASSWORD_FIELDS}
  const named = (input) =>
    (input.getAttribute("autocomplete") ?? "").toLowerCase().split(/\\s+/).includes("username");
  const TEXT = ["text", "email", "tel"];
  const read = () => {
    const all = [...document.querySelectorAll("input")];
    const filled = passwords().filter((input) => input.value !== "");
    const password = filled.at(-1);
    // A new password is typed twice; two that differ are an old one and a new one.
    if (filled.length > 1 && filled.at(-2).value !== password.value) return null;
    const before = password ? all.slice(0, all.indexOf(filled[0])) : [];
    const username =
      before.filter((input) => TEXT.includes(input.type) && shown(input) && input.value !== "").at(-1) ??
      all.find((input) => named(input) && input.value !== "");
    if (!password && !username) return null;
    return {
      origin: location.origin,
      username: username?.value.trim() ?? "",
      password: password?.value ?? "",
    };
  };
  const listening = new AbortController();
  const options = { capture: true, signal: listening.signal };
  const send = () => {
    const login = read();
    if (!login) return;
    listening.abort();
    resolve(login);
  };
  const isPassword = (target) => target.type === "password" || typed.has(target);
  const BUTTON = 'button, [role="button"], input[type="button"], input[type="submit"]';
  document.addEventListener(
    "input",
    ({ target }) => {
      if (target.type === "password") typed.add(target);
    },
    options,
  );
  document.addEventListener("submit", send, options);
  document.addEventListener(
    "keydown",
    ({ key, target }) => {
      if (key === "Enter" && (isPassword(target) || named(target))) send();
    },
    options,
  );
  document.addEventListener(
    "click",
    ({ target }) => {
      if (target.closest(BUTTON)) send();
    },
    options,
  );
})`;
