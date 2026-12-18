# Common problems

This page collects the Korythos issues most likely to appear while compiling,
testing, deploying, or running scripts against `korythosqrvm` and HTTP go-qrl
networks.

For debug output and stack traces, see
[verbose-logging.md](verbose-logging.md). For a code-by-code reference, see
[error-codes.md](error-codes.md).

## korythosqrvm cannot load the QRL runtime

Typical error:

~~~text
BDLR123: Cannot load the QRL runtime from <path>: <message>. Korythos runs on
the released @theqrl runtime packages it depends on; when
networks.<network>.qrlJsMonorepoPath / QRLJS_MONOREPO_PATH is set it must
point to a BUILT qrljs-monorepo checkout and is never silently ignored.
~~~

Korythos loads the runtime from the released `@theqrl` packages it depends on,
so this error normally appears only when the development override is set but
points at a missing or unbuilt checkout (a set override never falls back to
the released packages). Without an override, the packages are missing from
`node_modules`: run `npm install` again. This holds for Korythos's own source
tree too.

Fix — either unset `QRLJS_MONOREPO_PATH`/`qrlJsMonorepoPath` to use the
released packages, or build the override checkout:

~~~sh
cd /path/to/qrljs-monorepo
npm install
npm run build

cd /path/to/korythos-project
QRLJS_MONOREPO_PATH=/path/to/qrljs-monorepo \
npx korythos test --network korythosqrvm
~~~

You can also set the path in `korythos.config.js`:

~~~js
module.exports = {
  networks: {
    korythosqrvm: {
      qrlJsMonorepoPath: process.env.QRLJS_MONOREPO_PATH,
    },
  },
};
~~~

If you do not need `korythosqrvm`, use an HTTP go-qrl network instead:

~~~sh
KORYTHOS_DEFAULT_NETWORK=qrl npx korythos test
~~~

## korythos node answers 403

`korythos node` answers HTTP 403 in two cases:

- `origin not allowed`: the request comes from a browser page whose origin is
  not on this machine. Start the node with the origin of the page, e.g.
  `--allowed-origins https://app.example` (separate several with commas; `*`
  allows any origin). A refused WebSocket handshake has the same cause.
- `invalid host specified`: the `Host` header is not an IP address,
  `localhost`, or the `--hostname` the node was started with. Connect by one
  of those, or name the host with `--allowed-hosts` (`*` allows any).

Requests with no `Origin` header, such as those of scripts and `curl`, are not
affected by the first check. A development node signs with the accounts it is
given, so a page of some other site that is open in a browser on the same
machine must not be able to use it. A page served from this machine
(`localhost`) is trusted and can; see
[Who the node answers](../korythos-qrvm/README.md#who-the-node-answers).

## BDLR109: Cannot connect to the network

Typical error:

~~~text
BDLR109: Cannot connect to the network qrlPrivate.
Please make sure your node is running, and check your internet connection and networks config
~~~

This means the configured HTTP URL is not reachable. The most common causes are:

- the go-qrl node is not running,
- `QRL_RPC_URL` points at the wrong host or port,
- a Docker/Kurtosis private network restarted and exposed a new host port,
- the config default URL is stale.

Verify the endpoint directly:

~~~sh
curl -s -X POST "$QRL_RPC_URL" \
  -H 'Content-Type: application/json' \
  --data '{"jsonrpc":"2.0","method":"qrl_chainId","params":[],"id":1}'
~~~

A successful response looks like:

~~~json
{"jsonrpc":"2.0","id":1,"result":"0x1"}
~~~

Run with the current endpoint:

~~~sh
QRL_RPC_URL=http://localhost:<current-port> npx korythos test --network qrl
~~~

For private devnets, prefer passing `QRL_RPC_URL` at runtime instead of
committing a machine-specific port to `korythos.config.js`.

## Private network port changed

Docker and Kurtosis commonly expose dynamic host ports. If tests worked earlier
but now fail with `BDLR109`, check the current execution-client port.

For Docker, inspect running containers:

~~~sh
docker ps --format '{{.Names}} {{.Ports}}'
~~~

Look for an execution client exposing container port `8545`, for example:

~~~text
el-1-... 0.0.0.0:32842->8545/tcp
~~~

Then run:

~~~sh
QRL_RPC_URL=http://localhost:32842 npx korythos test --network qrl
~~~

Use the actual port shown by your environment.

## No accounts are returned

If `qrl_accounts` returns an empty list, Korythos cannot deploy or send
transactions on that network.

For HTTP networks, use one of these account modes:

~~~js
// Local signing with a QRL extended seed
accounts: [process.env.QRL_ACCOUNT_SEED]
~~~

~~~js
// Node-managed accounts
accounts: "remote"
~~~

For `korythosqrvm`, configure local accounts:

~~~js
accounts: [
  {
    address: "Q" + "01".repeat(64),
    balance: "1000000000000000000000000",
  },
]
~~~

Check accounts with:

~~~sh
npx korythos accounts --network korythosqrvm
~~~

or with direct RPC:

~~~js
const accounts = await network.provider.send("qrl_accounts");
~~~

## Missing QRL_ACCOUNT_SEED on HTTP networks

HTTP deployments and state-changing transactions need a signing account unless
the node manages unlocked accounts with `accounts: "remote"`.

For local signing:

~~~sh
QRL_RPC_URL=http://localhost:<port> \
QRL_ACCOUNT_SEED=<qrl-extended-seed> \
npx korythos run scripts/deploy.js --network qrl
~~~

The seed must be a `0x`-prefixed 51-byte QRL extended seed hex string. Do not
commit real seeds.

## BDLR104: account is not managed

Typical error:

~~~text
BDLR104: Account Q... is not managed by the node you are connected to.
~~~

The transaction `from` account is not available to the selected network. This
usually happens when a script or test sends from a hardcoded QRL address that is
only meant to be a recipient.

Fix one of these:

- use an account returned by `qrl_accounts`,
- set `QRL_ACCOUNT_SEED` for the account you want to sign with,
- configure `accounts: "remote"` and unlock/manage the account in the node,
- add the account to `korythosqrvm.accounts` for local tests.

Recipient addresses do not need to be managed. Sender addresses do.

## Contract console.log prints nothing

Contract-side `console.log` output is printed only by `korythosqrvm`. If the same
contract runs on an HTTP go-qrl network, the console call succeeds silently and
no logs are printed.

Check these items:

- run the script or test with `--network korythosqrvm`,
- make sure the contract imports `@theqrl/korythos/console.hyp`,
- check that `networks.korythosqrvm.consoleLog` is not set to `false`,
- if Korythos warns that the loaded QRL runtime does not support contract
  console logging: update the installed `@theqrl` runtime packages or rebuild
  the `qrljs-monorepo` checkout when a development override is active.

See [Contract console logging](../guides/console-log.md).

## qrl_getBalance requires a block tag

Some go-qrl endpoints require the block tag argument for `qrl_getBalance`.
Always pass one explicitly:

~~~js
const [balance] = await network.provider.send("qrl_getBalance", [
  address,
  "latest",
]);
~~~

This avoids private-network errors such as missing a required RPC argument.

## Chain id mismatch

If a network config sets `chainId`, Korythos validates it against
`qrl_chainId`. A mismatch fails early so transactions are not sent to the wrong
network.

Check the connected chain:

~~~sh
curl -s -X POST "$QRL_RPC_URL" \
  -H 'Content-Type: application/json' \
  --data '{"jsonrpc":"2.0","method":"qrl_chainId","params":[],"id":1}'
~~~

Then either connect to the intended network or update the `chainId` in
`korythos.config.js`.

A transaction request that is signed with a local account and names a
`chainId` other than the connected network's is refused with `BDLR102` and is
not signed. Leave the `chainId` out of the request, or use the network's.

## Gas or block gas limit failures

Private networks may use a lower block gas limit than `korythosqrvm`. If a deploy or
state-changing test fails only on a private network, check the latest block:

~~~sh
curl -s -X POST "$QRL_RPC_URL" \
  -H 'Content-Type: application/json' \
  --data '{"jsonrpc":"2.0","method":"qrl_getBlockByNumber","params":["latest",false],"id":1}'
~~~

A gas limit can also be too high for the node the transaction is sent to. A
go-qrl node refuses a transaction that could pay more than 1 Quanta in fees
(its gas limit times its `maxFeePerGas`), with
`tx fee (N quanta) exceeds the configured cap (1.00 quanta)`, and so does
`korythosqrvm`. Leave `gas` out for Korythos to estimate it, or name a lower
one. The cap is the `--rpc.txfeecap` of a go-qrl node and the `txFeeCap` of
`korythosqrvm`; `0` means no cap.

If needed, pass a gas value below the private network block gas limit in the
trailing transaction overrides:

~~~js
const tx = await contract.method(arg1, arg2, {
  gas: 3000000,
});
await tx.wait();
~~~

Korythos normalizes numeric transaction quantity fields before sending RPC
requests, including `gas`, `value`, `nonce`, `chainId`, `maxFeePerGas`, and
`maxPriorityFeePerGas`. When a local account signs the transaction, they must
be exact whole numbers (decimal strings, `0x` hex strings, or JavaScript safe
integers; use a string above 2^53 − 1), otherwise the request is refused with
`BDLR134`.

A go-qrl node reads neither `gasLimit` nor `gasPrice` and passes over them
without an error, on `korythosqrvm` too. Sent straight to the provider
(`network.provider.send("qrl_sendTransaction", ...)`) they have no effect: use
`gas`, `maxFeePerGas` and `maxPriorityFeePerGas`. The `kre.qrl` helpers
translate them for you.

## Transaction or deployment timeout

Typical error:

~~~text
BDLR110: Network connection timed-out.
~~~

or a deployment wait timeout while polling for a receipt.

Private networks can take longer to produce blocks. Increase deployment or
receipt wait timeouts:

~~~js
const contract = await Factory.deploy({}, [], {
  timeoutMs: 300000,
  pollIntervalMs: 1000,
});
~~~

For raw transactions:

~~~js
const txHash = await qrl.sendTransaction({ from, to, data });
const receipt = await qrl.waitForTransaction(txHash, 300000, 1000);
~~~

If increasing the timeout does not help, check whether the node is producing
blocks and whether the transaction is valid.

## Contract artifact not found

Typical error:

~~~text
Artifact for contract "Sample" not found.
~~~

Fix:

~~~sh
npx korythos compile
~~~

Also check:

- the contract source has a `.hyp` extension,
- `paths.sources` points at the right directory,
- the contract name matches the artifact name.

If artifacts look stale, rebuild from scratch:

~~~sh
npx korythos clean
npx korythos compile
~~~

## Function is overloaded

If an ABI contains overloaded functions, using the short name is ambiguous:

~~~text
Function setAddr is overloaded. Use a full signature like setAddr(bytes32,address).
~~~

Use full canonical signatures:

~~~js
await resolver.functions["setAddr(bytes32,address)"](node, recipient, {
  from,
});

const [resolved] = await resolver.callStatic["addr(bytes32)"](node);
const data = resolver.encodeFunctionData("setAddr(bytes32,address)", [
  node,
  recipient,
]);
~~~

Unambiguous function names are still available by short name.

## Invalid QRL ABI operation

`BDLR117` means Korythos could not encode or decode the requested ABI
operation. Common causes are:

- wrong function or event name,
- missing full signature for an overloaded function or event,
- argument count mismatch,
- unsupported or malformed ABI type,
- a numeric argument given as a string that is not a whole decimal or `0x`
  hex number (`"1e18"` and `"1.5"` are rejected),
- returned data or a log with a word that is not a valid encoding of its type,
- invalid QRL address value.

In a signature, `uint` and `int` mean `uint512` and `int512`, as in Hyperion.

Check the artifact ABI and prefer full signatures when in doubt.

## npm update notice

This output is not a test warning:

~~~text
npm notice New major version of npm available
~~~

It only means npm has a newer version. Tests can pass normally with this notice.
To hide it locally or in CI:

~~~sh
npm config set update-notifier false
~~~

or per command:

~~~sh
NPM_CONFIG_UPDATE_NOTIFIER=false npm run test:local
~~~

Do not upgrade npm in the middle of debugging unless you intentionally want to
change the toolchain.

## Node punycode deprecation warning

This warning can appear on newer Node.js versions:

~~~text
[DEP0040] DeprecationWarning: The `punycode` module is deprecated.
~~~

It comes from a dependency using Node's deprecated `punycode` module. It is not a
Korythos test failure by itself. Treat the actual failing error below it as the
root cause.

## Legacy eth_* RPC methods

This fork is QRL-only. Use `qrl_*` JSON-RPC methods such as:

- `qrl_accounts`
- `qrl_chainId`
- `qrl_getBalance`
- `qrl_sendTransaction`
- `qrl_call`
- `qrl_estimateGas`
- `qrl_getTransactionReceipt`

Legacy `eth_*` methods are intentionally not the primary interface and may be
rejected.
