import { assert } from "chai";
import { exec, execFile } from "child_process";
import fsExtra from "fs-extra";
import path from "path";
import { promisify } from "util";

import { useTmpDir } from "../helpers/fs";

const execAsync = promisify(exec);
const execFileAsync = promisify(execFile);

const PACKAGE_ROOT = path.join(__dirname, "..", "..");

// Proves the packed @theqrl/korythos artifact stands on its own manifest for
// `korythosqrvm`: npm pack, install the tarball into a clean project (the
// released @theqrl runtime packages come from the registry), and run a
// transfer WITHOUT QRLJS_MONOREPO_PATH or any qrljs checkout.
describe("QRL packed artifact e2e", function () {
  useTmpDir("qrl-packed-e2e");

  it("starts korythosqrvm from the packed artifact without a qrljs checkout", async function () {
    this.timeout(420000);

    // The registry is needed to install what the artifact depends on.
    if (process.env.KORYTHOS_SKIP_NETWORK_TESTS !== undefined) {
      this.skip();
      return;
    }

    const packEnv = { ...process.env };
    delete packEnv.QRLJS_MONOREPO_PATH;

    // npm pack runs prepack (build).
    const packResult = await runNpm(["pack", "--json"], {
      cwd: PACKAGE_ROOT,
      env: packEnv,
      maxBuffer: 1024 * 1024 * 20,
    });
    const packInfo = JSON.parse(packResult.stdout);
    // Older npm versions report the scoped filename (@theqrl/korythos-x.tgz)
    // while the file on disk is theqrl-korythos-x.tgz.
    const reportedName: string = packInfo[0].filename;
    const normalizedName = reportedName.replace("@", "").replace("/", "-");
    const reportedPath = path.join(PACKAGE_ROOT, reportedName);
    const resolvedTarball = (await fsExtra.pathExists(reportedPath))
      ? reportedPath
      : path.join(PACKAGE_ROOT, normalizedName);

    try {
      // The tarball carries no runtime of its own: nothing built from a
      // checkout rides in it.
      const fileList: string[] = packInfo[0].files.map((f: any) => f.path);
      assert.isEmpty(fileList.filter((f) => f.startsWith("qrljs-runtime")));
      assert.include(fileList, "internal/cli/cli.js");

      // Real consumer flow: npm install the tarball into a clean project so
      // a missing dependency in the published manifest fails the test.
      const projectDir = path.join(this.tmpDir, "project");
      await prepareProject(projectDir);

      await runNpm(
        [
          "install",
          resolvedTarball,
          "--no-audit",
          "--no-fund",
          "--loglevel=error",
        ],
        { cwd: projectDir, maxBuffer: 1024 * 1024 * 20 }
      );

      // Scrub every path that could leak the developer's checkout. No
      // NODE_PATH: the installed package must stand on its own manifest.
      const env = { ...process.env };
      delete env.QRLJS_MONOREPO_PATH;
      delete env.KORYTHOS_NETWORK;
      delete env.NODE_PATH;

      const result = await execFileAsync(
        process.execPath,
        [
          path.join(
            projectDir,
            "node_modules",
            "@theqrl",
            "korythos",
            "internal",
            "cli",
            "cli.js"
          ),
          "run",
          "--no-compile",
          "scripts/transfer.js",
        ],
        { cwd: projectDir, env, maxBuffer: 1024 * 1024 * 20 }
      );

      assert.include(result.stdout, "TRANSFER-OK balance=0x64");

      // The runtime that ran is the released one, installed from the
      // registry at one version for all of its packages.
      const versions = new Set<string>();
      for (const name of [
        "block",
        "qrvm",
        "statemanager",
        "tx",
        "util",
        "vm",
      ]) {
        const manifest = await fsExtra.readJson(
          path.join(projectDir, "node_modules", "@theqrl", name, "package.json")
        );
        assert.equal(manifest.name, `@theqrl/${name}`);
        versions.add(manifest.version);
      }
      assert.equal(versions.size, 1);
    } finally {
      await fsExtra.remove(resolvedTarball);
    }
  });
});

// On Windows npm is a .cmd file, which Node only starts through a shell. The
// shell splits its command line on spaces, so every argument is quoted.
function runNpm(
  args: string[],
  options: { cwd: string; env?: NodeJS.ProcessEnv; maxBuffer: number }
): Promise<{ stdout: string; stderr: string }> {
  if (process.platform !== "win32") {
    return execFileAsync("npm", args, options);
  }

  const quotedArgs = args.map((arg) => `"${arg}"`);
  return execAsync(["npm", ...quotedArgs].join(" "), options);
}

async function prepareProject(projectDir: string) {
  await fsExtra.ensureDir(path.join(projectDir, "scripts"));

  await fsExtra.writeJson(path.join(projectDir, "package.json"), {
    name: "qrl-packed-e2e-consumer",
    version: "1.0.0",
    private: true,
  });

  await fsExtra.writeFile(
    path.join(projectDir, "korythos.config.js"),
    `module.exports = {
  defaultNetwork: "korythosqrvm",
  networks: {
    korythosqrvm: {
      chainId: 1337,
      accounts: [
        {
          address: "Q${"01".repeat(64)}",
          balance: "1000000000000000000000000",
        },
      ],
    },
  },
};
`
  );

  await fsExtra.writeFile(
    path.join(projectDir, "scripts", "transfer.js"),
    `async function main() {
  const from = "Q${"01".repeat(64)}";
  const to = "Q${"02".repeat(64)}";
  const hash = await network.provider.send("qrl_sendTransaction", [
    { from, to, value: "0x64" },
  ]);
  const receipt = await network.provider.send("qrl_getTransactionReceipt", [
    hash,
  ]);
  if (receipt.status !== "0x1") {
    throw new Error("transfer failed");
  }
  const balance = await network.provider.send("qrl_getBalance", [
    to,
    "latest",
  ]);
  console.log("TRANSFER-OK balance=" + balance);
}

main().then(() => process.exit(0)).catch((error) => {
  console.error(error);
  process.exit(1);
});
`
  );
}
