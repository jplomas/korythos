import { KorythosConfig } from "../../../types";

const defaultConfig: KorythosConfig = {
  defaultNetwork: "qrl",
  hyperion: {
    version: "local",
    optimizer: {
      enabled: false,
      runs: 200,
    },
  },
  networks: {
    qrl: {
      url: "http://127.0.0.1:33462",
    },
    korythosqrvm: {
      // Of a go-qrl development chain, and of no chain that is live: the
      // mainnet is 1 and the testnet 32382.
      chainId: 1337,
      accounts: [],
      automine: true,
      blockGasLimit: 20000000,
    },
  },
  mocha: {
    timeout: 20000,
  },
};

export default defaultConfig;
