//! The registry against real npm signatures, real Sigstore entries and hostile callers.
extern crate std;

mod build;
mod build_records;
mod conservation;
mod dependency;
mod fixtures;
mod limits;
mod own_package;
mod signatures;
mod treasury;
mod withdrawn_rules;
