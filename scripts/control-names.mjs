// Compares the control names of the vehicle profiles with the standard names. A layout finds a control by
// its name and kind, so the keys of the user work in another car only if both cars use the same name.
import { readFileSync, readdirSync } from "node:fs";
import { parseArgs } from "node:util";
import { kindOf } from "../src/controlKinds.ts";

const HELP = `Usage: npm run names [-- --strict]

Checks the control names in profiles/ against profiles/schema/control-names.json.
A new name gives a note, because a car can have a control that no other car has.

  --strict       Fail on a new name too. Maintainers add it to the list when they merge the car.
  --help, -h     Show this text.
  --version, -V  Show the version.`;

const read = path => readFileSync(new URL(`../${path}`, import.meta.url), "utf8");
const { values } = parseArgs({ options: {
  strict: { type: "boolean" }, help: { type: "boolean", short: "h" }, version: { type: "boolean", short: "V" },
} });
if (values.help || values.version) {
  console.log(values.help ? HELP : `OBD2Joy control names ${JSON.parse(read("package.json")).version}`);
  process.exit(0);
}

const LIST = "profiles/schema/control-names.json";
const standard = JSON.parse(read(LIST));
const errors = [], notes = [];

/** Standard names for the same kind of control that this profile does not use yet. */
function similar(name, used) {
  const kind = kindOf(name).name;
  return kind ? Object.keys(standard).filter(other => !used.includes(other) && kindOf(other).name === kind) : [];
}

for (const brand of readdirSync(new URL("../profiles/", import.meta.url), { withFileTypes: true })) {
  if (!brand.isDirectory() || brand.name === "schema") continue;
  for (const file of readdirSync(new URL(`../profiles/${brand.name}/`, import.meta.url)).filter(name => name.endsWith(".json"))) {
    const { id, signals = {} } = JSON.parse(read(`profiles/${brand.name}/${file}`));
    for (const [name, signal] of Object.entries(signals)) {
      const known = Object.hasOwn(standard, name) ? standard[name] : undefined;
      if (!known) {
        const names = similar(name, Object.keys(signals));
        notes.push(`${id}: "${name}" is not a standard name.${names.length ? ` If it is the same control, use ${names.join(" or ")}.` : ""}`);
      } else if (!known.kinds.includes(signal.kind)) {
        errors.push(`${id}: "${name}" has the kind ${signal.kind}, but this name is for ${known.kinds.join(" or ")}. Use another name for a control that works differently.`);
      } else if (signal.decode?.type === "selector") {
        const fresh = signal.decode.positions.map(p => p.id).filter(p => !known.positions.includes(p));
        if (fresh.length) notes.push(`${id}: "${name}" has positions without a standard ID: ${fresh.join(", ")}. The standard IDs are ${known.positions.join(", ")}.`);
      }
    }
  }
}

// People copy the AI instructions as one text, so the names are repeated there.
const guide = read("docs/LLM-MAPPING-PROMPT.md");
const listed = new Set(guide.split("Standard control names:")[1]?.match(/[a-z0-9_]+/g));
const absent = Object.entries(standard).flatMap(([name, { positions = [] }]) => [name, ...positions]).filter(word => !listed.has(word));
if (absent.length) errors.push(`docs/LLM-MAPPING-PROMPT.md does not list these standard names or positions: ${absent.join(", ")}.`);

if (values.strict && notes.length) {
  errors.push(...notes.splice(0), `Rename the control, or add the new name or position to ${LIST}. In a pull request with a car, leave the list unchanged.`);
}
// GitHub shows these lines on the page of the run.
const mark = process.env.GITHUB_ACTIONS ? { error: "::error::", note: "::warning::" } : { error: "Error: ", note: "Note: " };
for (const text of notes) console.log(mark.note + text);
for (const text of errors) console.error(mark.error + text);
if (!errors.length) console.log(`Control names checked, ${notes.length} new.`);
process.exitCode = errors.length ? 1 : 0;
