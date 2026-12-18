// Everything the lockfile installs comes from the npm registry over HTTPS,
// and with a checksum: not from a git repository, a tarball of some other
// place, or a path outside this repository.
// Another lockfile may be named, to check this check.
const lock = require(process.argv[2] || "../package-lock.json");

const REGISTRY = "https://registry.npmjs.org/";
const problems = [];

// The packages of this repository, as the root names them.
const WORKSPACE = /^packages\/[^/]+$/;

function isWorkspace(location) {
  return (
    typeof location === "string" &&
    WORKSPACE.test(location) &&
    lock.packages[location] !== undefined
  );
}

function problemOf(location, entry) {
  if (location === "") {
    return undefined;
  }

  // A link is to a package of this repository, and to nothing outside it.
  if (entry.link === true) {
    return isWorkspace(entry.resolved)
      ? undefined
      : `a link to what is no package of this repository (${entry.resolved})`;
  }

  // What is not installed into node_modules is such a package itself.
  if (!location.includes("node_modules/")) {
    return isWorkspace(location)
      ? undefined
      : "not a package of this repository, and not installed from the registry";
  }

  if (
    typeof entry.resolved !== "string" ||
    !entry.resolved.startsWith(REGISTRY)
  ) {
    return `not from ${REGISTRY} (${entry.resolved})`;
  }

  if (
    typeof entry.integrity !== "string" ||
    !/^sha512-/.test(entry.integrity)
  ) {
    return "no sha512 checksum";
  }

  return undefined;
}

for (const [location, entry] of Object.entries(lock.packages)) {
  const problem = problemOf(location, entry);
  if (problem !== undefined) {
    problems.push(`${location}: ${problem}`);
  }
}

if (problems.length > 0) {
  console.error(problems.join("\n"));
  process.exit(1);
}

console.log(
  `${Object.keys(lock.packages).length} entries of package-lock.json checked`
);
