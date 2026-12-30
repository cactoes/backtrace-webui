import { BunRouter, get_body } from "@backend/server";
import AbstractController from "./abstract_controller";
import { get_token_from_cookie, check_permissions, permissions_t } from "@backend/manager/account_manager";
import { make_remote_request, make_remote_request_formdata, make_remote_request_raw } from "@backend/manager/proxy_manager";
import { response_builder } from "@backend/response_builder";
import { BASE_DOMAIN, IS_PROD } from "@backend/cors";

export default class AccountController implements AbstractController {
    constructor() {}

    public static async account_me(cookie: string | undefined | null): Promise<Response | undefined> {
        if (!cookie)
            return undefined;

        return await make_remote_request_raw("GET", "backtrace-network", "/account/me",
            undefined, { cookie });
    }

    private static format_cookie(cookie: string | undefined | null): string | undefined | null {
        if (cookie) {
            if (IS_PROD && !/;\s*Secure\b/i.test(cookie))
                cookie += "; Secure";

            if (/;\s*Domain=/i.test(cookie)) {
                cookie = cookie.replace(
                    /;\s*Domain=[^;]+/i,
                    `; Domain=.${BASE_DOMAIN}`
                );
            } else {
                cookie += `; Domain=.${BASE_DOMAIN}`;
            }
        }

        return cookie;
    }

    private async account_upload_pfp(req: Bun.BunRequest<"/upload/pfp">) {
        const cookie = req.headers.get("cookie") ?? "";
        const result = await make_remote_request_formdata("POST", "backtrace-network", "/account/pfp",
            await req.formData(), { cookie });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        return new response_builder(result.status)
            .set_message(result_body.message ?? "")
            .set_payload(result_body.payload ?? false);
    }

    private async account_update(req: Bun.BunRequest<"/update">) {
        const cookie = req.headers.get("cookie") ?? "";
        const result = await make_remote_request_raw("POST", "backtrace-network", "/account/update",
            (await req.json()), { cookie });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        return new response_builder(result.status)
            .set_message(result_body.message ?? "")
            .set_payload(result_body.payload ?? false);
    }

    private async account_check_token(req: Bun.BunRequest<"/check/token">) {
        let cookie = req.headers.get("cookie");
        const result = await make_remote_request_raw("POST", "backtrace-network", "/auth/verify",
            { token: get_token_from_cookie(cookie) });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        return new response_builder(result.status)
            .set_message(result_body.message ?? "")
            .set_payload({ valid: result_body.payload ?? false });
    }

    private async account_check_permissions(req: Bun.BunRequest<"/check/permissions">) {
        const body = await get_body<{ permissions: number }>(req);

        const cookie = req.headers.get("cookie") ?? "";

        const result = await make_remote_request_raw("POST", "backtrace-network", "/auth/permissions/verify",
            { permissions: body.permissions || 0 }, { cookie });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        return new response_builder(result.status)
            .set_message(result_body.message ?? "")
            .set_payload({ has_permissions: result_body.payload ?? false });
    }

    private async account_public_me(req: Bun.BunRequest<"/public/me">) {
        const result = await AccountController.account_me(req.headers.get("cookie"));

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        return new response_builder(result.status)
            .set_message(result_body.message ?? "")
            .set_payload({ user: result_body.payload });
    }

    private async account_public_user(req: Bun.BunRequest<"/public/:uuid">) {
        const uuid = parseInt(req.params.uuid);
        if (Number.isNaN(uuid)) {
            return new response_builder(400)
                .set_message("error: uuid was invalid");
        }

        const result = await make_remote_request_raw("GET", "backtrace-network", `/account/${uuid}`);
        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json();
        const user = result_body.payload as user_t;

        const anime_counters = {
            0: 0,
            1: 0,
            2: 0,
            3: 0,
        };

        const manga_counters = {
            0: 0,
            1: 0,
            2: 0,
            3: 0,
        };

        if (check_permissions(user.permissions, permissions_t.ANIME_LISTS)) {
            const server_instace = user.servers.find(server => server.server == "yuno");
            if (server_instace) {
                const data = await make_remote_request<{ message: string, success: boolean, data: { anime: { state: anime_state }[], manga: { state: manga_state }[] } }>(
                    "POST", server_instace.server, "/instance/get", {
                        instance: server_instace.id,
                        keys: { anime: [ "state" ], manga: [ "state" ] }
                    }
                );

                if (data && data.success && data.data) {
                    data.data.anime.forEach(v => anime_counters[v.state]++);
                    data.data.manga.forEach(v => manga_counters[v.state]++);
                }
            }
        }

        user.links = user.links ? Object.fromEntries(Object.entries(user.links).filter(([k, v]) => v.display)) : {};

        return new response_builder()
            .set_message(result_body.message ?? "")
            .set_payload({ user: { ...user, anime_counters, manga_counters } });
    }


    private async account_login(req: Bun.BunRequest<"/login">) {
        const body = await get_body<{ username: string, password: string }>(req);

        const result = await make_remote_request_raw("POST", "backtrace-network", "/auth/login", {
            username: body.username || "", password: body.password || ""
        });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        let cookie = AccountController.format_cookie(result.headers.get("set-cookie")) ?? undefined;

        return new response_builder(result.status)
            .set_cookie(cookie)
            .set_message(result_body.message ?? "");
    }

    private async account_auth_code(req: Bun.BunRequest<"/auth/code">) {
        const cookie = req.headers.get("cookie") ?? "";

        const result = await make_remote_request_raw("POST", "backtrace-network", "/auth/code", undefined, { cookie });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        return new response_builder(result.status)
            .set_message(result_body.message ?? "")
            .set_payload({ code: result_body.payload ?? undefined });
    }

    private async account_auth_exchange(req: Bun.BunRequest<"/auth/exchange">) {
        const body = await get_body<{ code: string }>(req);
        const result = await make_remote_request_raw("POST", "backtrace-network", "/auth/exchange", { code: body.code ?? "" });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        let cookie = AccountController.format_cookie(result.headers.get("set-cookie")) ?? undefined;

        return new response_builder(result.status)
            .set_cookie(cookie)
            .set_message(result_body.message ?? "")
            .set_payload({ code: result_body.payload ?? undefined });
    }

    private async account_register(req: Bun.BunRequest<"/register">) {
        const body = await get_body<{ username: string, password: string, key: string }>(req);

        const result = await make_remote_request_raw("POST", "backtrace-network", "/account/register",
            { username: body.username || "", password: body.password || "", key: body.key || "" });

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const result_body = await result.json() as MakeFieldsOptional<{ message: string, error: boolean, payload: boolean }>;

        let cookie = AccountController.format_cookie(result.headers.get("set-cookie")) ?? undefined;

        return new response_builder(result.status)
            .set_cookie(cookie)
            .set_message(result_body.message ?? "")
            .set_payload(result_body.payload ?? false);
    }

    public create_router(subdomain?: string): BunRouter {
        const router = new BunRouter(subdomain);
        router.get("/public/:uuid", this.account_public_user.bind(this));
        router.post("/upload/pfp", this.account_upload_pfp.bind(this));
        router.post("/update", this.account_update.bind(this));
        router.post("/register", this.account_register.bind(this));
        router.post("/check/token", this.account_check_token.bind(this));
        router.post("/check/permissions", this.account_check_permissions.bind(this));
        router.get("/public/me", this.account_public_me.bind(this));
        router.post("/login", this.account_login.bind(this));
        router.post("/auth/code", this.account_auth_code.bind(this));
        router.post("/auth/exchange", this.account_auth_exchange.bind(this));
        return router;
    }
}