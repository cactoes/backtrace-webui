export const IS_PROD = process.env.IS_PRODUCTION === "true";
export const BASE_DOMAIN = IS_PROD ? "cactoes.xyz" : "localtest.me";

export function is_allowed_origin(origin: string) {
    try {
        const url = new URL(origin);

        return url.hostname === BASE_DOMAIN || url.hostname.endsWith(`.${BASE_DOMAIN}`);
    } catch {
        return false;
    }
}

export function with_cors(response: Response, origin: string = `https://${BASE_DOMAIN}`): Response {
    const headers = new Headers(response.headers);

    if (origin && is_allowed_origin(origin)) {
        headers.set("Access-Control-Allow-Origin", origin);
        headers.set("Access-Control-Allow-Credentials", "true");
        headers.set("Vary", "Origin");
    }

    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

export function preflight_response(req: Request): Response {
    const origin = req.headers.get("origin") || "";
    const headers = new Headers();

    if (is_allowed_origin(origin)) {
        headers.set("Access-Control-Allow-Origin", origin);
        headers.set("Access-Control-Allow-Credentials", "true");
    }

    headers.set("Vary", "Origin");
    headers.set("Access-Control-Allow-Methods", "GET, POST, PUT, PATCH, DELETE, OPTIONS");
    headers.set(
        "Access-Control-Allow-Headers",
        req.headers.get("access-control-request-headers") || "Content-Type, Authorization"
    );
    headers.set("Access-Control-Max-Age", "86400");

    return new Response(null, { status: 204, headers });
}