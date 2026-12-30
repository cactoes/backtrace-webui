//==========================================
/// @file       account.ts
/// @brief      account based functions
//==========================================

export enum permissions_t {
    ANIME_LISTS = 1 << 0,
    PASSWORD_MANAGER = 1 << 1,
    STREAMING = 1 << 2,
    SERVICE_LIST = 1 << 3,
    EGG_INC_TOOL = 1 << 4,
};

export function check_permissions(permissions: number, required: number | undefined): boolean {
    if (required === undefined)
        return false;

    return (permissions & required) == required;
}

export function get_token_from_cookie(cookie: string | null | undefined): string {
    if (!cookie)
        return "";

    for (const part of cookie.split(";")) {
        const pair = part.trim();

        if (pair.startsWith("token="))
            return pair.slice("token=".length);
    }

    return "";
}