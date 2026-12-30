use soroban_sdk::{contractevent, Address, Bytes, BytesN};

#[contractevent]
pub struct Claimed {
    #[topic]
    pub id: BytesN<32>,
    pub name: Bytes,
    pub owner: Address,
    pub fee: i128,
}

#[contractevent]
pub struct Watched {
    #[topic]
    pub id: BytesN<32>,
    pub name: Bytes,
    pub owner: Address,
    pub fee: i128,
    pub window: u64,
    pub repository: Bytes,
}

#[contractevent]
pub struct Approved {
    #[topic]
    pub id: BytesN<32>,
    pub version: Bytes,
    pub integrity: Bytes,
}

#[contractevent]
pub struct Revoked {
    #[topic]
    pub id: BytesN<32>,
    pub version: Bytes,
}

#[contractevent]
pub struct Sealed {
    #[topic]
    pub hash: BytesN<32>,
}

#[contractevent]
pub struct Reported {
    #[topic]
    pub id: BytesN<32>,
    pub version: Bytes,
    pub integrity: Bytes,
    pub hunter: Address,
    pub paid: i128,
}

#[contractevent]
pub struct Accused {
    #[topic]
    pub id: BytesN<32>,
    pub version: Bytes,
    pub integrity: Bytes,
    pub hunter: Address,
    pub deposit: i128,
}

#[contractevent]
pub struct Refuted {
    #[topic]
    pub id: BytesN<32>,
    pub version: Bytes,
    pub to: Address,
    pub paid: i128,
    /// The rest of the deposit, now part of the bounty.
    pub kept: i128,
}

#[contractevent]
pub struct BuildRecorded {
    #[topic]
    pub id: BytesN<32>,
    pub version: Bytes,
    pub integrity: Bytes,
}

#[contractevent]
pub struct Settled {
    #[topic]
    pub id: BytesN<32>,
    pub version: Bytes,
    pub hunter: Address,
    /// Bounty that reached the hunter.
    pub paid: i128,
    /// Bounty and deposit that wait for `collect`, because the hunter could not receive them.
    pub owed: i128,
}

#[contractevent]
pub struct Collected {
    #[topic]
    pub hunter: Address,
    pub amount: i128,
}

#[contractevent]
pub struct Panicked {
    #[topic]
    pub id: BytesN<32>,
    pub guard: Address,
}

#[contractevent]
pub struct Cleared {
    #[topic]
    pub id: BytesN<32>,
}

#[contractevent]
pub struct Funded {
    #[topic]
    pub id: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
pub struct Leaving {
    #[topic]
    pub id: BytesN<32>,
}

#[contractevent]
pub struct Withdrawn {
    #[topic]
    pub id: BytesN<32>,
    pub amount: i128,
}

#[contractevent]
pub struct RuleRetired {
    #[topic]
    pub id: BytesN<32>,
}

#[contractevent]
pub struct GuardsSet {
    #[topic]
    pub id: BytesN<32>,
    pub count: u32,
}

#[contractevent]
pub struct LogAdded {
    #[topic]
    pub id: BytesN<32>,
    pub key: BytesN<65>,
    pub issuer: BytesN<32>,
}

#[contractevent]
pub struct KeyAdded {
    #[topic]
    pub id: BytesN<32>,
    pub key: BytesN<65>,
}
