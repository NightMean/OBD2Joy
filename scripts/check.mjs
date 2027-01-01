// Runs all checks of the project. Checks that do not depend on each other run at the same time.
import { spawn } from "node:child_process";
import { fileURLToPath } from "node:url";

const HELP = `Usage: npm run check [-- --quick]

Runs the linters, the type check, all tests, the catalog and control name checks, and the frontend build.

  --quick   Skip the desktop app in src-tauri, which needs the Tauri system libraries.
  --help    Show this text.`;

const args = process.argv.slice(2);
if (args.includes("--help")) { console.log(HELP); process.exit(0); }
const unknown = args.filter(arg => arg !== "--quick");
if (unknown.length) { console.error(`Unknown option: ${unknown.join(" ")}\n\n${HELP}`); process.exit(2); }

const app = "--locked --manifest-path src-tauri/Cargo.toml";
// The steps of a group run together. The desktop app contains the frontend build, so it comes after it.
const groups = [
  [
    ["Frontend linter", "npm run -s lint"],
    ["Type check", "npx --no-install tsc"],
    ["Frontend tests", "npm test"],
    ["Vehicle catalog", "npm run -s catalog -- --check"],
    ["Control names", "npm run -s names -- --strict"],
    ["Vehicle profiles", "cargo test --locked --manifest-path profile-check/Cargo.toml"],
  ],
  [["Frontend build", "npx --no-install vite build"]],
  ...args.includes("--quick") ? [] : [
    [["Rust linter", `cargo clippy ${app} --all-targets -- -D warnings`]],
    [["App tests", `cargo test ${app}`]],
  ],
];

const run = ([name, command]) => new Promise(resolve => {
  const started = Date.now(), output = [];
  // The commands are fixed texts from this file. Windows needs the shell to start npm.
  const child = spawn(command, { shell: true, cwd: fileURLToPath(new URL("..", import.meta.url)), stdio: ["ignore", "pipe", "pipe"] });
  for (const stream of [child.stdout, child.stderr]) stream.on("data", data => output.push(data));
  child.on("error", error => { output.push(Buffer.from(String(error))); resolve(false); });
  child.on("close", code => {
    console.log(`${code === 0 ? "ok    " : "FAILED"}  ${name} (${((Date.now() - started) / 1000).toFixed(1)} s)`);
    if (code !== 0) console.log(`\n> ${command}\n${Buffer.concat(output)}`);
    resolve(code === 0);
  });
});

let passed = true;
for (const group of groups) {
  if ((await Promise.all(group.map(run))).includes(false)) passed = false;
}
console.log(passed ? "\nAll checks passed." : "\nSome checks failed.");
process.exitCode = passed ? 0 : 1;
