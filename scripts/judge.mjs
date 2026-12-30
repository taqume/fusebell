// Repeats the attack on Stellar testnet with fresh accounts and checks the README's results.
//   npm run judge               about two minutes
//   npm run judge -- --offline  checks the stored evidence only
import { generateKeyPairSync, randomBytes, sign } from "node:crypto";
import { existsSync, readFileSync } from "node:fs";
import {
  CallRefused,
  REKOR_KEY,
  TESTNET,
  buildBaseline,
  fromBase64,
  fromHex,
  getPackage,
  guardVersion,
  judgeRegistered,
  nextLedger,
  policy as policyContract,
  prepareVaultCall,
  publicKeyPoint,
  queuePayment,
  readRecord,
  readReleases,
  registry as registryContract,
  renewVault,
  sealHash,
  sendCall,
  signedMessage,
  submit,
  toBase64,
  toHex,
  toRawSignature,
  transfer,
  utf8,
  vaultArguments,
  verifyNpmSignature,
  verifyTimeProof,
} from "@fusebell/core";
import { Address, Keypair, TransactionBuilder, nativeToScVal } from "@stellar/stellar-sdk/base";
import {
  builtReleases,
  currentNpmKey,
  hijackedReleases,
  npmSignatures,
  recordedReleases,
} from "./lib/evidence.mjs";
import { createRows } from "./lib/rows.mjs";
import { XLM, create, createAccounts, explorer, send, server, upload, xlm } from "./lib/testnet.mjs";

/** Seconds. The main deployment uses 900, 1800 and 86400. */
const APPROVAL_LAG = 10;
const WINDOW = 20;
const QUEUE_DELAY = 15;
/** The stored build record is older than the 90 days of the main deployment. */
const MAX_CERTIFICATE_AGE = 3_650 * 86_400;

const BOUNTY = xlm(50);
const THEFT = xlm(3_000);

const REGISTRY_ERROR = codesByName(registryContract.Errors);
const POLICY_ERROR = codesByName(policyContract.Errors);

const { networkPassphrase } = TESTNET;
const started = Date.now();
const sleep = (seconds) =>
  new Promise((resolve) => setTimeout(resolve, Math.max(0, seconds) * 1_000));

/** Every run prints all of these, a row it cannot reach as SKIP with the reason. */
const { row, part, summary } = createRows({
  1: "Accounts and contracts",
  2: "Claim with npm's real signature on @nx/devkit 21.5.0",
  3: "Thief's transfer of 3000 XLM, valid seconds earlier",
  4: "Same theft on an account without Fusebell",
  5: "Rent to a saved recipient during the lock, one device",
  6: "False claim against a healthy release of @stellar/stellar-sdk",
  7: "Nobody refutes the @nx/devkit claim within the window",
  8: "npm's signature with one changed character",
  9: "Unlock while the incident is open, two devices",
  10: "Unlock after the team closed the incident, two devices",
  11: "One guard raises panic",
  12: "Unapproved release of our own npm package",
  13: "Valid build record, but from another repository",
  14: "Release gate on a dependency with an open incident",
  15: "Hijacked build pipeline: the right record cancels the claim, a guard raises panic",
});

try {
  const { complete, text } = await (process.argv.includes("--offline") ? checkEvidence() : replay());
  if (!complete) process.exitCode = 1;
  console.log(`\n${text} in ${Math.round((Date.now() - started) / 1_000)} s`);
} catch (error) {
  console.error(`\nStopped: ${error.message}`);
  process.exitCode = 1;
}

function codesByName(errors) {
  return Object.fromEntries(Object.entries(errors).map(([code, e]) => [e.message, Number(code)]));
}

function expect(condition, message) {
  if (!condition) throw new Error(message);
}

/** The transaction has to be on the ledger, refused for the expected reason. */
function expectRefused(receipt, code) {
  const link = explorer.transaction(receipt.hash);
  expect(!receipt.succeeded, `went through, ${link}`);
  expect(receipt.errors.includes(code), `refused for another reason (${receipt.errors}), ${link}`);
  return link;
}

/** For a new registry with this run's short waiting times. */
function constructorArguments(npmKey) {
  const seconds = (value) => nativeToScVal(value, { type: "u64" });
  return [
    nativeToScVal(npmKey),
    nativeToScVal(publicKeyPoint(REKOR_KEY)),
    Address.fromString(XLM).toScVal(),
    seconds(APPROVAL_LAG),
    seconds(WINDOW),
    seconds(MAX_CERTIFICATE_AGE),
  ];
}

/** A key that signs the way npm does. */
function rehearsalKey() {
  const { publicKey, privateKey } = generateKeyPairSync("ec", { namedCurve: "P-256" });
  return {
    publicKey: publicKeyPoint(publicKey.export({ type: "spki", format: "der" }).toString("base64")),
    sign: (name, version, integrity) =>
      toRawSignature(sign("sha256", utf8(signedMessage(name, version, integrity)), privateKey)),
  };
}

async function replay() {
  const all = Array.from({ length: 15 }, (_, i) => i + 1);
  await part(all, attack);
  return summary();
}

async function attack() {
  console.log(
    "Fusebell on Stellar testnet, with fresh accounts.\n" +
      `Waiting times are shortened for this run: approvals ${APPROVAL_LAG} s instead of 15 min,\n` +
      `challenge window ${WINDOW} s instead of 30 min, payment queue ${QUEUE_DELAY} s instead of 24 h.\n`,
  );
  const npmKey = currentNpmKey();
  const hijacked = {
    ...hijackedReleases().find(({ name }) => name === "@nx/devkit"),
    // The number of github.com/nrwl/nx.
    repository: "100061716",
  };
  const healthy = builtReleases().find((r) => r.name === "@stellar/stellar-sdk");

  // team watches the hijacked package, other watches a healthy package. hunter is honest, liar is not.
  // `user` is the key that gets stolen. `victim` is the same user without Fusebell.
  // `maker` registers a package of their own. `customer` follows a package whose own build pipeline
  // is hijacked, and `reviewer` is that package's guard. `follower` watches a package that a thief
  // builds elsewhere, and `witness` reports it. What runs at once needs accounts of its own.
  const people = await createAccounts(13);
  const [team, other, hunter, liar, user, victim, thief, guard, maker] = people;
  const [customer, reviewer, follower, witness] = people.slice(9);

  let registry, policy, verifier, registryHash, vaultHash;
  await row(1, async () => {
    const uploads = await Promise.all([
      upload(team, "registry"),
      upload(hunter, "policy"),
      upload(user, "vault"),
      upload(liar, "verifier_ed25519"),
    ]);
    registryHash = uploads[0].wasmHash;
    vaultHash = uploads[2].wasmHash;
    [registry, policy, verifier] = await Promise.all([
      create(team, registryHash, constructorArguments(npmKey)),
      create(hunter, uploads[1].wasmHash, []),
      create(liar, uploads[3].wasmHash, []),
    ]);
    return {
      text: `${people.length} new accounts, all wasm files match SHA256SUMS`,
      link: explorer.contract(registry.address),
    };
  });
  if (!verifier) throw new Error("row 1 failed, and everything else needs its contracts");

  const client = (source) =>
    new registryContract.Client({
      contractId: registry.address,
      ...TESTNET,
      server,
      publicKey: source.publicKey(),
    });
  const call = async (source, method, args) => {
    const receipt = await sendCall(server, await client(source)[method](args), source);
    expect(receipt.succeeded, `${method} failed, ${explorer.transaction(receipt.hash)}`);
    return receipt;
  };
  const record = (release, owner) => ({ name: utf8(release.name), owner: owner.publicKey() });
  const watch = (release, owner, before) =>
    call(owner, "watch", {
      ...record(release, owner),
      repository: utf8(release.repository),
      baseline: buildBaseline([before]),
      fee: BOUNTY,
      window: BigInt(WINDOW),
    });
  /** Seals the evidence and returns the arguments that open it. */
  const seal = async (release, owner, source, salt = Uint8Array.from(randomBytes(32))) => {
    const { name, version, integrity, signature } = release;
    const parties = { owner: owner.publicKey(), hunter: source.publicKey() };
    const hash = sealHash({ name, version, signature, ...parties, salt });
    const { ledger } = await call(source, "seal", { hash });
    await nextLedger(server, ledger);
    return {
      ...record(release, owner),
      version: utf8(version),
      integrity: utf8(integrity),
      signature,
      hunter: source.publicKey(),
      salt,
      key_index: 0,
    };
  };

  // One that fails leaves the others alone.
  await Promise.all([
    part([2, 3, 5, 7, 9, 10, 11], protectedAccount),
    part([4], unprotectedAccount),
    part([6, 8, 15], falseClaim),
    part([12], ownPackage),
    part([13], otherRepository),
    part([14], releaseGate),
  ]);

  /** A vault with two devices and 5,000 XLM that follows one package, and what its owner does with it. */
  async function openVault(owner, watched, landlord) {
    const secondDevice = Keypair.random();
    const first = { kind: "delegated", address: owner.publicKey(), sign: owner };
    const second = {
      kind: "external",
      verifier: verifier.address,
      key: secondDevice.rawPublicKey(),
      sign: (digest) => secondDevice.sign(digest),
    };
    const settings = {
      registry: registry.address,
      packages: [watched],
      token: XLM,
      recipients: [landlord],
      dailyLimit: xlm(100),
      queueDelay: QUEUE_DELAY,
    };
    const args = vaultArguments({ signers: [first, second], policy: policy.address, settings });
    const { address: vault } = await create(owner, vaultHash, args);
    await send(owner, transfer(XLM, { from: owner.publicKey(), to: vault, amount: xlm(5_000) }));

    const prepare = async (source, operation, signers) => {
      const transaction = await prepareVaultCall(server, networkPassphrase, {
        vault,
        source: source.publicKey(),
        operation,
        signers,
      });
      transaction.sign(source);
      return transaction;
    };
    const run = async (...order) => {
      const receipt = await submit(server, await prepare(...order));
      const link = explorer.transaction(receipt.hash);
      expect(receipt.succeeded, `failed, ${link}`);
      return link;
    };
    const pay = (to, amount) => transfer(XLM, { from: vault, to, amount });
    return { vault, first, second, prepare, run, pay };
  }

  async function protectedAccount() {
    const watched = { name: hijacked.name, owner: team.publicKey() };
    const status = () => readRecord(server, registry.address, watched);
    await watch(hijacked, team, "21.4.1");

    const landlord = other.publicKey();
    const prepareRecord = async () => {
      await call(team, "fund", { ...record(hijacked, team), amount: xlm(500) });
      await call(team, "guards", { ...record(hijacked, team), list: [guard.publicKey()] });
    };
    const [{ vault, first, second, prepare, run, pay }] = await Promise.all([
      openVault(user, watched, landlord),
      prepareRecord(),
    ]);

    // The thief holds the user's key and announces the transfer, as the rules demand.
    const theft = { to: thief.publicKey(), amount: THEFT };
    await run(thief, queuePayment(vault, policy.address, theft), [first]);
    const [evidence] = await Promise.all([seal(hijacked, team, hunter), sleep(QUEUE_DELAY + 1)]);
    // Preparing runs the vault's rules, so this step fails unless the transfer is valid now.
    const stolen = await prepare(thief, pay(theft.to, theft.amount), [first]);

    let claimedAt;
    await row(2, async () => {
      const { hash, closedAt } = await call(hunter, "accuse", evidence);
      expect((await status()).pending === 1, "the claim is not pending");
      claimedAt = closedAt;
      return { text: "accepted, accounts are cautious", link: explorer.transaction(hash) };
    });
    if (!claimedAt) throw new Error("row 2 failed, and this one needs its claim");

    await Promise.all([
      row(3, async () => ({
        link: expectRefused(await submit(server, stolen), POLICY_ERROR.Caution),
        text: "refused",
      })),
      row(5, async () => ({
        link: await run(guard, pay(landlord, xlm(200)), [first]),
        text: "paid",
      })),
      sleep(WINDOW - (Date.now() - claimedAt) / 1_000),
    ]);

    // Signed while still allowed and sent after the incident, so the refusal is on the ledger.
    // Both name the count of a quiet day.
    const renewal = (incidents) => renewVault(vault, policy.address, incidents);
    const early = await prepare(user, renewal(0), [first, second]);
    const stale = await prepare(thief, renewal(0), [first, second]);
    await row(7, async () => {
      const settled = await settle(guard, { ...record(hijacked, team), version: utf8(hijacked.version) });
      const { count, open } = await status();
      expect(settled.returnValue === BOUNTY && count === 1 && open, "no incident or no bounty");
      return { text: "bounty paid, incident open", link: explorer.transaction(settled.hash) };
    });
    await row(9, async () => ({
      link: expectRefused(await submit(server, early), POLICY_ERROR.IncidentOpen),
      text: "refused",
    }));
    await row(10, async () => {
      await call(team, "clear", record(hijacked, team));
      expectRefused(await submit(server, stale), POLICY_ERROR.IncidentsChanged);
      return {
        link: await run(user, renewal((await status()).count), [first, second]),
        text: "unlocked, and an approval from before the incident is refused",
      };
    });
    await row(11, async () => {
      const payment = await prepare(user, pay(thief.publicKey(), xlm(10)), [first]);
      const { pot } = await status();
      const { hash } = await call(guard, "panic", {
        ...record(hijacked, team),
        guard: guard.publicKey(),
      });
      expectRefused(await submit(server, payment), POLICY_ERROR.Incident);
      const after = await status();
      expect(after.open && !after.paid && after.pot === pot, "the bounty was touched");
      return {
        text: "account locked, bounty still claimable",
        link: explorer.transaction(hash),
      };
    });
  }

  /** The ledger's clock may be a few seconds behind ours. */
  async function settle(source, args) {
    for (let attempt = 0; ; attempt++) {
      try {
        return await call(source, "settle", args);
      } catch (error) {
        const early =
          error instanceof CallRefused && error.errors.includes(REGISTRY_ERROR.ChallengeOpen);
        if (!early || attempt === 10) throw error;
        await sleep(2);
      }
    }
  }

  function unprotectedAccount() {
    return row(4, async () => {
      const theft = { from: victim.publicKey(), to: thief.publicKey(), amount: THEFT };
      const { hash } = await send(victim, transfer(XLM, theft));
      return { text: "the thief gets the money", link: explorer.transaction(hash) };
    });
  }

  async function falseClaim() {
    await watch(healthy, other, "17.4.0");
    const following = customerOfHealthy();
    // Its failure counts below, where the account is used.
    following.catch(() => {});
    const altered = { ...healthy, signature: Uint8Array.from(healthy.signature) };
    altered.signature[63] ^= 1;
    await call(other, "guards", { ...record(healthy, other), list: [reviewer.publicKey()] });
    const evidence = await seal(healthy, other, liar);
    const alteredEvidence = await seal(altered, other, liar, evidence.salt);

    await row(8, async () => {
      const { simulation } = await client(liar).accuse(alteredEvidence);
      expect(/Error\(Crypto/.test(simulation.error), "the contract did not reject the signature");
      const receipt = await submit(server, await alteredClaim(evidence, alteredEvidence));
      const link = explorer.transaction(receipt.hash);
      expect(!receipt.succeeded && !receipt.errors.length, `accepted or refused oddly, ${link}`);
      return { text: "refused", link };
    });
    await row(6, async () => {
      await call(liar, "accuse", evidence);
      const ref = { name: healthy.name, owner: other.publicKey() };
      const { pot: before } = await readRecord(server, registry.address, ref);
      const { hash, returnValue } = await call(other, "refute", {
        ...record(healthy, other),
        version: utf8(healthy.version),
        proof: healthy.proof,
        to: other.publicKey(),
      });
      const { count, pending, pot } = await readRecord(server, registry.address, ref);
      expect(!count && !pending, "the claim left a trace");
      expect(returnValue === BOUNTY / 2n && pot - before === BOUNTY / 2n, "the deposit was not split");
      return {
        text: `${healthy.version}: cancelled, half of the deposit paid out, half in the bounty`,
        link: explorer.transaction(hash),
      };
    });
    await hijackedPipeline(await following);
  }

  /** An account that follows the healthy package, with a theft that its thief has announced. */
  async function customerOfHealthy() {
    const ref = { name: healthy.name, owner: other.publicKey() };
    const account = await openVault(customer, ref, team.publicKey());
    const theft = { to: thief.publicKey(), amount: THEFT };
    await account.run(customer, queuePayment(account.vault, policy.address, theft), [account.first]);
    return { ...account, theft, announcedAt: Date.now() };
  }

  /**
   * A thief who controls a package's own pipeline gets the right build record, so it refutes a true
   * claim as it refuted the false one above. The SDK's healthy release stands in for the bad one.
   */
  function hijackedPipeline({ first, prepare, run, pay, theft, announcedAt }) {
    return row(15, async () => {
      await sleep(QUEUE_DELAY + 1 - (Date.now() - announcedAt) / 1_000);
      // Preparing fails unless the transfer is valid now, so the claim's lock is gone.
      const stolen = await prepare(customer, pay(theft.to, theft.amount), [first]);
      await call(reviewer, "panic", { ...record(healthy, other), guard: reviewer.publicKey() });
      const link = expectRefused(await submit(server, stolen), POLICY_ERROR.Incident);
      await run(customer, pay(team.publicKey(), xlm(200)), [first]);
      return { text: "thief refused, a saved recipient still paid", link };
    });
  }

  /** A thief who builds in a repository of their own gets a valid record too. */
  function otherRepository() {
    return row(13, async () => {
      // To this rule, the real builder of the SDK is a stranger: it expects github.com/nrwl/nx.
      const release = { ...healthy, repository: hijacked.repository };
      await watch(release, follower, "17.4.0");
      await call(follower, "fund", { ...record(release, follower), amount: BOUNTY });
      const { closedAt } = await call(witness, "accuse", await seal(release, follower, witness));
      const target = { ...record(release, follower), version: utf8(release.version) };
      const refutation = { ...target, proof: healthy.proof, to: other.publicKey() };
      const { simulation } = await client(other).refute(refutation);
      const refusal = `Error(Contract, #${REGISTRY_ERROR.InvalidBuildProof})`;
      expect(simulation.error?.includes(refusal), "the record counted");
      await sleep(WINDOW - (Date.now() - closedAt) / 1_000);
      const settled = await settle(witness, target);
      expect(settled.returnValue === BOUNTY, "no bounty");
      return { text: "does not count, bounty paid", link: explorer.transaction(settled.hash) };
    });
  }

  /**
   * What `fusebell gate` says about a dependency whose own team registered it. Only npm can sign the
   * guard release that a team registers with, so this row has a registry with a key of our own.
   */
  function releaseGate() {
    return row(14, async () => {
      const npm = rehearsalKey();
      const { address } = await create(maker, registryHash, constructorArguments(npm.publicKey));
      const publicKey = maker.publicKey();
      const client = new registryContract.Client({ contractId: address, ...TESTNET, server, publicKey });
      const call = async (method, args) => sendCall(server, await client[method](args), maker);
      const { name, integrity } = healthy;
      const version = guardVersion(publicKey);
      await call("claim", {
        name: utf8(name),
        version: utf8(version),
        integrity: utf8(integrity),
        signature: npm.sign(name, version, integrity),
        baseline: buildBaseline(["17.4.0"]),
        fee: BOUNTY,
      });
      const own = record(healthy, maker);
      await call("guards", { ...own, list: [publicKey] });
      const { hash } = await call("panic", { ...own, guard: publicKey });

      const { allVersions, ...pkg } = await getPackage(name);
      const registered = { ...pkg, allVersions: [...allVersions, version] };
      const gate = () => judgeRegistered(server, address, [{ name, version: "17.4.0" }], [registered]);
      const { reasons } = await gate();
      expect(reasons.length === 1 && reasons[0].kind === "open", "it did not stop");
      await call("clear", own);
      const closed = await gate();
      expect(!closed.reasons.length && closed.approved.length, "it still stops");
      return {
        text: "stops, and passes once the team closes it (rehearsed with a test key as npm's)",
        link: explorer.transaction(hash),
      };
    });
  }

  /**
   * A call that fails in simulation cannot be sent the usual way. This takes the valid claim and
   * swaps in the altered signature and its seal, so the refusal is visible on the ledger.
   */
  async function alteredClaim(evidence, alteredEvidence) {
    const { built } = await client(liar).accuse(evidence);
    const sealOf = ({ signature, owner, salt }) =>
      toHex(sealHash({ ...healthy, signature, owner, salt, hunter: liar.publicKey() }));
    const envelope = toHex(fromBase64(built.toXDR()))
      .replaceAll(toHex(evidence.signature), toHex(alteredEvidence.signature))
      .replaceAll(sealOf(evidence), sealOf(alteredEvidence));
    const transaction = TransactionBuilder.fromXDR(
      toBase64(fromHex(envelope)),
      networkPassphrase,
    );
    transaction.sign(liar);
    return transaction;
  }

  function ownPackage() {
    return row(12, async () => {
      const file = new URL("../docs/evidence.json", import.meta.url);
      const main = existsSync(file) && JSON.parse(readFileSync(file, "utf8"));
      expect(main?.ownPackage, "docs/evidence.json does not contain the incident yet");
      const { registry, name, owner, version, integrity, signature, transaction } = main.ownPackage;
      const release = { name, version, integrity };
      const genuine = await verifyNpmSignature(npmKey, release, fromHex(signature));
      expect(genuine, "npm did not sign this release");
      const ref = { name, owner };
      const { count } = await readRecord(server, registry, ref);
      const state = (await readReleases(server, registry, ref, [version])).get(version);
      expect(count > 0 && state.violation, "the registry has no such incident");
      return {
        text: `${name} ${version} is on record, reported by our hosted watcher`,
        link: explorer.transaction(transaction),
      };
    });
  }
}

/** Without a network: checks every stored signature and record with the contract's own rules. */
async function checkEvidence() {
  const { keys, releases } = npmSignatures();
  const verify = (release) => verifyNpmSignature(keys[release.key ?? 1], release, release.signature);
  const count = (outcomes) => outcomes.filter(Boolean).length;

  const genuine = count(await Promise.all(releases.map(verify)));
  const altered = releases.map((release) => {
    const signature = Uint8Array.from(release.signature);
    signature[63] ^= 1;
    return { ...release, signature };
  });
  const accepted = count(await Promise.all(altered.map(verify)));
  const hijacked = hijackedReleases();
  const signed = count(await Promise.all(hijacked.map(verify)));
  // npm signed two of these releases twice.
  const malicious = new Set(hijacked.map(({ name, version }) => `${name}@${version}`)).size;
  const recorded = recordedReleases();
  const rekor = publicKeyPoint(REKOR_KEY);
  const proven = count(await Promise.all(recorded.map((r) => verifyTimeProof(r, r.timeProof, rekor))));

  const lines = [
    [genuine === releases.length, `${genuine} of ${releases.length} real npm signatures accepted`],
    [accepted === 0, `${altered.length - accepted} of ${altered.length} altered signatures refused`],
    [
      signed === hijacked.length,
      `${signed} of ${hijacked.length} npm signatures on ${malicious} malicious releases accepted`,
    ],
    [proven === recorded.length, `${proven} of ${recorded.length} publish records verified`],
  ];
  lines.forEach(([passed, text]) => {
    console.log(`${passed ? "PASS" : "FAIL"}  ${text}`);
  });
  console.log("\nNot tried offline: contracts, bounties, accounts and transfers on Stellar.");
  const passed = count(lines.map(([passed]) => passed));
  return { complete: passed === lines.length, text: `${passed} of ${lines.length} passed` };
}
