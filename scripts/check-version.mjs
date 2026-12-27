// Check that every manifest has the version of the release tag. The updater reads tauri.conf.json,
// the app itself reports the version from Cargo.toml.
// Usage: node scripts/check-version.mjs [tag]   Default tag: GITHUB_REF_NAME
import { readFileSync } from "node:fs";

const root = new URL("../", import.meta.url);
const read = path => readFileSync(new URL(path, root), "utf8");
const tag = process.argv[2] ?? process.env.GITHUB_REF_NAME;
if (!tag) throw Error("Expected a release tag such as v1.2.3");

const versions = {
  "package.json": JSON.parse(read("package.json")).version,
  "src-tauri/tauri.conf.json": JSON.parse(read("src-tauri/tauri.conf.json")).version,
  "src-tauri/Cargo.toml": read("src-tauri/Cargo.toml").match(/^version = "(.+)"/m)?.[1],
};
const wrong = Object.entries(versions).filter(([, version]) => `v${version}` !== tag);
if (wrong.length) {
  throw Error(`Tag ${tag} differs from ${wrong.map(([file, version]) => `${file} (${version})`).join(", ")}`);
}
console.log(`All manifests match ${tag}.`);
