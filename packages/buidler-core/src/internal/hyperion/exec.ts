import { execFile } from "child_process";
import { promisify } from "util";

import { KorythosError } from "../core/errors";
import { ERRORS } from "../core/errors-list";

const execFileAsync = promisify(execFile);

/**
 * How a compiler is started. Nothing is started through a shell unless it
 * has to be: on Windows a file that is no .exe (a .cmd, a .bat, or a name
 * that is looked up) is one only a shell starts. The shell reads its command
 * line again, so each part of it is quoted, and a part that cannot be quoted
 * is refused and not run.
 */
export function compilerInvocation(
  file: string,
  args: string[],
  platform: string = process.platform
): { file: string; args: string[]; shell: boolean } {
  if (platform !== "win32" || /\.exe$/i.test(file)) {
    return { file, args, shell: false };
  }

  return {
    file: quoteForWindowsShell(file),
    args: args.map(quoteForWindowsShell),
    shell: true,
  };
}

// Between double quotes cmd.exe takes a space, &, |, <, > and ^ as they
// are. A double quote would end the quoting, a % or a ! is expanded even
// inside it, and a line break ends the command.
function quoteForWindowsShell(part: string): string {
  if (/["%!\r\n]/.test(part)) {
    throw new KorythosError(
      ERRORS.BUILTIN_TASKS.HYPERION_COMPILER_UNSAFE_ARGUMENT,
      // A value of an error message cannot have a % in it.
      { argument: JSON.stringify(part).replace(/%/g, "<percent>") }
    );
  }

  // A backslash before the closing quote would be taken with it.
  return `"${part}${part.endsWith("\\") ? "\\" : ""}"`;
}

export async function execCompiler(
  file: string,
  args: string[],
  options: { cwd?: string; maxBuffer?: number } = {}
): Promise<{ stdout: string | Buffer; stderr: string | Buffer }> {
  const invocation = compilerInvocation(file, args);

  return execFileAsync(invocation.file, invocation.args, {
    ...options,
    shell: invocation.shell,
    // The parts are quoted already, where there is a shell to read them.
    windowsVerbatimArguments: invocation.shell,
  });
}
