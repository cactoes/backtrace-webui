import { resolve_web_file } from "@backend/manager/data_manager";
import { CachedStore, matches_etag } from "@backend/cache";
import { response_builder } from "@backend/response_builder";
import { BunRouter } from "@backend/server";
import AbstractController from "./abstract_controller";
import { make_remote_request_raw } from "@backend/manager/proxy_manager";

const PFP_CACHE_TTL_MS = 60_000;
const PFP_CACHE_MAX_BYTES = 16 * 1024 * 1024;

interface pfp_response_t {
    status: number;
    content_type: string;
    bytes: Uint8Array;
}

const pfp_cache = new CachedStore<pfp_response_t>(256, PFP_CACHE_MAX_BYTES);

export function invalidate_pfp_cache(): void {
    pfp_cache.clear();
}

export default class FileController implements AbstractController {
    constructor() {}

    private async pfp(req: Bun.BunRequest<"/pfp/:uuid">) {
        const uuid = parseInt(req.params.uuid);
        const cache_key = `pfp:${uuid}`;

        const build_response = (status: number, content_type: string, bytes: Uint8Array) =>
            new Response(bytes as BodyInit, {
                status,
                headers: {
                    "Content-Type": content_type,
                    "Cache-Control": "public, max-age=60",
                },
            });

        const cached = pfp_cache.get(cache_key);
        if (cached)
            return build_response(cached.status, cached.content_type, cached.bytes);

        const response = await make_remote_request_raw("GET", "backtrace-network", `/account/pfp/${uuid}`);

        if (!response)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        const bytes = new Uint8Array(await response.arrayBuffer());
        const content_type = response.headers.get("content-type") ?? "application/octet-stream";

        if (response.ok)
            pfp_cache.set(cache_key, { status: response.status, content_type, bytes }, PFP_CACHE_TTL_MS, bytes.byteLength);

        return build_response(response.status, content_type, bytes);
    }

    private async file(req: Bun.BunRequest<"/:fullname">) {
        const file_data = await resolve_web_file(req.params.fullname);

        if (!file_data)
            return new Response("file not found or filetype not supported", { status: 404 });

        const [ file, meta ] = file_data;

        if (matches_etag(req.headers.get("if-none-match"), meta["ETag"]))
            return new Response(null, {
                status: 304,
                headers: { "ETag": meta["ETag"], "Cache-Control": meta["Cache-Control"] }
            });

        return new Response(file as BodyInit, { headers: { ...meta } });
    }

    public create_router(subdomain?: string): BunRouter {
        const router = new BunRouter(subdomain);
        router.get("/:fullname", this.file.bind(this));
        router.get("/pfp/:uuid", this.pfp.bind(this));
        return router;
    }
};