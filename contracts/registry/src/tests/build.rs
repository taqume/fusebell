//! Rule B's evidence: which repository built a release. All records are real.
use super::fixtures::*;
use super::std::{println, vec::Vec};
use crate::{build_proof::read_certificate, Error};
use soroban_sdk::{Address, Bytes};

/// A thief who publishes from a repository of their own gets a valid record as well.
#[test]
fn a_valid_record_of_another_repository_does_not_help_a_thief() {
    for (release, record) in builds() {
        let s = Setup::real();
        let owner = s.watch_built_by("1", release.name, &["0.0.1"]);
        s.accuse(&release, &owner, 1).unwrap();
        let answer = s.refute(&release, &owner, &record, &s.hunter);
        assert_eq!(answer, fails(Error::InvalidBuildProof));
        s.advance(WINDOW);
        assert_eq!(s.settle(&release, &owner), Ok(FEE));
        assert_eq!(s.state(release.name, &owner), (1, true, false));
    }
}

#[test]
fn an_altered_record_is_refused_byte_by_byte() {
    let (release, record) = builds().remove(0);
    let s = Setup::real();
    let owner = s.watch(release.name, &["0.0.1"]);
    s.accuse(&release, &owner, 1).unwrap();
    let genuine = build_proof(&s.e, &record);
    let refused = |proof, what: &str, i: u32| {
        let answer = s.refute_with(&release, &owner, &proof, &s.hunter);
        assert!(answer.is_err(), "{what} {i}");
    };
    let flip = |data: &Bytes, i: u32| {
        let mut data = data.clone();
        data.set(i, data.get(i).unwrap() ^ 1);
        data
    };
    for i in (0..genuine.certificate.len()).step_by(7) {
        let mut p = genuine.clone();
        p.certificate = flip(&p.certificate, i);
        refused(p, "certificate", i);
    }
    for i in (0..genuine.statement.len()).step_by(7) {
        let mut p = genuine.clone();
        p.statement = flip(&p.statement, i);
        refused(p, "statement", i);
    }
    for i in 0..64 {
        let mut p = genuine.clone();
        p.signature = flip(&p.signature.into(), i).try_into().unwrap();
        refused(p, "signature", i);
        let mut p = genuine.clone();
        p.log_signature = flip(&p.log_signature.into(), i).try_into().unwrap();
        refused(p, "stamp", i);
    }
    let mut p = genuine.clone();
    p.logged_at += 1;
    refused(p, "time", 0);
    for size in [0, 1, 2, 40, 700, genuine.certificate.len() - 1] {
        let mut p = genuine.clone();
        p.certificate = p.certificate.slice(..size);
        refused(p, "short certificate", size);
    }
    assert_eq!(s.refute_with(&release, &owner, &genuine, &owner), Ok(HALF));
}

/// The same repository built it, but it is another release.
#[test]
fn the_record_of_another_version_does_not_count() {
    let all = builds();
    let (release, record) = &all[0];
    let (older, foreign) = all.last().unwrap();
    assert_eq!((older.name, foreign[0]), (release.name, record[0]));
    let s = Setup::real();
    let owner = s.watch(release.name, &["0.0.1"]);
    s.accuse(release, &owner, 1).unwrap();
    let answer = s.refute(release, &owner, foreign, &s.hunter);
    assert_eq!(answer, fails(Error::InvalidBuildProof));
    s.accuse(older, &owner, 2).unwrap();
    assert_eq!(s.refute(older, &owner, foreign, &owner), Ok(HALF));
}

/// GitLab numbers its projects as well, so a number alone says nothing.
#[test]
fn only_githubs_word_and_a_p256_key_count() {
    let s = Setup::real();
    let genuine = build_proof(&s.e, &builds()[0].1).certificate;
    let mut der = [0u8; 4096];
    let size = genuine.len() as usize;
    genuine.copy_into_slice(&mut der[..size]);
    assert!(read_certificate(&der[..size]).is_some());

    let voucher = b"https://token.actions.githubusercontent.com";
    let last = |text: &[u8]| der[..size].windows(text.len()).rposition(|w| w == text);
    let mut other = der;
    other[last(voucher).unwrap()] = b'x';
    let first = der
        .windows(voucher.len())
        .position(|w| w == voucher)
        .unwrap();
    assert_ne!(
        first,
        last(voucher).unwrap(),
        "the certificate names it twice"
    );
    assert!(read_certificate(&other[..size]).is_none());

    let curve = [0x2a, 0x86, 0x48, 0xce, 0x3d, 3, 1, 7];
    let mut other = der;
    other[last(&curve).unwrap() + 7] = 8;
    assert!(read_certificate(&other[..size]).is_none());
}

/// Parts of two real builds do not add up to one.
#[test]
fn parts_of_two_records_cannot_be_combined() {
    let all = builds();
    let s = Setup::real();
    let (release, record) = &all[0];
    let owner: Address = s.watch(release.name, &["0.0.1"]);
    s.accuse(release, &owner, 1).unwrap();
    let mine = build_proof(&s.e, record);
    let mut results = Vec::new();
    for (_, other) in &all[1..] {
        let other = build_proof(&s.e, other);
        let mut p = mine.clone();
        p.statement = other.statement.clone();
        p.signature = other.signature.clone();
        results.push(s.refute_with(release, &owner, &p, &s.hunter));
        let mut p = other.clone();
        p.statement = mine.statement.clone();
        p.signature = mine.signature.clone();
        results.push(s.refute_with(release, &owner, &p, &s.hunter));
    }
    assert!(results.iter().all(|r| r.is_err()));
}

#[test]
fn a_repository_is_a_number() {
    let s = Setup::real();
    let owner = &s.hunter;
    for text in ["", "stellar/js-stellar-sdk", "12a", "123456789012345678901"] {
        let result = s.client().try_watch(
            &s.b("axios"),
            owner,
            &s.b(text),
            &Bytes::new(&s.e),
            &FEE,
            &WINDOW,
        );
        assert_eq!(flatten(result), fails(Error::InvalidRepository));
    }
}

#[test]
fn cost_of_a_refutation() {
    let (release, record) = builds().remove(0);
    let s = Setup::real();
    let owner = s.watch(release.name, &["0.0.1"]);
    s.accuse(&release, &owner, 1).unwrap();
    s.refute(&release, &owner, &record, &owner).unwrap();
    println!("CPU {}", s.e.cost_estimate().resources().instructions);
}
