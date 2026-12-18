import findup from "find-up";
import path from "path";

function findClosestPackageJson(file: string): string | null {
  return findup.sync("package.json", { cwd: path.dirname(file) });
}

/**
 * Returns the name of the closest package in the callstack that isn't this.
 */
export function getClosestCallerPackage(): string | undefined {
  const previousPrepareStackTrace = Error.prepareStackTrace;

  Error.prepareStackTrace = (e, s) => s;

  const error = new Error();
  const stack: NodeJS.CallSite[] = error.stack as any;

  Error.prepareStackTrace = previousPrepareStackTrace;

  const currentPackage = findClosestPackageJson(__filename)!;

  for (const callSite of stack) {
    const fileName = callSiteFilePath(callSite);
    if (fileName !== undefined && path.isAbsolute(fileName)) {
      const callerPackage = findClosestPackageJson(fileName);

      if (callerPackage === currentPackage) {
        continue;
      }

      if (callerPackage === null) {
        return undefined;
      }

      return require(callerPackage).name;
    }
  }

  return undefined;
}

// A call from an ES module names its file as a file: URL, and one from a
// CommonJS module as a path.
function callSiteFilePath(callSite: NodeJS.CallSite): string | undefined {
  const fileName = callSite.getFileName();
  if (fileName === null || fileName === undefined) {
    return undefined;
  }

  if (!fileName.startsWith("file:")) {
    return fileName;
  }

  try {
    // The typings of Node this is compiled with do not know of it.
    // tslint:disable-next-line: no-var-requires
    const { fileURLToPath } = require("url");
    return fileURLToPath(fileName);
  } catch {
    return undefined;
  }
}
