/** Replaces `fetch` with fixed npm answers. The key and the 1.14.0 signature are real. */
const keyid = "SHA256:DhQ8wR5APBvFHLF/+Tc+AYvPOdTpcIDqOhxsBHRwC7U";
const key =
  "MFkwEwYHKoZIzj0CAQYIKoZIzj0DAQcDQgAEY6Ya7W++7aUPzvMTrezH6Ycx3c+HOKYCcNGybJZSCJq/fd7Qa8uuAKtdIkUQtQiEKERhAmE5lMMJhP8OkDOa2g==";
const dist = {
  integrity:
    "sha512-3Y8yrqLSwjuzpXuZ0oIYZ/XGgLwUIBU3uLvbcpb0pidD9ctpShJd43KSlEEkVQg6DS0G9NKyzOvBfUtDKEyHvQ==",
  signatures: [
    {
      keyid,
      sig: "MEUCICrfrHnxo5SHAgrscf3J186Z2EmJ17/Dcx2mnjj1EaInAiEAjLgX56RFOfrWWHOQCuXM35aLCx9yLXn254meREnDj+E=",
    },
  ],
};
const answers = {
  "-/npm/v1/keys": { keys: [{ keyid, key, expires: null }] },
  axios: {
    name: "axios",
    "dist-tags": { latest: "1.15.0" },
    maintainers: [{ name: "alice" }, { name: "bob" }],
    time: {
      created: "2014-01-01T00:00:00.000Z",
      "1.14.0": "2026-03-27T00:00:00.000Z",
      "1.14.1": "2026-03-31T00:21:00.000Z",
      "1.15.0": "2026-04-02T00:00:00.000Z",
    },
    versions: {
      "1.14.0": {
        name: "axios",
        version: "1.14.0",
        _npmUser: { name: "alice" },
        dist: { ...dist, attestations: {} },
      },
      // The signature of another version, from a publisher with a hostile name.
      "1.15.0": { name: "axios", version: "1.15.0", _npmUser: { name: "\u001b[31mbob" }, dist },
    },
  },
};

globalThis.fetch = async (url) => {
  const answer = answers[String(url).replace("https://registry.npmjs.org/", "")];
  return answer ? Response.json(answer) : new Response("{}", { status: 404 });
};
