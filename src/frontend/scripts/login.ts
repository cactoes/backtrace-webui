import { element, util, jwt } from "./global.js";

const params = new URLSearchParams(window.location.search);
const delirium_state = params.get("app") == "delirium" ? (params.get("state") || "") : undefined;

async function submit_callback() {
    const username_input = element.get<HTMLInputElement>("input#username");
    const password_input = element.get<HTMLInputElement>("input#password");

    if (!username_input.value)
        element.get<HTMLInputElement>("input#username").classList.add("error");
    
    if (!password_input.value)
        element.get<HTMLInputElement>("input#password").classList.add("error");

    if (!username_input.value || !password_input.value)
        return;

    username_input.classList.remove("error");
    password_input.classList.remove("error");

    const result = await util.make_web_request<{ token: string }>(
        "POST",
        "/account/login",
        { username: username_input.value, password: await util.sha256(password_input.value) },
        {}, false, "auth");

    if (!result || result.error) {
        element.get<HTMLInputElement>("input#username").classList.add("error");
        element.get<HTMLInputElement>("input#password").classList.add("error");
        return;
    }

    jwt.set(result.payload!.token);

    if (delirium_state === undefined) {
        window.location.href = "/home";
        return;
    }

    const code_result = await util.make_web_request<{ code: string }>("POST", "/account/auth/code", undefined, undefined, false);
    const code = code_result && !code_result.error ? code_result.payload?.code : undefined;

    if (!code) {
        element.get<HTMLInputElement>("input#username").classList.add("error");
        element.get<HTMLInputElement>("input#password").classList.add("error");
        return;
    }

    element.get<HTMLAnchorElement>("delirium-return-link").href = `delirium://auth?code=${encodeURIComponent(code)}&state=${encodeURIComponent(delirium_state)}`;
    element.get<HTMLElement>("login-form").hidden = true;
    element.get<HTMLElement>("delirium-return").hidden = false;
}

function remove_error(event: Event) {
    (event.target as HTMLInputElement).classList.remove("error")
}

element.link("input#username", { input: remove_error });
element.link("input#password", { input: remove_error });
element.link("button#submit", { click: submit_callback });