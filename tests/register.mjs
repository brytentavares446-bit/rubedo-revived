// Point "@minecraft/server" and "@minecraft/server-ui" at the test mocks.
import { register } from "node:module";
register("./resolve-mocks.mjs", import.meta.url);
