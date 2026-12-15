# Releasing TwoToned

For the maintainer and for anyone (or any AI assistant) helping publish a release.

## Every release starts as a beta

1. `scripts/release.sh` publishes the release. Its notes come from
   `scripts/release-notes.sh`, which puts a **Beta** note at the top: the
   release hasn't been tested on real devices yet.
2. The maintainer installs the update on their own Mac and Windows PC and
   checks it.
3. Only when the maintainer says it works, run `scripts/mark-tested.sh`
   (or `scripts/mark-tested.sh 1.3.0` for an older one). It edits the
   release on GitHub to remove the beta note and nothing else.

Never remove the beta note without the maintainer saying the release was
tested. Never skip it for a new release.

## Before every push and release

- Scan for personal information and secrets first. Commits are made as
  "TwoToned Studios" with the GitHub no-reply address, in UTC.
- The apps stay unsigned. No signing identity is used.
- The update signing key never goes in the repo.
