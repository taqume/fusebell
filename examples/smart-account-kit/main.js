// Subscribes a wallet made with Smart Account Kit to Fusebell, on Stellar testnet.
//   npm run example:kit      opens the page, needs a browser with passkeys
// Steps 2 to 5 are the integration. The rest is a wallet with one passkey and an old rule.
import {
  TESTNET,
  checkOtherRules,
  closeOpenRules,
  createServer,
  explainRefusal,
  refusalOf,
  requestTestMoney,
  settingsScVal,
} from "@fusebell/core"; // `fusebell/core` in your wallet, from the npm package `fusebell`
import { Keypair } from "@stellar/stellar-sdk";
import { SmartAccountKit, createDefaultContext } from "smart-account-kit";
import deployment from "../../deployment.json";
import evidence from "../../docs/evidence.json";

const APP = "Example wallet";
/** The rule every new wallet starts with. */
const MAIN_RULE = 0;
/** The passkey verifier that the kit recommends for testnet. */
const VERIFIER = "CC7EKIHQP3TN4CARQDND6CEOY2UXLWWC2X5GHTD5NLAT7BG5GPZIOM3F";
const EXPLORER = "https://stellar.expert/explorer/testnet";
const steps = document.querySelector("#steps");
const button = document.querySelector("#run");

button.addEventListener("click", async () => {
  button.disabled = true;
  steps.replaceChildren();
  try {
    await run();
    show("Done");
  } catch (error) {
    show(`Stopped: ${error.message}`);
    throw error;
  }
});

async function run() {
  // Pays the network fees. Your wallet has a relayer or an account of its own for this.
  const payer = Keypair.random();
  const shop = Keypair.random().publicKey();
  const server = createServer(TESTNET);
  await Promise.all([payer.publicKey(), shop].map((to) => requestTestMoney(server, to)));

  // The account that the kit recommends for testnet.
  const kit = new SmartAccountKit({
    ...TESTNET,
    accountWasmHash: "c514d35ea67eaea9bfc1fb3327854c0c06111bc1ddebd4fe217c504c1004b9e1",
    webauthnVerifierAddress: VERIFIER,
    deployerSecret: payer.secret(),
    indexerUrl: false,
  });

  // 1. A wallet with one passkey.
  const { contractId, submitResult, fundResult } = await kit.createWallet(APP, "First device", {
    autoSubmit: true,
    autoFund: true,
    nativeTokenContract: deployment.token,
  });
  succeed("Fund the wallet", succeed("Create the wallet", submitResult) && fundResult);
  show("The wallet", `${EXPLORER}/contract/${contractId}`);

  const options = { resolveContextRuleIds: () => [MAIN_RULE] };
  const { result: start } = await kit.rules.get(MAIN_RULE);
  const old = await kit.rules.add(createDefaultContext(), "Old phone", start.signers, new Map());
  succeed("Add an old rule", await kit.signAndSubmitAdmin(old, options));

  // 2. A second passkey. Until now, the first one decides alone.
  // Both are on this page to make the example easy to try. In a real wallet, the second device uses
  // an approval page on a domain of its own, such as apps/approve.
  // The kit's verifier accepts the passkeys of every site. For one that is bound to a site, call
  // `testSigner` before you add the passkey: one that cannot sign would lock the wallet for good.
  const second = await kit.signers.addPasskey(MAIN_RULE, APP, "Second device");
  succeed("Add a second passkey", await kit.signAndSubmitAdmin(second.transaction, options));

  // 3. No other rule may pay with one passkey. The owner sees such rules, and both close them.
  const settings = {
    registry: deployment.registry,
    packages: evidence.packages.slice(0, 1), // the record to follow: a package and its team
    token: deployment.token,
    recipients: [],
    dailyLimit: 100_0000000n,
    queueDelay: 86_400,
  };
  // What the owner knows, not what the wallet lists: a thief may have added a device to it.
  const known = [...start.signers.map(signerOf), secondSigner(second)];
  const watched = { ...deployment, settings, signers: known };
  const { result: rule } = await kit.rules.get(MAIN_RULE);
  const both = kit.multiSigners.buildSelectedSigners(rule.signers);
  await closeOpenRules(server, contractId, watched, {
    agree: (rules) => {
      const names = rules.map(({ id, name }) => `rule ${id} "${name}"`).join(", ");
      return confirm(`Your passkeys could be avoided through ${names}. Close it with both passkeys?`);
    },
    close: async (id) => {
      const removal = await kit.rules.remove(id);
      succeed("Close the old rule", await kit.multiSigners.adminOperation(removal, both, options));
    },
  });

  // 4. The policy. Without one, the wallet needs both passkeys for everything.
  const subscribe = await kit.policies.add(MAIN_RULE, deployment.policy, settingsScVal(settings));
  const subscribed = await kit.multiSigners.adminOperation(subscribe, both, options);
  succeed("Subscribe to Fusebell", subscribed);

  // 5. Until step 4, one passkey could still add a rule. From now on it cannot, so look once more.
  await checkOtherRules(server, contractId, watched);

  // The wallet now follows the rules: small payments with one passkey, large ones with two.
  succeed("Pay 10 XLM with one passkey", await kit.transfer(deployment.token, shop, 10));
  const lastSimulation = watchSimulations(kit.rpc);
  const refused = await kit.transfer(deployment.token, shop, 500);
  if (refused.success) throw new Error("One passkey paid 500 XLM");
  const { name: reason } = explainRefusal(refusalOf(lastSimulation()), deployment);
  if (reason !== "NotQueued") throw refused.error;
  show(`Pay 500 XLM with one passkey: refused, ${reason}`);
  const paid = await kit.multiSigners.transfer(deployment.token, shop, 500, both, options);
  succeed("Pay 500 XLM with both passkeys", paid);
}

/** The kit's error leaves out why the policy refused. The simulation's events say it. */
function watchSimulations(rpc) {
  const simulate = rpc.simulateTransaction.bind(rpc);
  let last;
  rpc.simulateTransaction = async (...args) => (last = await simulate(...args));
  return () => last;
}

/** A signer as the account stores it: the kit's `External`, a verifier and a key. */
function signerOf({ values: [verifier, key] }) {
  return { kind: "external", verifier, key: new Uint8Array(key) };
}

/** The key that the kit stores is the public key, then the passkey's number. */
function secondSigner({ publicKey, credentialId }) {
  const id = Uint8Array.from(atob(credentialId.replace(/-/g, "+").replace(/_/g, "/")), (c) => c.charCodeAt(0));
  return { kind: "external", verifier: VERIFIER, key: new Uint8Array([...publicKey, ...id]) };
}

/** The kit returns failures instead of throwing them. */
function succeed(step, result) {
  if (!result.success) throw new Error(`${step}: ${result.error.message}`);
  show(step, `${EXPLORER}/tx/${result.hash}`);
  return result;
}

function show(text, href) {
  const item = document.createElement("li");
  const line = href ? Object.assign(document.createElement("a"), { href }) : item;
  line.textContent = text;
  if (href) item.append(line);
  steps.append(item);
}
