import { createHash } from "node:crypto";
import { readFileSync, readdirSync, writeFileSync } from "node:fs";
import { fileURLToPath } from "node:url";
import { join } from "node:path";
import { parseArgs } from "node:util";

const root = fileURLToPath(new URL("../profiles/", import.meta.url));
const { values } = parseArgs({ options: {
  check: { type: "boolean" }, help: { type: "boolean", short: "h" },
  version: { type: "boolean", short: "V" }
} });
if (values.help || values.version) {
  const { version } = JSON.parse(readFileSync(new URL("../package.json", import.meta.url)));
  console.log("OBD2Joy catalog " + version);
  if (values.help) console.log("npm run catalog [-- --check]\nGenerate profiles/index.json. Use --check to verify without writing.");
  process.exit(0);
}

const profiles = [];
for (const brand of readdirSync(root, { withFileTypes: true })) {
  if (!brand.isDirectory() || brand.name === "schema") continue;
  for (const file of readdirSync(join(root, brand.name))) {
    if (!file.endsWith(".json")) continue;
    const path = brand.name + "/" + file;
    const body = readFileSync(join(root, path), "utf8").replaceAll("\r\n", "\n");
    const { id, schema_version, min_app_version } = JSON.parse(body);
    if (!/^[a-z0-9_]+\/[a-z0-9_]+$/.test(id) || path !== id + ".json" ||
        !Number.isInteger(schema_version) || !min_app_version) {
      throw new Error("Check profile ID, path and versions in " + path);
    }
    profiles.push({ id, path, schema_version, min_app_version,
      sha256: createHash("sha256").update(body).digest("hex") });
  }
}
if (!profiles.length) throw new Error("No profiles found");
profiles.sort((a, b) => a.id < b.id ? -1 : a.id > b.id ? 1 : 0);
const contents = JSON.stringify({ manifest_version: 1, profiles }, null, 2) + "\n";
const index = join(root, "index.json");
if (values.check) {
  if (readFileSync(index, "utf8").replaceAll("\r\n", "\n") !== contents) {
    throw new Error("profiles/index.json does not match the vehicle files. Maintainers: run npm run catalog and commit it. In a pull request with a car, leave this file unchanged and ignore this message.");
  }
} else {
  writeFileSync(index, contents);
}
console.log(profiles.length + " profiles indexed.");
