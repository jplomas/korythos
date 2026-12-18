import * as fs from "fs";
import * as os from "os";
import path from "path";

// The runtime packages a test runs on, when QRLJS_MONOREPO_PATH names no
// checkout: the released @theqrl packages that Korythos depends on, seen as
// a built qrljs-monorepo is laid out (packages/<name>/dist/cjs/index.js).
// Each package is a link to the installed one, so a module loaded through
// this path is the very module the default resolution of Korythos loads.
const RUNTIME_PACKAGES = [
  "block",
  "mpt",
  "qrvm",
  "rlp",
  "statemanager",
  "tx",
  "util",
  "vm",
];

let releasedPath: string | undefined;

export function releasedQrlJsPath(): string {
  if (releasedPath !== undefined) {
    return releasedPath;
  }

  const root = fs.mkdtempSync(path.join(os.tmpdir(), "korythos-qrljs-"));
  const packagesDir = path.join(root, "packages");
  fs.mkdirSync(packagesDir);

  for (const name of RUNTIME_PACKAGES) {
    const entry = require.resolve(`@theqrl/${name}`);
    // The entry point is dist/cjs/index.js in each of the packages.
    const packageDir = path.resolve(path.dirname(entry), "..", "..");
    fs.symlinkSync(packageDir, path.join(packagesDir, name), "junction");
  }

  process.once("exit", () => {
    try {
      for (const name of RUNTIME_PACKAGES) {
        fs.unlinkSync(path.join(packagesDir, name));
      }
      fs.rmdirSync(packagesDir);
      fs.rmdirSync(root);
    } catch {
      // The links are in the temporary directory of the system.
    }
  });

  releasedPath = root;
  return root;
}
