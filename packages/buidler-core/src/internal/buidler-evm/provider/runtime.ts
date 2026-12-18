import path from "path";

import { KorythosError } from "../../core/errors";
import { ERRORS } from "../../core/errors-list";

/**
 * Single resolver for the qrljs runtime modules that power `korythosqrvm`.
 *
 * Resolution order:
 *
 * 1. Development override — `networks.<name>.qrlJsMonorepoPath` or the
 *    `QRLJS_MONOREPO_PATH` environment variable pointing at a BUILT
 *    qrljs-monorepo checkout. A set override is authoritative: when it is
 *    invalid the error surfaces instead of silently falling through, so a
 *    developer never runs against the released packages by accident.
 * 2. The released `@theqrl/*` npm packages that `@theqrl/korythos` depends
 *    on. This is what an installation uses.
 *
 * All runtime modules come from ONE source and one release; mixing versions
 * between state, execution, blocks, transactions, and utilities is never
 * allowed.
 */

export interface QrlJsRuntimeModules {
  blockQrl: any;
  qrvmQrl: any;
  stateQrl: any;
  txQrl: any;
  utilQrl: any;
  vmQrl: any;
}

interface RuntimeSource {
  kind: "override" | "packages";
  description: string;
}

export interface ResolvedQrlJsRuntime extends QrlJsRuntimeModules {
  source: RuntimeSource;
}

const OVERRIDE_ENV_VAR = "QRLJS_MONOREPO_PATH";

// The runtime packages, by the name of the module each one is here. They are
// released together, at one version.
const RUNTIME_PACKAGES = {
  block: "@theqrl/block",
  qrvm: "@theqrl/qrvm",
  statemanager: "@theqrl/statemanager",
  tx: "@theqrl/tx",
  util: "@theqrl/util",
  vm: "@theqrl/vm",
};

type RuntimeModuleName = keyof typeof RUNTIME_PACKAGES;

const RUNTIME_MODULE_NAMES = Object.keys(
  RUNTIME_PACKAGES
) as RuntimeModuleName[];

const PACKAGES_SOURCE = "the installed @theqrl packages";

// The most recent successful resolution. Later tx-only lookups (HTTP-network
// signing) reuse it so every consumer in the process sees the same qrljs
// source.
let lastResolvedRuntime: ResolvedQrlJsRuntime | undefined;

export function loadQrlJsRuntime(
  networkName: string,
  overridePath?: string
): ResolvedQrlJsRuntime {
  const configuredPath = overridePath ?? process.env[OVERRIDE_ENV_VAR];

  const runtime =
    configuredPath !== undefined
      ? loadOverrideRuntime(path.resolve(configuredPath), networkName)
      : loadPackagesRuntime(networkName);

  lastResolvedRuntime = runtime;
  return runtime;
}

/**
 * The tx module enables local signing of qrljs transactions on HTTP
 * networks. It always comes from the same source as the rest of the runtime:
 * the resolution already made in this process, the environment override, or
 * the released packages. A source that cannot be loaded is an error.
 */
export function loadQrlJsTxRuntime(): any {
  if (lastResolvedRuntime !== undefined) {
    return lastResolvedRuntime.txQrl;
  }

  return loadQrlJsRuntime("korythosqrvm").txQrl;
}

/**
 * The utilities of the runtime the tx module comes from, for the values a
 * transaction is made of.
 */
export function loadQrlJsUtilRuntime(): any {
  loadQrlJsTxRuntime();
  return lastResolvedRuntime!.utilQrl;
}

/** Test-only: clears the process-wide resolution memo. */
export function resetQrlJsRuntimeCacheForTesting(): void {
  lastResolvedRuntime = undefined;
}

function loadOverrideRuntime(
  monorepoPath: string,
  networkName: string
): ResolvedQrlJsRuntime {
  const modules: any = {};
  for (const name of RUNTIME_MODULE_NAMES) {
    modules[name] = requireRuntimeModule(
      path.join(monorepoPath, "packages", name, "dist", "cjs", "index.js"),
      monorepoPath,
      networkName
    );
  }

  return toRuntime(modules, networkName, {
    kind: "override",
    description: monorepoPath,
  });
}

// Each package is resolved from this module, so it is the copy this
// installation of Korythos depends on, whatever the project has installed.
function loadPackagesRuntime(networkName: string): ResolvedQrlJsRuntime {
  const modules: any = {};
  const versions = new Set<string>();

  for (const name of RUNTIME_MODULE_NAMES) {
    const packageName = RUNTIME_PACKAGES[name];
    modules[name] = requireRuntimeModule(
      packageName,
      PACKAGES_SOURCE,
      networkName
    );
    versions.add(readPackageVersion(packageName, networkName));
  }

  // One release of the runtime, never a mix of two: the state, the blocks
  // and the transactions of different releases need not agree.
  if (versions.size !== 1) {
    throwQrlJsRuntimeUnavailable(
      PACKAGES_SOURCE,
      networkName,
      `the runtime packages are of different versions (${[...versions]
        .sort()
        .join(", ")}); install them all at one version`
    );
  }

  const [version] = [...versions];

  return toRuntime(modules, networkName, {
    kind: "packages",
    description: `@theqrl runtime packages ${version}`,
  });
}

function readPackageVersion(packageName: string, networkName: string): string {
  // The packages do not export their package.json: it is found from the
  // entry point, which is at dist/cjs/index.js in each of them.
  try {
    const entry = require.resolve(packageName);
    // tslint:disable-next-line: no-var-requires
    const manifest = require(path.join(
      path.dirname(entry),
      "..",
      "..",
      "package.json"
    ));
    if (manifest.name === packageName && typeof manifest.version === "string") {
      return manifest.version;
    }
  } catch (error) {
    return throwQrlJsRuntimeUnavailable(
      PACKAGES_SOURCE,
      networkName,
      (error as Error).message
    );
  }

  return throwQrlJsRuntimeUnavailable(
    PACKAGES_SOURCE,
    networkName,
    `the version of ${packageName} cannot be read`
  );
}

function requireRuntimeModule(
  request: string,
  sourcePath: string,
  networkName: string
): any {
  try {
    // tslint:disable-next-line: no-var-requires
    return require(request);
  } catch (error) {
    return throwQrlJsRuntimeUnavailable(
      sourcePath,
      networkName,
      (error as Error).message
    );
  }
}

function toRuntime(
  modules: { [name in RuntimeModuleName]: any },
  networkName: string,
  source: RuntimeSource
): ResolvedQrlJsRuntime {
  const requiredExports: Array<[RuntimeModuleName, string]> = [
    ["block", "Block"],
    ["qrvm", "QRVM"],
    ["statemanager", "StateManager"],
    ["tx", "DynamicFeeTransaction"],
    ["util", "Address"],
    ["vm", "VM"],
  ];

  for (const [moduleName, exportName] of requiredExports) {
    if (modules[moduleName]?.qrl?.[exportName] === undefined) {
      throwQrlJsRuntimeUnavailable(
        source.kind === "override" ? source.description : PACKAGES_SOURCE,
        networkName,
        `the ${moduleName} module does not export qrl.${exportName}`
      );
    }
  }

  return {
    blockQrl: modules.block.qrl,
    qrvmQrl: modules.qrvm.qrl,
    stateQrl: modules.statemanager.qrl,
    txQrl: modules.tx.qrl,
    utilQrl: modules.util.qrl,
    vmQrl: modules.vm.qrl,
    source,
  };
}

function throwQrlJsRuntimeUnavailable(
  sourcePath: string,
  networkName: string,
  message: string
): never {
  throw new KorythosError(ERRORS.NETWORK.QRLJS_MONOREPO_UNAVAILABLE, {
    path: sourcePath,
    network: networkName,
    message,
  });
}
