import { type ConfigEnv, mergeConfig } from "vite";
import baseConfig from "./vite.config.ts";

export default (env: ConfigEnv) => mergeConfig(baseConfig(env), { define: { __URR_MICROSOFT_STORE_BUILD__: "true" } });
