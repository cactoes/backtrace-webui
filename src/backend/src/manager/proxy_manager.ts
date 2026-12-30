//==========================================
/// @file       proxy.ts
/// @brief      remote server functions
//==========================================

import { get_file_with_lock } from "./data_manager";

export async function get_all_server_details() {
    const [ servers, release ] = await get_file_with_lock<{ [key: string]: server_t }>("servers"); release();
    return servers;
}

export async function get_server_details(id: string): Promise<server_t | undefined> {
    const [ servers, release ] = await get_file_with_lock("servers"); release();
    return (servers as server_list_t)[id];
}

export type http_method_t = "GET" | "POST" | "PATCH" | "PUT" | "DELETE";

export async function make_remote_request<T>(type: http_method_t, server_id: string, endpoint: string, data?: Object | Array<any>, headers?: { [key: string]: string }): Promise<MakeFieldsOptional<T> | undefined> {
    const details = await get_server_details(server_id);

    if (!details)
        return undefined;

    try {
        const result = await fetch(`${details.server}${endpoint}`, {
            method: type,
            headers: {
                "Accept": "application/json",
                ...(type != "GET" && { "Content-Type": "application/json" }),
                ...headers
            },
            signal: AbortSignal.timeout(9000),
            ...(type != "GET" && { body: JSON.stringify(data) })
        });

        return await result.json() as MakeFieldsOptional<T>;
    } catch (_) {
        return undefined;
    }
}

export async function make_remote_request_raw<T>(type: http_method_t, server_id: string, endpoint: string, data?: Object | Array<any>, headers?: { [key: string]: string }): Promise<Response | undefined> {
    const details = await get_server_details(server_id);

    if (!details)
        return undefined;

    try {
        const result = await fetch(`${details.server}${endpoint}`, {
            method: type,
            headers: {
                "Accept": "application/json",
                ...(type != "GET" && { "Content-Type": "application/json" }),
                ...headers
            },
            signal: AbortSignal.timeout(3000),
            ...(type != "GET" && { body: JSON.stringify(data) })
        });

        return result as Response;
    } catch (_) {
        return undefined;
    }
}

export async function make_remote_request_formdata<T>(type: http_method_t, server_id: string, endpoint: string, data: any, headers?: { [key: string]: string }): Promise<Response | undefined> {
    const details = await get_server_details(server_id);

    if (!details)
        return undefined;

    try {
        const result = await fetch(`${details.server}${endpoint}`, {
            method: type,
            headers: {
                ...headers
            },
            signal: AbortSignal.timeout(3000),
            body: data
        });

        return result as Response;
    } catch (_) {
        return undefined;
    }
}

export async function probe_remote(server_id: string): Promise<[boolean, string]> {
    const data = await make_remote_request<{ message: string, data?: { version: string }, payload?: { version: string } }>("GET", server_id, "/");

    let version = "";
    if (data && data.data)
        version == data.data.version;
    else if (data && data.payload)
        version == data.payload.version;

    return [
        data != undefined &&
        data.message != undefined &&
        data.message === "Online",
        version
    ];
}