use soroban_sdk::{contracterror, contracttype, Address, Bytes, BytesN, Vec};

#[contracterror]
#[derive(Copy, Clone, Debug, PartialEq, Eq)]
#[repr(u32)]
pub enum Error {
    /// No record exists for this package and owner.
    NotRegistered = 1,
    AlreadyRegistered = 2,
    /// The call belongs to the other rule: own package or dependency.
    WrongMode = 3,
    InvalidName = 4,
    InvalidVersion = 5,
    InvalidIntegrity = 6,
    InvalidAmount = 7,
    InvalidPeriod = 8,
    /// The baseline is not a strictly ascending list of 16-byte digests.
    InvalidBaseline = 9,
    /// The claimed version is not `0.0.0-guard.<owner address>`.
    InvalidGuardVersion = 10,
    UnknownKey = 11,
    TooManyEntries = 12,
    /// The release predates the record, was approved in time, or is already settled.
    NotReportable = 13,
    AlreadyClosed = 14,
    SealNotFound = 15,
    /// A seal can be opened from the next ledger on.
    SealTooFresh = 16,
    InvalidTimeProof = 17,
    ClaimNotFound = 18,
    ClaimPending = 19,
    ChallengeOpen = 20,
    IncidentOpen = 21,
    NoIncident = 22,
    NotGuard = 23,
    NoticeRequired = 24,
    NothingOwed = 25,
    InvalidRepository = 26,
    /// Not this file, not this repository, or not a build GitHub vouched for.
    InvalidBuildProof = 27,
    /// The build's certificate is too old, or younger than the claim.
    CertificateAge = 28,
    /// The owner ended this rule.
    Retired = 29,
    /// Another file has an approval that already counts. `revoke` it first.
    ApprovalCounts = 30,
    NotApproved = 31,
    /// The registry cannot be paid by itself.
    InvalidReceiver = 32,
}

/// Fixed at deployment. There is no admin and no upgrade path.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Config {
    /// npm's P-256 release signing key, uncompressed.
    pub npm_key: BytesN<65>,
    /// Sigstore Rekor's P-256 log key, uncompressed.
    pub rekor_key: BytesN<65>,
    /// Token used for bounties and deposits.
    pub token: Address,
    /// Seconds an approval needs before it counts.
    pub approval_lag: u64,
    /// Shortest challenge window a dependency rule may choose.
    pub min_window: u64,
    /// Oldest certificate, in seconds, that proves a build.
    pub max_certificate_age: u64,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Mode {
    /// Rule A: the team approves every release of its own package.
    Own,
    /// Rule B: one GitHub repository builds every release. Holds the challenge window and the
    /// repository's number, which survives a rename and never belongs to anyone else.
    Dependency(u64, Bytes),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Rule {
    pub mode: Mode,
    /// Paid once per incident. Also the deposit a claim has to bring.
    pub fee: i128,
}

/// Everything an account needs during a payment, kept in one ledger entry.
#[contracttype]
#[derive(Clone, Debug, Default, PartialEq, Eq)]
pub struct Status {
    /// Proven incidents. Never decreases.
    pub count: u32,
    pub open: bool,
    /// Whether the bounty of the open incident is already spent.
    pub paid: bool,
    /// Claims still inside their challenge window.
    pub pending: u32,
    /// Whether the owner ended this rule. It takes no new claims, for good.
    pub retired: bool,
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub enum Release {
    /// Approval time and the only content it covers.
    Approved(u64, Bytes),
    /// Proven to be unauthorised. Never earns a bounty again.
    Violation,
    /// The package's own repository built this file, or it registered the package.
    Sound(Bytes),
}

#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Claim {
    pub at: u64,
    pub integrity: Bytes,
    pub hunter: Address,
    pub deposit: i128,
}

/// A Sigstore Rekor v1 entry for npm's publish attestation. See `time_proof.rs`.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct TimeProof {
    /// SHA-256 of the DSSE envelope, lowercase hex.
    pub envelope_hash: Bytes,
    /// npm's DSSE signature, base64.
    pub dsse_signature: Bytes,
    pub integrated_time: u64,
    pub log_index: u64,
    /// Rekor's signed entry timestamp as `r || s`.
    pub signed_entry_timestamp: BytesN<64>,
}

/// A release's build attestation, as npm serves it.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct BuildProof {
    /// Which certificate log stamped it. 0 is the one built in, the others are the record's own.
    pub log: u32,
    /// The signed part of the build's certificate, without the log's own stamp.
    pub certificate: Bytes,
    /// When the log stamped it, in milliseconds.
    pub logged_at: u64,
    /// The log's stamp as `r || s`.
    pub log_signature: BytesN<64>,
    /// The build statement npm shows for the release.
    pub statement: Bytes,
    /// The build's signature over the statement as `r || s`.
    pub signature: BytesN<64>,
}

/// A later npm signing key, accepted for one record.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExtraKey {
    pub key: BytesN<65>,
    /// When it starts to count.
    pub since: u64,
}

/// A later certificate log of Sigstore, accepted for one record.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct ExtraLog {
    /// The log's P-256 key, uncompressed.
    pub key: BytesN<65>,
    /// SHA-256 of the public key of the authority whose certificates it stamps.
    pub issuer: BytesN<32>,
    /// When it starts to count.
    pub since: u64,
}

/// Full view of one record, for the site and the CLI.
#[contracttype]
#[derive(Clone, Debug, PartialEq, Eq)]
pub struct Record {
    pub rule: Rule,
    pub status: Status,
    pub pot: i128,
    /// When the owner announced the withdrawal, if they did.
    pub leaving: Option<u64>,
    pub guards: Vec<Address>,
    pub extra_keys: Vec<ExtraKey>,
    /// Whoever holds a key in here can refute any claim about this record.
    pub logs: Vec<ExtraLog>,
}
