# Evidence

Everything here happened on Stellar testnet and can be repeated. Raw data: [evidence.json](evidence.json), signed copies of all transactions in [transactions.json](transactions.json), [dependency-rule.json](measurements/dependency-rule.json) and the [test data](../contracts/registry/testdata).

## Transactions

The main registry, with its real waiting times: 30 minutes to disprove a claim, 24 hours for a queued payment.

<!-- transactions -->
| What happened | Transaction |
|---|---|
| Accounts ready, the theft is still valid | [`cb42380a`](https://stellar.expert/explorer/testnet/tx/cb42380a3eed84a2b6e54a80de9c172a1320b2e2e117541f2ab6ac565e9a1f51) |
| npm's real signature on axios 1.14.1 claimed | [`647e322c`](https://stellar.expert/explorer/testnet/tx/647e322c6c810bff3f703bcd71a57da738a86cf2f5f0b3ed873f2601e689f317) |
| Thief's transfer from the vault, refused | [`f85141bf`](https://stellar.expert/explorer/testnet/tx/f85141bf9b139590130bf69986afa6fbabb37d854ffacea330eff0ac4b906ce1) |
| Same theft without Fusebell, paid | [`bcdab4ae`](https://stellar.expert/explorer/testnet/tx/bcdab4ae6ef9db316e0ced93a9956e221b68f975f8334ce8cf82570e91269d33) |
| Rent to a saved recipient during the lock, paid | [`ba5077ad`](https://stellar.expert/explorer/testnet/tx/ba5077adf7f3d9ae958f9f6920dbfdf11d6248a1c7781688b7821e4d99baae3c) |
| Claim settled after 30 minutes, bot paid | [`f553e8cd`](https://stellar.expert/explorer/testnet/tx/f553e8cd18964a7c708ac81244e2e8eb1fd3d92f018f8b3412f53e577ad54974) |
| False claim against a healthy release | [`e8037d54`](https://stellar.expert/explorer/testnet/tx/e8037d54d9b9c6657b72aac8c7982b9b053d9eda589ea420af39c21ea7849aae) |
| The false claim refuted, deposit lost | [`0930639f`](https://stellar.expert/explorer/testnet/tx/0930639f1547302f9c5393c1e52e466b19757480a1b1bcbaebbcb665b273d05b) |
| Unapproved release of our own package reported | [`3b57ab50`](https://stellar.expert/explorer/testnet/tx/3b57ab504d7acea71be074d22c75e1377dc4a5e79c1132a2aa535465557bbd87) |
<!-- /transactions -->

`npm run evidence` made all but the last one. `npm run judge` repeats them with new accounts and shorter waiting times, and prints a link for each.

The axios release was deleted from npm long ago. We use its public name, version, digest and signature, never its files.

**What this does not show.** The vaults, the thief and the bots in these transactions are ours. The npm signatures and publish records are real.

## Our own package

[`fusebell-demo-wallet`](https://www.npmjs.com/package/fusebell-demo-wallet) belongs to our team account on Stellar. Two members approved version 1.0.0 at 00:05:13 UTC on 24 December 2026. An approval counts after 15 minutes. The release was published by mistake before that.

npm lists it since 00:10:53. The hosted watcher sealed npm's signature at 00:10:58 and reported it at 00:11:08, 14 seconds after npm's own time. Nobody had started it by hand. It wakes once a minute, so other releases can take a minute longer. npm had accepted the upload about three minutes before it listed the release. We do not count that time, because no watcher can see the release before npm lists it.

## Cost

This proof took three transactions: 0.0007 XLM to seal it, 0.0347 to claim and 0.0155 to settle, together 0.05 XLM. The bot sent the first two. Anyone may send the last one, and here another account did. The bot got its deposit back and 50 XLM as the bounty.

## Signatures

The contract's own check runs over 2,016 real signatures from npm, made with its current and its retired key. Then each is tried again four times, with one changed character in the name, the version, the digest or the signature: 8,064 altered copies.

```sh
cargo test -p fusebell-registry bulk -- --nocapture
npm run judge -- --offline     # the signatures again, without Rust
```

## False alarms

How often would the dependency rule have accused a healthy release?

- **Packages.** 71 packages, chosen for their downloads and their use in wallets, not for their result. The list is in [the script](../scripts/measure/dependency-rule.mjs).
- **Releases.** Up to 50 latest stable releases of each, counted from its first one with a publish record: 1,066 in all.
- **Offered.** Fusebell offers the rule from 90% coverage and ten releases on. 27 packages pass, with 827 releases.
- **Result.** 4 of these 827 releases have no publish record, which is 0.5%. Each would have been a false alarm.

Measured on 23 December 2026 (UTC). Repeat it with `npm run build && node scripts/measure/dependency-rule.mjs`. The numbers move as packages publish.

**Limits.** The rate is measured on past releases of the packages that pass the bar, so it is low partly by selection. It says nothing about packages outside the list. Hijacked releases that npm deleted are not counted.
