import { BunRouter, get_body } from "@backend/server";
import AbstractController from "./abstract_controller";
import { get_user_from_token, get_token_from_cookie, save_user, JWTManager, check_permissions, get_user_from_uuid, permissions_t, login_user, create_auth_code, exchange_auth_code, register_user } from "@backend/manager/account_manager";
import { save_pfp } from "@backend/manager/data_manager";
import { make_remote_request } from "@backend/manager/proxy_manager";
import { response_builder } from "@backend/response_builder";
import type { File } from "buffer";
import { BASE_DOMAIN, IS_PROD } from "@backend/cors";

const AUTH_CODE_DEFAULT_TTL: number = 24 * 60 * 60; // 1 day
const AUTH_CODE_APP_TTL: number = 7 * 24 * 60 * 60; // 1 week

export default class AccountController implements AbstractController {
    constructor() {}

    private async account_upload_pfp(req: Bun.BunRequest<"/upload/pfp">) {
        const user = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!user) {
            return new response_builder(400)
                .set_message("error: token was invalid");
        }

        const data = await req.formData();
        const image_file = data.get("image") as File | null;
        if (!image_file)
            return new response_builder(400)
                .set_message("error: no image given");

        if (!(await save_pfp(user.uuid, image_file)))
            return new response_builder(400)
                .set_message("error: the image was invalid");

        return new response_builder();
    }

    private async account_update(req: Bun.BunRequest<"/update">) {
        const user = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!user) {
            return new response_builder(400)
                .set_message("error: token was invalid");
        }

        const body = await get_body<{ company: string, location: string, website: string, description: string, links: { egg_inc: { value: string, display: boolean } } }>(req);
        if (body.company)
            user.company = body.company;
        if (body.location)
            user.location = body.location;
        if (body.website)
            user.website = body.website;
        if (body.description)
            user.description = body.description;

        if (body.links) {
            if (!user.links)
                user.links = {};

            if (body.links.egg_inc) {
                user.links["egg_inc"] = {
                    value: body.links.egg_inc.value,
                    display: body.links.egg_inc.display
                };
            }
        }

        if (!(await save_user(user))) {
            return new response_builder(500)
                .set_message("error: failed to save user");
        }

        return new response_builder();
    }

    private async account_check_token(req: Bun.BunRequest<"/check/token">) {
        const body = await get_body<{ token: string }>(req);

        const jwt_manager = JWTManager.get_instance();

        return new response_builder()
            .set_payload({ valid: await jwt_manager.check_token(body.token!) });
    }

    private async account_check_permissions(req: Bun.BunRequest<"/check/permissions">) {
        const body = await get_body<{ permissions: number }>(req);
        const result = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!result) {
            return new response_builder(400)
                .set_message("error: token was invalid");
        }

        return new response_builder()
            .set_payload({ has_permissions: check_permissions(result.permissions, body.permissions || 0) });
    }

    private async account_public_me(req: Bun.BunRequest<"/public/me">) {
        const result = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!result) {
            return new response_builder(400)
                .set_message("error: token was invalid");
        }

        if (result.description && result.description.length > 255) {
            return new response_builder(400)
                .set_message("error: description too long");
        }

        return new response_builder()
            .set_payload({ user: {
                username: result.username,
                uuid: result.uuid,
                permissions: result.permissions,
                created_at: result.created_at,
                description: result.description,
                website: result.website,
                location: result.location,
                company: result.company,
                links: result.links
             } });
    }

    private async account_public_user(req: Bun.BunRequest<"/public/:uuid">) {
        const uuid = parseInt(req.params.uuid);
        if (Number.isNaN(uuid)) {
            return new response_builder(400)
                .set_message("error: uuid was invalid");
        }

        const user = await get_user_from_uuid(uuid);
        if (!user) {
            return new response_builder(400)
                .set_message("error: user not found");
        }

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

        const links = user.links ? Object.fromEntries(Object.entries(user.links).filter(([k, v]) => v.display)) : {};

        return new response_builder()
            .set_payload({ user: {
                username: user.username,
                uuid: user.uuid,
                permissions: user.permissions,
                created_at: user.created_at,
                description: user.description,
                website: user.website,
                location: user.location,
                company: user.company,
                anime_counters, manga_counters,
                links
            } });
    }

    private async account_login(req: Bun.BunRequest<"/login">) {
        const body = await get_body<{ username: string, password: string }>(req);
        const token = await login_user(body.username || "", body.password || "", AUTH_CODE_DEFAULT_TTL);

        if (!token) {
            return new response_builder(400)
                .set_message("error: username or password are invalid");
        }

        const cookie = [ `token=${token}`, "HttpOnly", "Path=/", "SameSite=Lax", `Domain=.${BASE_DOMAIN}`, `Max-Age=${AUTH_CODE_DEFAULT_TTL}`, ...(IS_PROD ? ["Secure"] : [])].join("; ");
        return new response_builder()
            .set_cookie(cookie)
            .set_payload({ token });
    }

    private async account_auth_code(req: Bun.BunRequest<"/auth/code">) {
        const user = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!user) {
            return new response_builder(401)
                .set_message("error: token was invalid");
        }

        return new response_builder()
            .set_payload({ code: create_auth_code(user.uuid) });
    }

    private async account_auth_exchange(req: Bun.BunRequest<"/auth/exchange">) {
        const body = await get_body<{ code: string }>(req).catch(() => undefined);
        const token = body?.code ? await exchange_auth_code(body.code, AUTH_CODE_APP_TTL) : undefined;

        if (!token) {
            return new response_builder(400)
                .set_message("error: code was invalid");
        }

        return new response_builder()
            .set_cookie(`token=${token}; HttpOnly; Secure; SameSite=Lax; Domain=".cactoes.xyz"; Path=/; Max-Age=${AUTH_CODE_APP_TTL}`)
            .set_payload({ token });
    }

    private async account_register(req: Bun.BunRequest<"/register">) {
        const body = await get_body<{ username: string, password: string, key: string }>(req);
        const token = await register_user(body.username || "", body.password || "", body.key || "", AUTH_CODE_DEFAULT_TTL);

        if (!token) {
            return new response_builder(400)
                .set_message("error: username, password or key are invalid");
        }

        return new response_builder()
            .set_payload({ token });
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