//! npm's and Sigstore's real signatures, and what happens when one byte changes.
use super::fixtures::*;
use super::std::{panic, string::String, thread, vec::Vec as StdVec};
use crate::{evidence, storage, time_proof, Error, Mode, Rule};
use soroban_sdk::{contract, contractimpl, Address, Bytes, BytesN, Env};

/// A Rule A record for a real package. Its owner cannot publish a guard release for us, so the
/// record is written directly.
fn own_record(s: &Setup, name: &str) -> Address {
    let owner = Address::from_str(&s.e, OWNER);
    s.e.as_contract(&s.address, || {
        let id = evidence::record_id(&s.e, &s.b(name), &owner);
        let mode = Mode::Own;
        storage::create(&s.e, &id, &Rule { mode, fee: FEE }, &Bytes::new(&s.e)).unwrap();
    });
    s.endow(name, &owner);
    owner
}

#[test]
fn every_known_hijack_pays() {
    let releases = hijacked();
    assert_eq!(releases.len(), 22);
    for bad in releases {
        let s = Setup::real();
        let owner = own_record(&s, bad.name);
        let result = s.seal_and_report(&bad, &owner, 1);
        assert_eq!(result, Ok(FEE), "{}@{}", bad.name, bad.version);
        assert_eq!(s.state(bad.name, &owner), (1, true, false));
    }
}

#[test]
fn one_changed_byte_pays_nothing() {
    for mut forged in hijacked() {
        forged.signature[40] ^= 1;
        let s = Setup::real();
        let owner = own_record(&s, forged.name);
        assert_eq!(s.seal_and_report(&forged, &owner, 1), Err(Failure::Trap));
        assert_eq!(s.balance(&s.hunter), 1000);
        assert_eq!(s.state(forged.name, &owner), (0, false, false));
    }
}

#[test]
fn anyone_can_test_a_signature_without_a_record() {
    let s = Setup::real();
    let verify = |r: &Signed| {
        let signature = BytesN::from_array(&s.e, &r.signature);
        flatten(
            s.client()
                .try_verify(&s.b(r.name), &s.b(r.version), &s.b(r.integrity), &signature),
        )
    };
    let mut release = axios();
    assert_eq!(verify(&release), Ok(()));
    release.signature[63] ^= 1;
    assert_eq!(verify(&release), Err(Failure::Trap));
    let mut other_file = axios();
    other_file.version = "1.14.0";
    assert_eq!(verify(&other_file), Err(Failure::Trap));
}

/// npm served two valid signatures for this release.
fn twice_signed() -> [Signed; 2] {
    let first = healthy().remove(0).0;
    assert_eq!(
        (first.name, first.version),
        ("@stellar/stellar-sdk", "17.5.0")
    );
    let mut second = first;
    second.signature = hex("37fbc0bdc7d4490337321ff4578e983311619068ba92a600d807734ad990a2274989dad597e58b180bcc587e54ddb6b9b66b7aa3725a1d6aacccda94b68b94e1");
    [first, second]
}

#[test]
fn two_npm_signatures_are_one_incident() {
    let [first, second] = twice_signed();
    let s = Setup::real();
    let owner = own_record(&s, first.name);
    s.seal(&first, &owner, &s.hunter, 1);
    s.seal(&second, &owner, &s.hunter, 2);
    s.advance(5);
    let report = |r, salt| s.report(r, &owner, &s.hunter, salt, 0, None);
    assert_eq!(report(&first, 1), Ok(FEE));
    assert_eq!(report(&second, 2), fails(Error::NotReportable));

    let s = Setup::real();
    let owner = own_record(&s, second.name);
    assert_eq!(s.seal_and_report(&second, &owner, 1), Ok(FEE));
}

/// `n - s` is the other valid form of an ECDSA signature. The network accepts only the low one,
/// so nobody can turn one signature into two.
#[test]
fn high_s_signatures_are_refused() {
    for mut release in twice_signed() {
        let low = p256::ecdsa::Signature::from_slice(&release.signature).unwrap();
        let (r, s) = low.split_scalars();
        let high = p256::ecdsa::Signature::from_scalars(r, -*s).unwrap();
        release.signature = high.to_bytes().into();
        let s = Setup::real();
        let owner = own_record(&s, release.name);
        assert_eq!(s.seal_and_report(&release, &owner, 1), Err(Failure::Trap));
    }
}

/// Approves a real release `offset` seconds from its logged publication and reports it two days
/// later.
fn report_with_approval(
    index: usize,
    offset: i64,
    proof: Option<&[&str]>,
) -> Result<i128, Failure> {
    use soroban_sdk::testutils::Ledger;
    let (release, record) = healthy().remove(index);
    let published: i64 = record[2].parse().unwrap();
    let s = Setup::real();
    let owner = own_record(&s, release.name);
    s.e.ledger().set_timestamp((published + offset) as u64);
    let (name, version) = (s.b(release.name), s.b(release.version));
    s.client()
        .approve(&name, &owner, &version, &s.b(release.integrity));
    s.advance(2 * 86_400);
    s.seal(&release, &owner, &s.hunter, 1);
    s.advance(5);
    let proof = proof.map(|fields| time_proof(&s.e, fields));
    s.report(&release, &owner, &s.hunter, 1, 0, proof)
}

#[test]
fn sigstores_clock_exposes_late_approvals() {
    for (i, (_, record)) in healthy().iter().enumerate() {
        let proof = Some(record.as_slice());
        let unnoticed = report_with_approval(i, 3600, None);
        assert_eq!(unnoticed, fails(Error::NotReportable));
        assert_eq!(report_with_approval(i, 3600, proof), Ok(FEE));
        assert_eq!(report_with_approval(i, -600, proof), Ok(FEE));
        let in_time = report_with_approval(i, -1000, proof);
        assert_eq!(in_time, fails(Error::NotReportable));
    }
}

#[test]
fn altered_time_proofs_are_refused() {
    let zeros = "0".repeat(64);
    for (i, (_, record)) in healthy().iter().enumerate() {
        for (field, value) in [(0, zeros.as_str()), (2, "1700000000"), (3, "1")] {
            let mut altered = record.clone();
            altered[field] = value;
            let result = report_with_approval(i, -1000, Some(&altered));
            assert_eq!(result, Err(Failure::Trap));
        }
        let mut malformed = record.clone();
        malformed[1] = "\"}";
        let result = report_with_approval(i, -1000, Some(&malformed));
        assert_eq!(result, fails(Error::InvalidTimeProof));
    }
}

/// The text builder must fit the longest inputs the contract accepts.
#[test]
fn longest_name_and_version_fit_the_time_proof() {
    let s = Setup::real();
    let (release, record) = healthy().remove(0);
    let (name, version) = ("n".repeat(214), "1".repeat(128));
    let mut proof = time_proof(&s.e, &record);
    proof.dsse_signature = s.b(&"A".repeat(100));
    proof.log_index = u64::MAX;
    proof.integrated_time = u64::MAX;
    evidence::check_name(&s.b(&name)).unwrap();
    evidence::check_version(&s.b(&version)).unwrap();
    let text = panic::catch_unwind(panic::AssertUnwindSafe(|| {
        let key = s.client().config().rekor_key;
        let integrity = s.b(release.integrity);
        time_proof::verify(&s.e, &key, &s.b(&name), &s.b(&version), &integrity, &proof)
    }));
    let message = text.unwrap_err();
    let message = message.downcast_ref::<String>().unwrap();
    assert!(message.contains("Crypto"), "failed early: {message}");
}

#[contract]
struct SignatureCheck;

#[contractimpl]
impl SignatureCheck {
    pub fn check(
        e: Env,
        key: BytesN<65>,
        name: Bytes,
        version: Bytes,
        integrity: Bytes,
        signature: BytesN<64>,
    ) {
        evidence::verify_npm_signature(&e, &key, &name, &version, &integrity, &signature);
    }
}

/// Changes one character, keeping the length.
fn alter(text: &str, at: usize) -> String {
    let mut out = text.as_bytes().to_vec();
    let at = at % out.len();
    out[at] = if out[at] == b'7' { b'8' } else { b'7' };
    String::from_utf8(out).unwrap()
}

/// 2,016 real signatures pass. The same ones with a changed name, version, digest or signature
/// do not.
#[test]
fn bulk_npm_signatures() {
    const WORKERS: usize = 8;
    let mut lines = include_str!("../../testdata/npm_signatures.tsv").lines();
    let keys: StdVec<[u8; 65]> = lines.next().unwrap()[1..].split(',').map(hex).collect();
    let rows: StdVec<&'static str> = lines.collect();
    let total = rows.len();

    let check_rows = |worker: usize| {
        let (keys, rows) = (keys.clone(), rows.clone());
        move || {
            let (mut accepted, mut refused) = (0, 0);
            for (i, row) in rows.iter().enumerate().skip(worker).step_by(WORKERS) {
                let f: StdVec<&str> = row.split('\t').collect();
                let e = Env::default();
                e.cost_estimate().budget().reset_unlimited();
                let client = SignatureCheckClient::new(&e, &e.register(SignatureCheck, ()));
                let key = BytesN::from_array(&e, &keys[f[3].parse::<usize>().unwrap()]);
                let passes = |name: &str, version: &str, integrity: &str, signature: [u8; 64]| {
                    client
                        .try_check(
                            &key,
                            &bytes(&e, name),
                            &bytes(&e, version),
                            &bytes(&e, integrity),
                            &BytesN::from_array(&e, &signature),
                        )
                        .is_ok()
                };
                let signature: [u8; 64] = hex(f[4]);
                let mut flipped = signature;
                flipped[i % 64] ^= 1;
                accepted += usize::from(passes(f[0], f[1], f[2], signature));
                let altered = [
                    passes(&alter(f[0], i), f[1], f[2], signature),
                    passes(f[0], &alter(f[1], i), f[2], signature),
                    passes(f[0], f[1], &alter(f[2], 7 + i % 80), signature),
                    passes(f[0], f[1], f[2], flipped),
                ];
                refused += altered.iter().filter(|passed| !**passed).count();
            }
            (accepted, refused)
        }
    };
    let workers: StdVec<_> = (0..WORKERS).map(|w| thread::spawn(check_rows(w))).collect();
    let (accepted, refused) = workers
        .into_iter()
        .map(|w| w.join().unwrap())
        .fold((0, 0), |sum, part| (sum.0 + part.0, sum.1 + part.1));
    super::std::println!(
        "genuine {accepted}/{total}, altered refused {refused}/{}",
        4 * total
    );
    assert_eq!((accepted, refused), (total, 4 * total));
}
