export const ALLOWED_ORIGINS = ["https://app.cactoes.xyz", "https://cactoes.xyz", process.env.IS_PRODUCTION !== "true" ? "http://localhost:8080" : undefined].filter((v): v is string => !!v);

export function with_cors(response: Response, origin: string = ALLOWED_ORIGINS[0]): Response {
    const headers = new Headers(response.headers);
    headers.set("Access-Control-Allow-Origin", ALLOWED_ORIGINS.includes(origin) ? origin : ALLOWED_ORIGINS[0]);
    headers.set("Access-Control-Allow-Credentials", "true");
    if (!headers.has("Vary"))
        headers.set("Vary", "Origin");

    return new Response(response.body, {
        status: response.status,
        statusText: response.statusText,
        headers
    });
}

export function preflight_response(): Response {
    const headers = new Headers({
        "Access-Control-Allow-Origin": ALLOWED_ORIGINS[0],
        "Access-Control-Allow-Credentials": "true",
        "Vary": "Origin",
        "Access-Control-Allow-Methods": "GET, POST, PUT, PATCH, DELETE, OPTIONS",
        "Access-Control-Allow-Headers": "Content-Type, Authorization",
        "Access-Control-Max-Age": "86400"
    });
    return new Response(null, { status: 204, headers });
}
