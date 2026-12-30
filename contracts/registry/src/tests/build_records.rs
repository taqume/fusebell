//! Build records brought before a claim, and how old their certificates may be.
use super::fixtures::*;
use super::std::format;
use crate::build_proof::{stamped_message, ISSUER};
use crate::{BuildProof, Error, Release};
use p256::ecdsa::{signature::Signer, Signature, SigningKey};
use soroban_sdk::{testutils::Ledger, Address, Bytes, BytesN};

const AGE: u64 = 90 * DAY;

/// A registry whose clock stands `after` seconds behind the certificate's stamp.
fn at_age(after: i64) -> (Setup, Signed, BuildProof, Address) {
    let (release, record) = builds().swap_remove(0);
    let s = Setup::with_certificate_age(AGE);
    let proof = build_proof(&s.e, &record);
    // `accuse` waits five seconds for its seal.
    let stamped = proof.logged_at.div_ceil(1_000) as i64;
    s.e.ledger().set_timestamp((stamped + after) as u64);
    let owner = s.watch(release.name, &["0.0.1"]);
    (s, release, proof, owner)
}

/// Whoever once ran code in the repository's pipeline can keep a certificate for ever.
#[test]
fn an_old_certificate_refutes_nothing() {
    for (age, refuted) in [(AGE - 1, true), (AGE, false), (AGE * 4, false)] {
        let (s, release, proof, owner) = at_age(age as i64 - 5);
        s.accuse(&release, &owner, 1).unwrap();
        let answer = s.refute_with(&release, &owner, &proof, &owner);
        if refuted {
            assert_eq!(answer, Ok(HALF), "{age}");
            continue;
        }
        assert_eq!(answer, fails(Error::CertificateAge), "{age}");
        s.advance(WINDOW);
        assert_eq!(s.settle(&release, &owner), Ok(FEE));
    }
}

/// The claim's time counts, so nobody loses a claim by bringing the record late.
#[test]
fn a_record_that_was_young_at_the_claim_stays_good() {
    let (s, release, proof, owner) = at_age(AGE as i64 - 10);
    s.accuse(&release, &owner, 1).unwrap();
    s.advance(AGE);
    let answer = s.refute_with(&release, &owner, &proof, &owner);
    assert_eq!(answer, Ok(HALF));
}

/// A release is built before anyone can accuse it.
#[test]
fn a_certificate_made_after_the_claim_does_not_count() {
    for (after, expected) in [(0, Ok(HALF)), (-1, fails(Error::CertificateAge))] {
        let (s, release, proof, owner) = at_age(after - 5);
        s.accuse(&release, &owner, 1).unwrap();
        s.advance(60);
        let answer = s.refute_with(&release, &owner, &proof, &owner);
        assert_eq!(answer, expected, "{after}");
    }
}

#[test]
fn a_recorded_build_cannot_be_accused() {
    for (release, record) in builds() {
        let s = Setup::real();
        let owner = s.watch(release.name, &["0.0.1"]);
        let proof = build_proof(&s.e, &record);
        s.e.set_auths(&[]);
        assert_eq!(s.record_build(&release, &owner, &proof), Ok(()));
        assert_eq!(s.record_build(&release, &owner, &proof), Ok(()), "twice");
        s.e.mock_all_auths();

        let sound = Release::Sound(s.b(release.integrity));
        assert_eq!(s.release_of(&release, &owner), Some(sound));
        assert_eq!(s.accuse(&release, &owner, 1), fails(Error::NotReportable));
        assert_eq!(s.state(release.name, &owner), (0, false, false));
        assert_eq!(s.pot(release.name, &owner), 500, "nobody is paid for it");
    }
}

#[test]
fn only_the_packages_own_young_build_is_recorded() {
    let (release, record) = builds().swap_remove(0);
    let s = Setup::real();
    let stranger = s.watch_built_by("1", release.name, &[]);
    let proof = build_proof(&s.e, &record);
    let foreign = s.record_build(&release, &stranger, &proof);
    assert_eq!(foreign, fails(Error::InvalidBuildProof));

    let owner = s.watch(release.name, &[]);
    let other_file = Signed {
        integrity: axios().integrity,
        ..release
    };
    let answer = s.record_build(&other_file, &owner, &proof);
    assert_eq!(answer, fails(Error::InvalidBuildProof));

    for (age, expected) in [
        (-1, fails(Error::CertificateAge)),
        (0, Ok(())),
        (AGE as i64 - 1, Ok(())),
        (AGE as i64, fails(Error::CertificateAge)),
    ] {
        let (s, release, proof, owner) = at_age(age);
        // `watch` does not move the clock.
        assert_eq!(s.record_build(&release, &owner, &proof), expected, "{age}");
    }
}

/// The two ends of a claim are different facts, and `fusebell gate` has to tell them apart.
#[test]
fn a_proven_release_is_not_a_sound_one() {
    let (release, record) = builds().swap_remove(0);
    let s = Setup::real();
    let proof = build_proof(&s.e, &record);
    let owner = s.watch(release.name, &[]);
    s.accuse(&release, &owner, 1).unwrap();
    let early = s.record_build(&release, &owner, &proof);
    assert_eq!(
        early,
        fails(Error::ClaimPending),
        "the deposit needs `refute`"
    );
    s.refute_with(&release, &owner, &proof, &owner).unwrap();
    let sound = Release::Sound(s.b(release.integrity));
    assert_eq!(s.release_of(&release, &owner), Some(sound));

    let owner = s.watch(release.name, &[]);
    s.accuse(&release, &owner, 2).unwrap();
    s.advance(WINDOW);
    s.settle(&release, &owner).unwrap();
    assert_eq!(s.release_of(&release, &owner), Some(Release::Violation));
    let late = s.record_build(&release, &owner, &proof);
    assert_eq!(late, fails(Error::AlreadyClosed), "history does not change");
}

#[test]
fn a_reported_release_is_a_violation_and_the_guard_version_is_not() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let owner = s.claim(&npm, "wallet", OWNER, &[]);
    let guard = fake_release(&npm, "wallet", &format!("0.0.0-guard.{OWNER}"), 'g');
    let sound = Release::Sound(s.b(guard.integrity));
    assert_eq!(s.release_of(&guard, &owner), Some(sound));
    let bad = fake_release(&npm, "wallet", "1.0.1", 'x');
    s.seal_and_report(&bad, &owner, 1).unwrap();
    assert_eq!(s.release_of(&bad, &owner), Some(Release::Violation));

    let (_, record) = builds().swap_remove(0);
    let answer = s.record_build(&bad, &owner, &build_proof(&s.e, &record));
    assert_eq!(answer, fails(Error::WrongMode));
}

/// Sigstore with new keys: stamps the same certificate and names another authority.
fn stamp_again(s: &Setup, genuine: &BuildProof, issuer: &[u8; 32], log: u32) -> BuildProof {
    let key = SigningKey::from_bytes(&[42; 32].into()).unwrap();
    let message = stamped_message(&s.e, genuine, issuer);
    let mut text = [0u8; 4_200];
    let size = message.len() as usize;
    message.copy_into_slice(&mut text[..size]);
    let stamp: Signature = key.sign(&text[..size]);
    let stamp = stamp.normalize_s().unwrap_or(stamp);
    let mut proof = genuine.clone();
    proof.log_signature = BytesN::from_array(&s.e, &stamp.to_bytes().into());
    proof.log = log;
    proof
}

#[test]
fn a_new_certificate_log_counts_after_the_notice_and_only_where_it_was_added() {
    let (release, record) = builds().swap_remove(0);
    let s = Setup::real();
    let owner = s.watch(release.name, &[]);
    let other = s.watch(release.name, &[]);
    let genuine = build_proof(&s.e, &record);
    let key = SigningKey::from_bytes(&[42; 32].into()).unwrap();
    let point: [u8; 65] = {
        let point = key.verifying_key().to_encoded_point(false);
        point.as_bytes().try_into().unwrap()
    };
    let (key, issuer) = (BytesN::from_array(&s.e, &point), [5; 32]);
    let renewed = stamp_again(&s, &genuine, &issuer, 1);
    let name = s.b(release.name);

    let unknown = s.record_build(&release, &owner, &renewed);
    assert_eq!(unknown, fails(Error::UnknownKey));
    let hash = BytesN::from_array(&s.e, &issuer);
    assert_eq!(s.client().add_log(&name, &owner, &key, &hash), 1);
    s.advance(7 * DAY - 1);
    let early = s.record_build(&release, &owner, &renewed);
    assert_eq!(early, fails(Error::UnknownKey));
    s.advance(1);
    let elsewhere = s.record_build(&release, &other, &renewed);
    assert_eq!(elsewhere, fails(Error::UnknownKey));
    let old_authority = stamp_again(&s, &genuine, &ISSUER, 1);
    let mixed = s.record_build(&release, &owner, &old_authority);
    assert_eq!(mixed, Err(Failure::Trap));
    assert_eq!(s.record_build(&release, &owner, &renewed), Ok(()));
    // The built-in log keeps its number.
    assert_eq!(s.record_build(&release, &other, &genuine), Ok(()));

    let record = s.client().record(&name, &owner);
    assert_eq!(record.logs.get(0).unwrap().issuer, hash);
    for index in 2..=5 {
        assert_eq!(s.client().add_log(&name, &owner, &key, &hash), index);
    }
    let sixth = s.client().try_add_log(&name, &owner, &key, &hash);
    assert_eq!(flatten(sixth), fails(Error::TooManyEntries));
}

/// npm takes versions of up to 256 characters. A long one must not be a way to stay unreported.
#[test]
fn the_longest_name_and_version_fit() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let name = format!("@{}/{}", "s".repeat(106), "n".repeat(106)).leak();
    let version = format!("1.0.0-{}", "x".repeat(250));
    assert_eq!((name.len(), version.len()), (214, 256));
    let bad = fake_release(&npm, name, &version, 'x');
    let (_, record) = builds().swap_remove(0);

    let owner = s.claim(&npm, name, OWNER, &[]);
    let (_, fields) = healthy().swap_remove(0);
    s.seal(&bad, &owner, &s.hunter, 1);
    s.advance(5);
    // A proof for another release: the statement is built in full, then the signature fails.
    let proof = Some(time_proof(&s.e, &fields));
    let answer = s.report(&bad, &owner, &s.hunter, 1, 0, proof);
    assert_eq!(answer, Err(Failure::Trap));
    assert_eq!(s.report(&bad, &owner, &s.hunter, 1, 0, None), Ok(FEE));

    let owner = s.watch_built_by(record[0], name, &[]);
    s.accuse(&bad, &owner, 2).unwrap();
    let cost = s.e.cost_estimate().resources();
    assert!(cost.write_bytes < 10_000 && cost.instructions < 50_000_000);
    let mut proof = build_proof(&s.e, &record);
    // The certificate is genuine, so this gets as far as the statement.
    proof.statement = Bytes::from_slice(&s.e, &[b'x'; 2_000]);
    let foreign = s.refute_with(&bad, &owner, &proof, &owner);
    assert_eq!(foreign, fails(Error::InvalidBuildProof));
    s.advance(WINDOW);
    assert_eq!(s.settle(&bad, &owner), Ok(FEE));
}

#[test]
fn versions_with_the_same_beginning_stay_apart() {
    let npm = FakeNpm::new(7);
    let s = Setup::with_key(npm.public_key());
    let owner = s.claim(&npm, "wallet", OWNER, &[]);
    let long = "x".repeat(249);
    for (salt, last) in ["a", "b"].iter().enumerate() {
        let bad = fake_release(&npm, "wallet", &format!("1.0.0-{long}{last}"), 'x');
        assert!(s.seal_and_report(&bad, &owner, salt as u8).is_ok());
    }
    assert_eq!(s.state("wallet", &owner).0, 2);
}
