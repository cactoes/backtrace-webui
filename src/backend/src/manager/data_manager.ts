//==========================================
/// @file       data.ts
/// @brief      file manager (thread safe)
//==========================================

import type { File } from "buffer";
import * as fs from "node:fs/promises";
import * as path from "path";
import { Glob } from "bun";
import { CachedStore } from "@backend/cache";
import { Mutex } from "@backend/mutex";

const PFP_MAX_SIZE = 1 * 1024 * 1014; // 1mb
const mutex_map: { [key: string]: Mutex } = {};

const NO_EXPIRY = Number.POSITIVE_INFINITY;
const WEB_FILE_CACHE_MAX_BYTES = 32 * 1024 * 1024;

interface cached_json_t {
    mtime_ms: number;
    data: any;
}

interface web_file_meta_t {
    "Content-Type": string;
    "ETag": string;
    "Cache-Control": string;
}

interface cached_web_file_t {
    mtime_ms: number;
    size: number;
    bytes: Uint8Array;
    meta: web_file_meta_t;
}

const json_cache = new CachedStore<cached_json_t>(32);
const web_file_cache = new CachedStore<cached_web_file_t>(256, WEB_FILE_CACHE_MAX_BYTES);

function get_data_path() {
    const prefix = process.env.IS_PRODUCTION == "true" ? "prod" : "dev";
    return path.join(__dirname, `../../../../data/${prefix}`);
}

function resolve_path(filename: string, ext: string = "json"): string {
    return path.join(get_data_path(), `${filename}.${ext}`);
}

export function get_certs(): { cert: Bun.BunFile, key: Bun.BunFile } {
    return {
        cert: Bun.file(resolve_path("cert/cert", "pem")),
        key: Bun.file(resolve_path("cert/key", "pem")),
    };
}

export async function get_pfp(uuid: number): Promise<Bun.BunFile | undefined> {
    try {
        const glob = new Glob(get_data_path() + `/pfp/${uuid}.*`);
        const result = glob.scan();
        let filename: string | undefined = undefined;

        for await (const file of result) {
            filename = file;
            break;
        }

        if (!filename)
            return undefined;

        const file = Bun.file(filename);

        if (!(await file.exists()))
            return undefined;

        return file;
    } catch (err) {
        return undefined
    }
}

export async function save_pfp(uuid: number, file: File): Promise<boolean> {
    const ext = file.name.split(".").at(-1);
    if (!ext)
        return false;

    if (![ "png", "jpg", "jpeg" ].includes(ext.toLowerCase()))
        return false;

    if (file.size > PFP_MAX_SIZE)
        return false;

    try {
        await Bun.write(resolve_path(`pfp/${uuid}`, ext), file as any);
        return true;
    } catch (_) {
        return false
    }
}

/**
 * @brief               wrapper for reading files of the disk & parsing into json
 * @param filename      name of the file
 * @returns             promise to a json parsed file handle
 * @remarks             automatically determines what version of the file to use
 *                      ex: .dev.json or .prod.json
 */
export async function get_file_with_lock<T extends (Object | Array<any>)>(filename: string): Promise<[T, ReleaseFunction]> {
    if (mutex_map[filename] == undefined)
        mutex_map[filename] = new Mutex();

    const release = await mutex_map[filename].acquire();

    try {
        const file_path = resolve_path(filename);
        const stats = await fs.stat(file_path);
        const cached = json_cache.get(filename);

        if (cached && cached.mtime_ms === stats.mtimeMs)
            return [structuredClone(cached.data) as T, release];

        const data = await Bun.file(file_path).json() as T;
        json_cache.set(filename, { mtime_ms: stats.mtimeMs, data: structuredClone(data) }, NO_EXPIRY);
        return [data, release];
    } catch (err) {
        release();
        throw err;
    }
}

/**
 * @brief                       saves the data to a file & releases the write lock
 * @param filename              name of the file
 * @param release_function      mutex release function
 * @param data                  file contents to write
 * @remarks                     automatically determines what version of the file to use
 *                              ex: .dev.json or .prod.json
 */
export async function save_file_and_unlock<T extends (Object | Array<any>)>(filename: string, release_function: ReleaseFunction, data: T): Promise<void> {
    try {
        await Bun.file(resolve_path(filename)).write(JSON.stringify(data, null, 4));
    } finally {
        json_cache.delete(filename);
        release_function();
    }
}

export async function resolve_web_file(fullname: string): Promise<[Uint8Array, web_file_meta_t] | undefined> {
    const parts = fullname.split(".");
    const ext = parts.at(-1);
    const name = parts.slice(0, -1).join(".");

    let file_path: string;
    let content_type: string;
    let cache_control: string;

    switch(ext) {
        case "zip":
            file_path = path.join(get_data_path(), "downloads", `${name}.${ext}`);
            content_type = "application/zip";
            cache_control = "public, max-age=300";
            break;
        case "js":
            file_path = `../frontend/scripts/build/${name}.${ext}`;
            content_type = "text/javascript";
            cache_control = "public, max-age=300";
            break;
        case "css":
            file_path = `../frontend/styles/${name}.${ext}`;
            content_type = "text/css";
            cache_control = "public, max-age=300";
            break;
        case "png":
            file_path = `../frontend/media/${name}.${ext}`;
            content_type = "image/png";
            cache_control = "public, max-age=300";
            break;
        case "ico":
            file_path = `../frontend/media/${name}.${ext}`;
            content_type = "image/x-icon";
            cache_control = "public, max-age=300";
            break;
        case "jpg":
            file_path = `../frontend/media/${name}.${ext}`;
            content_type = "image/jpeg";
            cache_control = "public, max-age=300";
            break;
        case "html":
            file_path = `../frontend/html/${name}.${ext}`;
            content_type = "text/html";
            cache_control = "no-cache";
            break;
        default:
            return undefined;
    }

    let stats;
    try {
        stats = await fs.stat(file_path);
    } catch {
        return undefined;
    }

    const etag = `"${stats.size.toString(16)}-${Math.floor(stats.mtimeMs).toString(16)}"`;
    const cached = web_file_cache.get(fullname);

    if (cached && cached.mtime_ms === stats.mtimeMs && cached.size === stats.size)
        return [ cached.bytes, { ...cached.meta } ];

    const file_data = await Bun.file(file_path).bytes();
    const file_meta: web_file_meta_t = {
        "Content-Type": content_type,
        "ETag": etag,
        "Cache-Control": cache_control,
    };

    web_file_cache.set(
        fullname,
        { mtime_ms: stats.mtimeMs, size: stats.size, bytes: file_data, meta: file_meta },
        NO_EXPIRY,
        file_data.byteLength
    );

    return [ file_data, { ...file_meta } ];
}