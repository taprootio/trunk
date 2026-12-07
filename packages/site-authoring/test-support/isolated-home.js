// Preloaded by `npm test` so no test reads or writes the real home. A verb
// whose caller injects no environment falls back to the process's HOME, which
// once let the developer's own credential store refuse every offline verb.
import { mkdtempSync, rmSync } from "node:fs";
import os from "node:os";
import path from "node:path";

const home = mkdtempSync(path.join(os.tmpdir(), "taproot-site-test-home-"));
process.env.HOME = home;
process.env.USERPROFILE = home;
process.env.XDG_CONFIG_HOME = path.join(home, ".config");
process.on("exit", () => rmSync(home, { recursive: true, force: true }));
