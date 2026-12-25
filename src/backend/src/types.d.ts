//==========================================
/// @file       types.d.ts
/// @brief      contains all types for all files
//==========================================

type MakeFieldsOptional<T> = {
    [K in keyof T]?: T[K] | undefined;
};

interface config_file_t {
    version: {
        ui: string;
        api: string;
    }
}

type ReleaseFunction = () => void;

interface link_t {
    value: string;
    display: boolean;
}

interface user_t {
    permissions: number;
    uuid: number;
    username: string;
    password: string;
    description?: string;
    website?: string;
    location?: string;
    company?: string;
    created_at: number;
    servers: { server: string, id: string }[];
    links?: {
        egg_inc?: link_t;
    }
};

interface key_t {
    key: string
    used_by: number
}

interface server_t {
    server: string;
    config: {
        permission: string;
        routes: {
            "path-in": string;
            "path-out": string;
            method: http_method_t;
            "method-out"?: http_method_t | undefined;
            "data-out": string;
            body?: object | undefined;

        }[];
    };
};

type server_list_t = { [key: string]: server_t };

interface video_meta_entry_t {
    episodes: {
        name: string,
        hash: string
    }[]
};

type anime_state = 0 | 1 | 2 | 3
type manga_state = 0 | 1 | 2 | 3