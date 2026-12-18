// Everything the lockfile installs comes from the npm registry over HTTPS,
// and with a checksum: not from a git repository, a tarball of some other
// place, or a path outside this repository.
const lock = require("../package-lock.json");

const REGISTRY = "https://registry.npmjs.org/";
const problems = [];

for (const [location, entry] of Object.entries(lock.packages)) {
  // The root, the packages of this repository, and the links to them.
  if (
    location === "" ||
    entry.link === true ||
    !location.includes("node_modules/")
  ) {
    continue;
  }

  if (
    typeof entry.resolved !== "string" ||
    !entry.resolved.startsWith(REGISTRY)
  ) {
    problems.push(`${location}: not from ${REGISTRY} (${entry.resolved})`);
  } else if (
    typeof entry.integrity !== "string" ||
    !/^sha512-/.test(entry.integrity)
  ) {
    problems.push(`${location}: no sha512 checksum`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

console.log(
  `${Object.keys(lock.packages).length} entries of package-lock.json checked`
);
