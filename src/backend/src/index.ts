#!/usr/bin/env bun
import BunServer from "./server";

import ApiController from "./controller/apicontroller";
import FileController from "./controller/filecontroller";
import WebController from "./controller/webcontroller";

// import { JWTManager } from "./manager/account_manager";
import PasswordController from "./controller/api_password_controller";
import AccountController from "./controller/account_controller";

const port: string = process.env.PORT!;
const use_certs: boolean = process.env.IS_PRODUCTION === "true";
const api = new BunServer(port, use_certs);

// JWTManager.get_instance().set_secret(process.env.JWT_SECRET!);

api.add_router("/", new WebController().create_router("*"));
api.add_router("/files", new FileController().create_router("*"));
api.add_router("/api", new ApiController().create_router("*"));
api.add_router("/api/password", new PasswordController().create_router("*"));
api.add_router("/account", new AccountController().create_router("auth"));

api.start(() => {
    console.log(`webserver/backtrace-webui is running on http://localhost:${port} / http://localtest.me:${port}`);
});