import { assert } from "chai";

import { ERRORS } from "../../../src/internal/core/errors-list";
import { compilerInvocation } from "../../../src/internal/hyperion/exec";
import { expectKorythosError } from "../../helpers/errors";

describe("How a compiler is started", function () {
  it("is without a shell wherever a file can be started as it is", function () {
    for (const platform of ["linux", "darwin"]) {
      assert.deepEqual(
        compilerInvocation(
          "/opt/my tools/hypc",
          ["--version", "a & b"],
          platform
        ),
        {
          file: "/opt/my tools/hypc",
          args: ["--version", "a & b"],
          shell: false,
        }
      );
    }
    assert.deepEqual(
      compilerInvocation("C:\\Program Files\\hypc.EXE", ["a & b"], "win32"),
      { file: "C:\\Program Files\\hypc.EXE", args: ["a & b"], shell: false }
    );
  });

  it("quotes every part where Windows needs a shell to start it", function () {
    assert.deepEqual(
      compilerInvocation(
        "C:\\Program Files\\hypc.cmd",
        ["--include-path", "C:\\my project & co\\node_modules", "plain"],
        "win32"
      ),
      {
        file: '"C:\\Program Files\\hypc.cmd"',
        args: [
          '"--include-path"',
          '"C:\\my project & co\\node_modules"',
          '"plain"',
        ],
        shell: true,
      }
    );
    // A name that is looked up may be a .cmd, and a path that ends in a
    // backslash keeps its closing quote.
    assert.deepEqual(compilerInvocation("hypc", ["C:\\dir\\"], "win32"), {
      file: '"hypc"',
      args: ['"C:\\dir\\\\"'],
      shell: true,
    });
  });

  it("runs nothing that the shell would read as more than it is", function () {
    for (const part of ['a" & calc & "', "%PATH%", "a!b!", "a\nb", "a\rb"]) {
      expectKorythosError(
        () => compilerInvocation("hypc.cmd", [part], "win32"),
        ERRORS.BUILTIN_TASKS.HYPERION_COMPILER_UNSAFE_ARGUMENT
      );
      expectKorythosError(
        () => compilerInvocation(part, [], "win32"),
        ERRORS.BUILTIN_TASKS.HYPERION_COMPILER_UNSAFE_ARGUMENT
      );
    }
  });
});
