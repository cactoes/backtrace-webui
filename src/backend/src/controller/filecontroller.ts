import { get_pfp, resolve_web_file } from "@backend/manager/data_manager";
import { response_builder } from "@backend/response_builder";
import { BunRouter } from "@backend/server";
import AbstractController from "./abstract_controller";
import { make_remote_request_raw } from "@backend/manager/proxy_manager";

export default class FileController implements AbstractController {
    constructor() {}

    private async pfp(req: Bun.BunRequest<"/pfp/:uuid">) {
        const result = await make_remote_request_raw("GET", "backtrace-network", `/account/pfp/${parseInt(req.params.uuid)}`);

        if (!result)
            return new response_builder(500)
                .set_message("error: remote server unreachable");

        return result;
    }

    private async file(req: Bun.BunRequest<"/:fullname">) {
        const file_data = await resolve_web_file(req.params.fullname);

        if (!file_data)
            return new Response("file not found or filetype not supported", { status: 404 });

        return new Response(file_data[0] as BodyInit, { headers: { ...file_data[1] } });
    }

    public create_router(subdomain?: string): BunRouter {
        const router = new BunRouter(subdomain);
        router.get("/:fullname", this.file.bind(this));
        router.get("/pfp/:uuid", this.pfp.bind(this));
        return router;
    }
};