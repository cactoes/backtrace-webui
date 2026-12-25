//==========================================
/// @file       account.ts
/// @brief      account based functions
//==========================================

import * as jose from "jose";
import { randomBytes } from "node:crypto";
import { get_file_with_lock, save_file_and_unlock } from "./data_manager";
import { sha256 } from "@backend/hash";
import { make_remote_request } from "./proxy_manager";

const AUTH_CODE_TTL = 2 * 60 * 1000;
const auth_codes = new Map<string, { user_uuid: number, expires_at: number }>();

export enum permissions_t {
    ANIME_LISTS = 1 << 0,
    PASSWORD_MANAGER = 1 << 1,
    STREAMING = 1 << 2,
    SERVICE_LIST = 1 << 3,
    EGG_INC_TOOL = 1 << 4,
};

export class JWTManager {
    private secret: Uint8Array | undefined = undefined;

    private static instance: JWTManager = new JWTManager();

    public static get_instance(): JWTManager {
        return this.instance;
    }
    
    public get_secret() {
        return this.secret;
    }

    public set_secret(secret: string) {
        this.secret = new TextEncoder().encode(secret);
    }

    public async check_token(token: string | null | undefined): Promise<boolean> {
        if (this.secret == undefined || this.secret == null)
            return false;

        if (!token)
            return false;
        
        try {
            await jose.jwtVerify(token, this.secret);
            return true;
        } catch (_) {
            return false;
        }
    }

    public async get_payload<T>(token: string | null | undefined): Promise<T | undefined> {
        if (this.secret == undefined || this.secret == null)
            return undefined;

        if (!token)
            return undefined;

        try {
            const { payload } = await jose.jwtVerify<T>(token, this.secret);
            return payload;
        } catch (_) {
            return undefined;
        }
    }

    public async create_token(user: user_t, ttl: number): Promise<string> {
        if (this.secret == undefined || this.secret == null)
            return "";

        const iat = Math.floor(Date.now() / 1000);
        const exp = iat + ttl; // Use the provided TTL
      
        return await new jose.SignJWT({ uuid: user.uuid })
                                .setProtectedHeader({ alg: "HS256" })
                                .setIssuedAt(iat)
                                .setExpirationTime(exp)
                                .sign(this.secret);
    }
};

export function get_next_uuid(users: user_t[]): number {
    return users[users.length - 1]!.uuid + 1
}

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

export async function get_user_from_token(token: string | null): Promise<user_t | undefined> {
    const payload = await JWTManager.get_instance().get_payload<{ uuid: number }>(token);
    if (!payload)
        return undefined;

    const [users, release] = await get_file_with_lock<user_t[]>("users"); release();

    return users.find(v => v.uuid == payload.uuid);
}

export async function get_user_from_uuid(uuid: number): Promise<user_t | undefined> {
    const [users, release] = await get_file_with_lock<user_t[]>("users"); release();

    return users.find(v => v.uuid == uuid);
}

function clean_expired_auth_codes() {
    const now = Date.now();

    for (const [ code, entry ] of auth_codes) {
        if (entry.expires_at <= now)
            auth_codes.delete(code);
    }
}

export function create_auth_code(user_uuid: number): string {
    clean_expired_auth_codes();

    const code = randomBytes(32).toString("base64url");
    auth_codes.set(code, { user_uuid, expires_at: Date.now() + AUTH_CODE_TTL });

    return code;
}

export async function exchange_auth_code(code: string, ttl: number): Promise<string | undefined> {
    clean_expired_auth_codes();

    const entry = auth_codes.get(code);
    if (!entry)
        return undefined;

    auth_codes.delete(code);

    const user = await get_user_from_uuid(entry.user_uuid);
    if (!user)
        return undefined;

    return await JWTManager.get_instance().create_token(user, ttl);
}

export async function login_user(username: string, password: string, ttl: number): Promise<string | undefined> {
    const [ users, release ] = await get_file_with_lock<user_t[]>("users"); release();

    const user = users.find(v => v.username == username);

    if (!user || user.password != sha256(password + "salt"))
        return undefined;

    return await JWTManager.get_instance().create_token(user, ttl);
}

export async function register_user(username: string, password: string, key: string, ttl: number): Promise<string | undefined> {
    const [ users, release_users ] = await get_file_with_lock<user_t[]>("users");
    if (users.find(v => v.username == username)) {
        release_users();
        return undefined;
    }

    const [ keys, release_keys ] = await get_file_with_lock<key_t[]>("keys");

    const found_key = keys.find(k => k.key == key && k.used_by == -1);
    if (!found_key) {
        release_users();
        release_keys();
        return undefined;
    }
    
    const yuno_instance = await make_remote_request<{ message: string, success: boolean, data: { instance: string } }>("GET", "yuno", "/instance/create");
    
    if (!yuno_instance || !yuno_instance.success) {
        release_users();
        release_keys();
        return undefined;
    }

    const user = {
        permissions: permissions_t.ANIME_LISTS,
        uuid: get_next_uuid(users),
        username: username,
        password: sha256(password + "salt"),
        created_at: Date.now(),
        servers: [
            {
                "server": "yuno",
                "id": yuno_instance.data!.instance
            }
        ]
    };

    users.push(user);
    found_key.used_by = user.uuid;

    save_file_and_unlock("users", release_users, users);
    save_file_and_unlock("keys", release_keys, keys);

    return await JWTManager.get_instance().create_token(user, ttl);
}

export async function save_user(user: user_t): Promise<boolean> {
    const [ users, release_users ] = await get_file_with_lock<user_t[]>("users");

    const target_user = users.find(v => v.uuid == user.uuid);
    if (!target_user) {
        release_users();
        return false;
    }

    if (user.company)
        target_user.company = `${user.company}`;

    if (user.location)
        target_user.location = `${user.location}`;

    if (user.website)
        target_user.website = `${user.website}`;

    if (user.description)
        target_user.description = `${user.description}`;

    if (user.links)
        target_user.links = user.links;

    save_file_and_unlock("users", release_users, users);

    return true;
}