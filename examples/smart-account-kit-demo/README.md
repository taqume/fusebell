# Fusebell in Smart Account Kit's demo wallet

`kit-demo.patch` adds Fusebell to the list of policies in the demo wallet of [Smart Account Kit](https://github.com/stellar/smart-account-kit). It applies to commit `378d53d` of `stellar/smart-account-kit`, and it is 25 lines of code and the package `fusebell`. The wallet follows `@stellar/stellar-sdk`, which we already registered and watch, so it needs no team, bounty or watcher of its own.

We made this patch. It is not part of the kit. Testnet only.

## Run it

You need Node 22.12 or later, pnpm 10 and the [Stellar CLI](https://developers.stellar.org/docs/tools/cli). Start in the folder that holds your copy of `fusebell`.

```sh
git clone https://github.com/stellar/smart-account-kit
cd smart-account-kit
git checkout 378d53d
git apply ../fusebell/examples/smart-account-kit-demo/kit-demo.patch
pnpm install
pnpm build
```

**Pay the network fees yourself.** The kit's fee sponsor accepts only the kit's own site, so a copy on your computer needs an account that pays. Make a throwaway one with test money, and leave the sponsor's address empty:

```sh
stellar keys generate kit-demo --network testnet --fund
printf 'VITE_RELAYER_URL=\nVITE_DEPLOYER_SECRET=%s\n' "$(stellar keys secret kit-demo)" > demo/.env
```

Then give the kit that key. In `demo/src/hooks/useKit.ts`, add one line below `relayerUrl`:

```ts
deployerSecret: import.meta.env.VITE_DEPLOYER_SECRET,
```

The key ends up in the page, so never use one that holds real money, and do not publish this build.

```sh
pnpm --filter smart-account-kit-demo dev
```

## Try it

Open `http://localhost:5173`.

1. **Create Wallet**, then **Fund Wallet (Testnet)**.
2. Open the rule under **Context Rules** and press **Edit Rule**. Add a signer under **New Passkey** and press **Update Rule**. For real protection, this passkey belongs on another device.
3. Open **Edit Rule** again, add the policy **Fusebell** and press **Update Rule**. Tick both passkeys to sign.
4. Send 10 XLM and choose one passkey: paid.
5. Send 500 XLM and choose one passkey: refused, because it is above the daily limit of 100 XLM. The demo's log shows `Re-simulation failed`.
6. Send 500 XLM and choose both: paid.

[Our own run](../../docs/EVIDENCE.md#other-wallets-accounts) has the transactions.
