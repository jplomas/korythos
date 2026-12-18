// Publishes the packages to npm, in the order of their dependencies, at the
// version their package.json names. A package that npm has at that version
// already is left as it is, so a release that stopped part way is run again.
//
//   node scripts/release.js --plan            says what would be published
//   node scripts/release.js --publish=latest  publishes under that tag
//   node scripts/release.js --verify          waits until npm serves them
//
// --otp=<code> is passed on to npm, for a publish by hand.
const { spawnSync } = require("child_process");
const path = require("path");

// In the order of their dependencies: the plugin depends on the core.
const PACKAGES = ["packages/buidler-core", "packages/buidler-web3"];

function manifestOf(directory) {
  return require(path.join(__dirname, "..", directory, "package.json"));
}

function npm(args, options = {}) {
  return spawnSync("npm", args, {
    encoding: "utf8",
    shell: process.platform === "win32",
    ...options,
  });
}

function isOnNpm(name, version) {
  const result = npm(["view", `${name}@${version}`, "version"]);
  return result.status === 0 && result.stdout.trim() === version;
}

function fail(message) {
  console.error(`::error::${message}`);
  process.exit(1);
}

function option(name) {
  const prefix = `--${name}=`;
  const arg = process.argv.slice(2).find((a) => a.startsWith(prefix));
  return arg === undefined ? undefined : arg.slice(prefix.length);
}

function sleep(ms) {
  Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, ms);
}

const manifests = PACKAGES.map((directory) => ({
  directory,
  name: manifestOf(directory).name,
  version: manifestOf(directory).version,
}));

// The packages are released together, at one version.
const version = manifests[0].version;
for (const manifest of manifests) {
  if (manifest.version !== version) {
    fail(
      `${manifest.name} is at ${manifest.version}, not at ${version} as ${manifests[0].name} is`
    );
  }
}

const flags = process.argv.slice(2);
const tag = option("publish");
const otp = option("otp");

if (flags.includes("--verify")) {
  // npm's CDN can lag the publish.
  for (const { name } of manifests) {
    let served = false;
    for (let attempt = 1; attempt <= 10 && !served; attempt++) {
      served = isOnNpm(name, version);
      if (!served) {
        console.log(`${name} not yet visible (attempt ${attempt}/10)`);
        sleep(15000);
      }
    }
    if (!served) {
      fail(
        `${name}@${version} is not served by the registry. Run the release again: what was published is left as it is.`
      );
    }
    console.log(`${name}@${version} is on npm`);
  }
  process.exit(0);
}

const pending = manifests.filter(({ name }) => !isOnNpm(name, version));

if (flags.includes("--plan") || tag === undefined) {
  console.log(`version=${version}`);
  console.log(`release=${pending.length > 0}`);
  console.log(`names=${manifests.map(({ name }) => name).join(" ")}`);
  for (const { name } of pending) {
    console.error(`to publish: ${name}@${version}`);
  }
  if (pending.length === 0) {
    console.error(`every package is on npm at ${version}: nothing to release`);
  }
  process.exit(0);
}

if (!/^[a-z][a-z0-9-]*$/.test(tag)) {
  fail(`${tag} is no tag to publish under`);
}

for (const { directory, name } of pending) {
  console.log(`publishing ${name}@${version} under ${tag}`);
  // prepack builds the package before it is packed.
  const args = ["publish", "--access", "public", "--tag", tag];
  if (otp !== undefined) {
    args.push("--otp", otp);
  }
  const result = npm(args, {
    cwd: path.join(__dirname, "..", directory),
    stdio: "inherit",
  });
  if (result.status !== 0) {
    fail(`${name}@${version} was not published`);
  }
}
