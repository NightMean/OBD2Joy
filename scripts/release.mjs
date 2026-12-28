// Check the files of a release: every installer is there, each update signature is valid for this
// version, and latest.json tells the installed apps where to find them.
import { createHash, createPublicKey, verify } from "node:crypto";
import { existsSync, readFileSync, readdirSync, writeFileSync } from "node:fs";
import { join } from "node:path";
import { parseArgs } from "node:util";

const read = path => readFileSync(new URL("../" + path, import.meta.url), "utf8");
const config = JSON.parse(read("src-tauri/tauri.conf.json"));
const { values, positionals } = parseArgs({ allowPositionals: true, options: {
  write: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "V" }
} });
if (values.version) { console.log("OBD2Joy release check " + config.version); process.exit(0); }
if (values.help || positionals.length !== 2) {
  console.log("node scripts/release.mjs <folder> <tag> [--write]\nCheck the release files in the folder. Use --write to create latest.json from the .sig files first.\nThe .sig files are then no longer needed, because latest.json contains the signatures.");
  process.exit(values.help ? 0 : 2);
}
const [folder, tag] = positionals;
const version = config.version;
if (tag !== `v${version}`) throw Error(`Expected tag v${version}, received ${tag}`);

// The updater of an installed app looks for its own package type first, then for the plain system.
const updates = {
  [`OBD2Joy_${version}_x64_en-US.msi`]: ["windows-x86_64-msi", "windows-x86_64"],
  [`OBD2Joy_${version}_x64-setup.exe`]: ["windows-x86_64-nsis"],
  [`OBD2Joy_${version}_amd64.AppImage`]: ["linux-x86_64-appimage", "linux-x86_64"],
  [`OBD2Joy_${version}_amd64.deb`]: ["linux-x86_64-deb"],
  [`OBD2Joy-${version}-1.x86_64.rpm`]: ["linux-x86_64-rpm"],
  "OBD2Joy_universal.app.tar.gz": ["darwin-aarch64", "darwin-x86_64", "darwin-aarch64-app", "darwin-x86_64-app"],
};
const signatures = values.write ? Object.keys(updates).map(name => name + ".sig") : [];
const expected = [...Object.keys(updates), ...signatures, `OBD2Joy_${version}_universal.dmg`];
const missing = expected.filter(name => !existsSync(join(folder, name)));
if (missing.length) throw Error(`Missing release files: ${missing.join(", ")}`);
const unknown = readdirSync(folder).filter(name => !expected.includes(name) && name !== "latest.json");
if (unknown.length) throw Error(`Unexpected release files: ${unknown.join(", ")}`);

// Minisign: 2 bytes algorithm, 8 bytes key ID, then the key or the signature.
const decode = text => Buffer.from(text, "base64");
const lines = text => decode(text).toString("utf8").split("\n");
const key = decode(lines(config.plugins.updater.pubkey)[1]);
const publicKey = createPublicKey({ format: "der", type: "spki",
  key: Buffer.concat([Buffer.from("302a300506032b6570032100", "hex"), key.subarray(10)]) });

function checkSignature(name, signature) {
  const [, main, comment, global] = lines(signature);
  const packet = decode(main);
  if (packet.subarray(0, 2).toString() !== "ED" || !packet.subarray(2, 10).equals(key.subarray(2, 10))) {
    throw Error(`${name} was signed with a different key`);
  }
  const hash = createHash("blake2b512").update(readFileSync(join(folder, name))).digest();
  const trusted = comment.replace(/^trusted comment: /, "").trimEnd();
  if (!verify(null, hash, publicKey, packet.subarray(10)) ||
      !verify(null, Buffer.concat([packet.subarray(10), Buffer.from(trusted)]), publicKey, decode(global))) {
    throw Error(`${name} has an invalid signature`);
  }
  // Installed apps refuse an update whose signature does not name its version.
  const signed = trusted.split("\t").find(field => field.startsWith("version:"))?.slice(8);
  if (signed !== version) throw Error(`${name} was signed for version ${signed ?? "(none)"}, expected ${version}`);
}

const repository = config.plugins.updater.endpoints[0].split("/releases/")[0];
const url = name => `${repository}/releases/download/${tag}/${name}`;
const file = join(folder, "latest.json");
if (values.write) {
  const platforms = Object.fromEntries(Object.entries(updates).flatMap(([name, systems]) => {
    const signature = readFileSync(join(folder, name + ".sig"), "utf8");
    return systems.map(system => [system, { signature, url: url(name) }]);
  }));
  const notes = `See ${repository}/releases/tag/${tag}`;
  writeFileSync(file, JSON.stringify({ version, notes, pub_date: new Date().toISOString(), platforms }, null, 2) + "\n");
}
const latest = JSON.parse(readFileSync(file, "utf8"));
if (latest.version !== version) throw Error(`latest.json has version ${latest.version}, expected ${version}`);
for (const [name, systems] of Object.entries(updates)) {
  for (const system of systems) {
    const entry = latest.platforms[system];
    if (entry?.url !== url(name)) throw Error(`latest.json has a wrong address for ${system}: ${entry?.url}`);
    checkSignature(name, entry.signature);
  }
}
console.log(`${expected.length} files and ${Object.values(updates).flat().length} update entries match ${tag}.`);
