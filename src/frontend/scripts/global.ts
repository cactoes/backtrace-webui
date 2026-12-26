export const element = {
    get<T extends HTMLElement>(elementid: string) {
        return (document.getElementById(elementid) as T);
    },
    link<R extends HTMLElement, K extends keyof HTMLElementEventMap>(target: string, events: { [E in K]: (this: HTMLElement, e: HTMLElementEventMap[E]) => any } ): R {
        const target_element = element.get<R>(target);
    
        for (const event of Object.keys(events) as K[])
            target_element.addEventListener(event, events[event]);
    
        return target_element;
    },
    toggle_class(target: HTMLElement, _class: string, force?: boolean) {
        if (force) {
            target.classList.toggle(_class, force);
            return;
        }

        target.classList.contains(_class)
        ? target.classList.remove(_class)
        : target.classList.add(_class)
    },
    switch_class(target: HTMLElement, classes: [ string, string ]) {
        target.classList.contains(classes[0])
            ? (target.classList.remove(classes[0]), target.classList.add(classes[1]))
            : (target.classList.remove(classes[1]), target.classList.add(classes[0]))
    },
    query_loop<T extends HTMLElement>(query: string, func: (element: T) => void) {
        document.querySelectorAll(query).forEach(e => func(e as T));
    }
};

export const jwt = {
    get() {
        return window.localStorage.getItem("token") || "";
    },
    set(jwt: string) {
        window.localStorage.setItem("token", jwt);
    }
};

export const util = {
    make_interval(fn: () => void, ms: number): void {
        fn();
        setInterval(fn, ms);
    },
    async sha256(message: string): Promise<string> {
        const hashBuffer = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(message));
        return Array.from(new Uint8Array(hashBuffer))
            .map(b => b.toString(16).padStart(2, "0"))
            .join("");
    },
    async make_web_request_raw<R>(type: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", endpoint: string, data?: Object | Array<any>, headers?: { [key: string]: string }, subdomain?: string | undefined): Promise<R | undefined> {
        try {
            const base = `${location.protocol}//${subdomain ? `${subdomain}.` : ""}${location.host}`;
            const result = await fetch(`${base}${endpoint}`, {
                method: type,
                cache: "reload",
                credentials: "include",
                headers: {
                    "Accept": "application/json",
                    "Authorization": jwt.get(),
                    ...(type != "GET" && { "Content-Type": "application/json" }),
                    ...headers
                },
                ...(type != "GET" && { body: JSON.stringify(data) })
            });
    
            return result as R;
        } catch (_) {
            return undefined;            
        }
    },
    async make_web_request<R>(type: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", endpoint: string, data?: Object | Array<any>, headers?: { [key: string]: string }, can_redirect: boolean = true, subdomain?: string | undefined): Promise<{ message: string, error: boolean, payload?: R } | undefined> {
        try {
            const result = await util.make_web_request_raw<Response>(type, endpoint, data, headers, subdomain);

            if (can_redirect && (!result || result.status == 401)) {
                window.location.href = "/login";
                return undefined;
            }

            if (!result)
                return undefined;

            const response_data: { message: string, error: boolean, payload?: R } = await result.json();

            return response_data;
        } catch (_) {
            return undefined;
        }
    },
    async make_auth_call<R>(type: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", endpoint: string, data?: Object | Array<any>, headers?: { [key: string]: string }): Promise<{ message: string, error: boolean, payload?: R } | undefined> {
        try {
            const result = await util.make_web_request_raw<Response>(type, endpoint, data, headers, "auth");

            if (!result)
                return undefined;

            const response_data: { message: string, error: boolean, payload?: R } = await result.json();

            return response_data;
        } catch (_) {
            return undefined;
        }
    },
    async make_api_call<R>(type: "GET" | "POST" | "PATCH" | "PUT" | "DELETE", endpoint: string, data?: Object | Array<any>, headers?: { [key: string]: string }): Promise<{ message: string, error: boolean, payload?: R } | undefined> {
        try {
            const result = await util.make_web_request_raw<Response>(type, "/api" + endpoint, data, headers);

            if (!result)
                return undefined;

            const response_data: { message: string, error: boolean, payload?: R } = await result.json();

            return response_data;
        } catch (_) {
            return undefined;
        }
    },
    get_api_url() {
        return `${location.protocol}//${location.host}/api`;
    },
    start_canvas_render_loop(fn: (delta_time: number) => void) {
        let lastTime = Date.now();

        const render_function = () => {
            const currentTime = Date.now();
            const deltaTime = (currentTime - lastTime) / 1000;
            fn(deltaTime);
            lastTime = currentTime;
            window.requestAnimationFrame(render_function);
        }

        render_function();
    },
    async check_logged_in(): Promise<boolean> {
        const result = await util.make_auth_call<{ valid: boolean }>("POST", "/account/check/token", { token: jwt.get() });
        return result?.payload?.valid ?? false;
    },
    async set_version(): Promise<void> {
        const result = await util.make_api_call<{ ui: string, api: string, proxy: { yuno: string } }>("GET", "/version");
        element.get<HTMLDivElement>("ver").innerText = result!.payload!.ui;
    }
};

export const component = {
    async set_pfp() {
        const result = await util.make_auth_call<{ user: { username: string, uuid: number } }>("GET", "/account/public/me");
        element.get<HTMLImageElement>("i#pfp").src = `/files/pfp/${result!.payload!.user.uuid}`;
        element.link("i#pfp", {
            click: () => {
                router.to("/account");
            }
        });
    },
    async set_version() {
        util.make_api_call<{ ui: string, api: any, proxy: any }>("GET", "/version").then(result => {
            if (!result || !result.payload)
                return;

            element.get<HTMLDivElement>("ver").innerText = `v${result!.payload!.ui}`;
        });
    },
    async set_clock() {
        util.make_interval(() => {
            const fmt_time = (value: number): string => (value < 10 ? `0${value}` : `${value}`);

            const now = new Date();

            const [ hours, minutes, seconds ] = [
                fmt_time(now.getHours()),
                fmt_time(now.getMinutes()),
                fmt_time(now.getSeconds())
            ];

            document.getElementById("time")!.innerText =
                `${hours} : ${minutes} : ${seconds}`;
        }, 1000);
    }
};

export const router = {
    to(loc: string) {
        window.location.href = loc;
    }
};