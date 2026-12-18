import { assert } from "chai";
import * as fs from "fs";
import fsExtra from "fs-extra";
import path from "path";

import {
  loadQrlJsRuntime,
  loadQrlJsTxRuntime,
  resetQrlJsRuntimeCacheForTesting,
} from "../../../../src/internal/buidler-evm/provider/runtime";
import { ERRORS } from "../../../../src/internal/core/errors-list";
import { expectKorythosError } from "../../../helpers/errors";
import { useTmpDir } from "../../../helpers/fs";
import { releasedQrlJsPath } from "../../../helpers/qrljs";

describe("qrljs runtime resolver", function () {
  useTmpDir("qrljs-runtime-resolver");

  const envVar = "QRLJS_MONOREPO_PATH";
  let savedEnv: string | undefined;

  beforeEach(function () {
    savedEnv = process.env[envVar];
    resetQrlJsRuntimeCacheForTesting();
  });

  afterEach(function () {
    if (savedEnv === undefined) {
      delete process.env[envVar];
    } else {
      process.env[envVar] = savedEnv;
    }
    resetQrlJsRuntimeCacheForTesting();
  });

  it("a set override is authoritative: broken paths error instead of falling back", function () {
    // Even with the released packages installed, an explicit override must
    // never be silently masked — a developer pointing at a stale/unbuilt checkout
    // has to see the real problem.
    const brokenPath = path.join(this.tmpDir, "not-a-checkout");

    expectKorythosError(
      () => loadQrlJsRuntime("korythosqrvm", brokenPath),
      ERRORS.NETWORK.QRLJS_MONOREPO_UNAVAILABLE
    );

    process.env[envVar] = brokenPath;
    expectKorythosError(
      () => loadQrlJsRuntime("korythosqrvm"),
      ERRORS.NETWORK.QRLJS_MONOREPO_UNAVAILABLE
    );
  });

  it("reports a Korythos error, not a TypeError, for modules missing the qrl export", function () {
    // The original TypeError only reproduced when a module export was
    // MISSING ENTIRELY (module.exports = undefined) — `{}` was already
    // handled by the old optional chain. The block module therefore exports
    // undefined here; the others export an empty object for coverage of
    // both corruption shapes.
    const checkout = path.join(this.tmpDir, "corrupted-checkout");
    for (const [name, exportExpr] of [
      ["block", "undefined"],
      ["qrvm", "{}"],
      ["statemanager", "{}"],
      ["tx", "{}"],
      ["util", "{}"],
      ["vm", "{}"],
    ]) {
      const dir = path.join(checkout, "packages", name, "dist", "cjs");
      fsExtra.ensureDirSync(dir);
      fs.writeFileSync(
        path.join(dir, "index.js"),
        `module.exports = ${exportExpr};\n`
      );
    }

    expectKorythosError(
      () => loadQrlJsRuntime("korythosqrvm", checkout),
      ERRORS.NETWORK.QRLJS_MONOREPO_UNAVAILABLE,
      /does not export qrl\.Block/
    );
  });

  it("resolves a valid override checkout with source kind override", function () {
    process.env[envVar] = process.env[envVar] ?? releasedQrlJsPath();

    const runtime = loadQrlJsRuntime("korythosqrvm");
    assert.equal(runtime.source.kind, "override");
    assert.isDefined(runtime.blockQrl.Block);
    assert.isDefined(runtime.qrvmQrl.QRVM);
    assert.isDefined(runtime.stateQrl.StateManager);
    assert.isDefined(runtime.txQrl.DynamicFeeTransaction);
    assert.isDefined(runtime.utilQrl.Address);
    assert.isDefined(runtime.vmQrl.VM);
  });

  it("serves tx from the same source as a config-path resolution", function () {
    // Reviewer repro: the override passed through network CONFIG (not the
    // env var) must also govern later tx lookups — vm and tx never mix
    // sources.
    const overridePath = process.env[envVar] ?? releasedQrlJsPath();
    delete process.env[envVar];

    const runtime = loadQrlJsRuntime("korythosqrvm", overridePath);
    assert.equal(runtime.source.kind, "override");

    const txQrl = loadQrlJsTxRuntime();
    assert.strictEqual(txQrl, runtime.txQrl);
  });

  it("runs on the released @theqrl packages when no override is set", function () {
    delete process.env[envVar];
    const runtime = loadQrlJsRuntime("korythosqrvm");
    assert.equal(runtime.source.kind, "packages");
    assert.isDefined(runtime.blockQrl.Block);
    assert.isDefined(runtime.qrvmQrl.QRVM);
    assert.isDefined(runtime.stateQrl.StateManager);
    assert.isDefined(runtime.txQrl.DynamicFeeTransaction);
    assert.isDefined(runtime.utilQrl.Address);
    assert.isDefined(runtime.vmQrl.VM);

    // The modules are the very ones the packages export, and the tx module
    // of a later lookup is that of this resolution.
    // tslint:disable-next-line: no-var-requires
    assert.strictEqual(runtime.vmQrl, require("@theqrl/vm").qrl);
    // tslint:disable-next-line: no-var-requires
    assert.strictEqual(runtime.txQrl, require("@theqrl/tx").qrl);
    assert.strictEqual(loadQrlJsTxRuntime(), runtime.txQrl);

    // The description names the one version all of them are at.
    // tslint:disable-next-line: no-var-requires
    const { version } = require(path.join(
      path.dirname(require.resolve("@theqrl/vm")),
      "..",
      "..",
      "package.json"
    ));
    assert.include(runtime.source.description, version);
  });

  it("loads the tx module from the released packages with nothing resolved before", function () {
    delete process.env[envVar];
    const txQrl = loadQrlJsTxRuntime();
    // tslint:disable-next-line: no-var-requires
    assert.strictEqual(txQrl, require("@theqrl/tx").qrl);
  });

  it("depends on every runtime package at one version range", function () {
    // tslint:disable-next-line: no-var-requires
    const manifest = require("../../../../package.json");
    const ranges = new Set(
      ["block", "qrvm", "statemanager", "tx", "util", "vm"].map(
        (name) => manifest.dependencies[`@theqrl/${name}`]
      )
    );
    assert.equal(ranges.size, 1);
    assert.isString([...ranges][0]);
  });
});
