# 0002: A dependency has to come from its own repository

Date: 2026-12-25

**Before.** The dependency rule asked whether a release carries npm's signed publish record. A thief who may publish a package can also publish it from a GitHub repository of their own. npm gives that release a valid record as well, so a claim against it could be refuted. In October 2026 [researchers showed such a release](https://helpnetsecurity.com/2026/10/13/slugfest-npm-trusted-publishing-flaw): its record was valid and named the attacker's repository. npm has closed the way they used.

**Now.** A team names the repository that builds the package. Only the build record of that repository refutes a claim.

| Decision | Reason |
|---|---|
| The rule holds GitHub's number for the repository, not its name | A name can be left behind by a rename and taken by someone else. The number stays with the repository. Of the 27 packages where the rule is offered, three had their repository renamed and none ever changed its number |
| The contract checks the stamp of Sigstore's certificate log, not the signature of its certificate authority | The authority signs with P-384, which the network cannot verify natively. Its log countersigns every certificate with P-256 and accepts only what the authority issued |
| The log's key and the authority's key hash are constants in the code | They are part of what a user trusts, so they are visible in the source. Both match Sigstore's [published root](https://github.com/sigstore/root-signing/blob/main/targets/trusted_root.json) |
| The certificate must say that GitHub vouched for the build | GitLab numbers its projects too, so a number alone says nothing |
| The statement is compared byte by byte up to the build's details | It names the package, the version and the file. The contract reads no JSON |
| A record in the format of 2023 does not count | npm's first builds used another statement. Two of 827 releases have one. Reading both would double the code that a claim depends on |
| The watcher looks at the repository before anything else in a record | Otherwise a thief could publish with a valid but unusual record, and the watcher would call it unreadable and stay silent |
| The second member's computer asks npm which repository built the newest release | The number alone means nothing to a person. If it differs from the one in the transaction, `fusebell sign` refuses |

**What stays the same.** The account policy, the vault and both verifiers. An approval that came too late is still exposed by Sigstore's Rekor log.

**Tried on npm.** We [released a package of ours from another repository](../EVIDENCE.md#a-release-from-another-repository). npm called its record valid, the contract refused it.

**Limits.**

- Whoever can publish from the package's own repository gets the right record.
- A package that moves to a new repository needs a new record under another team account.
- If Sigstore replaces its certificate log or its authority's key, new releases can no longer be defended on this registry. The watcher reports `degraded` and never claims a release whose own record it cannot check.
