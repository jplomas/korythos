// Patterns here are made of paths of this machine, where a backslash parts
// the names of a path on Windows and escapes nothing. What is found is in
// the order of its names, whatever order the file system gives it in.
const OPTIONS = { realpath: true, windowsPathsNoEscape: true };

export async function glob(pattern: string): Promise<string[]> {
  // Its types are not ones this compiler reads, so it is not imported.
  // tslint:disable-next-line: no-var-requires
  const globModule: any = require("glob");
  return sorted(await globModule.glob(pattern, OPTIONS));
}

export function globSync(pattern: string): string[] {
  return sorted(require("glob").globSync(pattern, OPTIONS));
}

function sorted(paths: string[]): string[] {
  return [...paths].sort();
}
