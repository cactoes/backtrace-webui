import { get_user_from_token, check_permissions, permissions_t, get_token_from_cookie } from "@backend/manager/account_manager";
import { get_file_with_lock } from "@backend/manager/data_manager";
import { get_all_server_details, probe_remote, make_remote_request, get_server_details, make_remote_request_raw } from "@backend/manager/proxy_manager";
import { response_builder } from "@backend/response_builder";
import { BunRouter, get_body } from "@backend/server";
import AbstractController from "./abstract_controller";

export default class ApiController implements AbstractController {
    constructor() {}

    private async fallback(req: Bun.BunRequest<"/*">) {
        const url = new URL(req.url);
        const target = url.pathname.replace("/api", "");
        const server_target = target.split("/")[1];
        const route_target = "/" + target.split("/").slice(2).join("/");

        const server_details = await get_server_details(server_target);
        if (!server_details)
            return new response_builder(400)
                .set_message("endpoint not found or invalid method")
                .set_payload({ method: req.method, url: req.url });

        const route_info = server_details.config.routes.find(route => route["path-in"] == route_target && route.method == req.method);
        if (!route_info)
            return new response_builder(400)
                .set_message("endpoint not found or invalid method")
                .set_payload({ method: req.method, url: req.url });

        const user = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!user) {
            return new response_builder(401)
                .set_message("error: token was invalid");
        }

        if (!check_permissions(user.permissions, permissions_t[server_details.config.permission as keyof typeof permissions_t])) {
            return new response_builder(401)
                .set_message("error: unauthorized");
        }

        let formatted_out_path = route_info["path-out"]
            .split("/")
            .map(part => {
                if (!part.startsWith(":"))
                    return part;

                return part
                    .slice(1)
                    .split(".")
                    .reduce<any>((value, key) => value?.[key], user);
            })
            .join("/");

        let body: any;

        try {
            body = await get_body(req);
        } catch {}

        const reslove_body_value = (value: any): any => {
            if (typeof value === "string") {
                if (value === ":serverid")
                    return user.servers.find(server => server.server === server_target)?.id;

                if (value.startsWith(":body."))
                    return body?.[value.slice(6)];

                return value;
            }

            if (Array.isArray(value))
                return value.map(reslove_body_value);

            if (value && typeof value === "object")
                return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, reslove_body_value(v)]));

            return value;
        };

        const body_parsed = reslove_body_value(route_info.body ?? {});

        const method_out = route_info["method-out"] || route_info.method;
        const remote_data = await make_remote_request<any>(method_out, server_target, formatted_out_path, method_out == "GET" ? undefined : body_parsed);
        if (!remote_data || remote_data.error || (remote_data.success !== undefined && remote_data.success !== true))
            return new response_builder(500)
                .set_message("error: remote server not found or unreachable: " + remote_data?.message);

        if (route_info["data-out"] == "")
            return new response_builder()
                .set_payload(remote_data);

        const data_out = remote_data[route_info["data-out"]];
        if (data_out == undefined)
            return new response_builder(500)
                .set_message("error: remote server returned invalid data");

        return new response_builder()
            .set_payload(data_out);
    }

    private async services_list(req: Bun.BunRequest<"/services/list">) {
        const result = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        
        if (result == undefined) {
            return new response_builder(401)
                .set_message("error: token was invalid");
        }

        const details = await get_all_server_details();

        const result_servers: [string, [boolean, string]][] = [];

        for (const server_id of Object.keys(details))
            result_servers.push([server_id, await probe_remote(server_id)]);

        return new response_builder()
            .set_payload(result_servers);
    }

    private async version(_: Bun.BunRequest<"/version">) {
        const proxy_servers = await get_all_server_details();

        const results: { [k: string]: string } = {};

        for (const server_name of Object.keys(proxy_servers)) {
            const result = await make_remote_request<{ message: string, success: boolean, data: { version: string } }>("GET", server_name, "/");
            results[server_name] = result?.data?.version || "0.0.0";
        }

        const [ file, release ] = await get_file_with_lock<config_file_t>("config");
        release();

        return new response_builder()
            .set_payload({
                ui: file.version.ui,
                api: file.version.api,
                proxy: results
            });
    }

    private async all_shows(req: Bun.BunRequest<"/shows">) {
        const result = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!result) {
            return new response_builder(401)
                .set_message("error: token was invalid");
        }

        if (!check_permissions(result.permissions, permissions_t.ANIME_LISTS)) {
            return new response_builder(401)
                .set_message("error: unauthorized");
        }

        const data = await make_remote_request<{ message: string, success: boolean, data: { [key: string]: video_meta_entry_t } }>("GET", "toga", "/meta");
        
        if (!data) {
            return new response_builder(500)
                .set_message("error: remote server not found or unreachable");
        }

        return new response_builder()
            .set_payload(data.data!);
    }

    private async video(req: Bun.BunRequest<"/video/*">) {
        const result = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!result) {
            return new response_builder(401)
                .set_message("error: token was invalid");
        }

        if (!check_permissions(result.permissions, permissions_t.STREAMING)) {
            return new response_builder(401)
                .set_message("error: unauthorized");
        }

        const target_file_name = (new URL(req.url).pathname.slice("/api/video".length));

        const details = await get_server_details("toga");
        
        if (!details)
            return new response_builder(400)
                .set_message("error: -");
    
        const range = req.headers.get("range");
        const data = await fetch(`${details.server}/video${target_file_name}`, {
            method: "GET",
            headers: {
                ...(range && { "Range": range }),
                "Accept": "video/mp4"
            }
        });

        const outHeaders = data!.headers;
        outHeaders.set("Cache-Control", "private, no-store");
        outHeaders.set("Pragma", "no-cache");

        return new Response(data!.body, {
            status: data!.status,
            headers: outHeaders
        });
    }

    private async subs(req: Bun.BunRequest<"/subs/*">) {
        const result = await get_user_from_token(get_token_from_cookie(req.headers.get("cookie")));
        if (!result) {
            return new response_builder(401)
                .set_message("error: token was invalid");
        }

        if (!check_permissions(result.permissions, permissions_t.STREAMING)) {
            return new response_builder(401)
                .set_message("error: unauthorized");
        }

        const url = new URL(req.url);
        const target_file_name = (url.pathname.slice("/api/subs".length));
        const data = await make_remote_request_raw<Response>("GET", "toga", "/subs" + target_file_name);
        
        return new Response(data!.body, {
            status: data!.status,
            headers: data!.headers
        });
    }

    public create_router(subdomain?: string): BunRouter {
        const router = new BunRouter(subdomain);
        router.get("/*", this.fallback.bind(this));
        router.post("/*", this.fallback.bind(this));
        router.delete("/*", this.fallback.bind(this));
        router.get("/services/list", this.services_list.bind(this));

        router.get("/version", this.version.bind(this));
        router.get("/video/*", this.video.bind(this));
        router.get("/subs/*", this.subs.bind(this));
        router.get("/shows", this.all_shows.bind(this));
        return router;
    }
};