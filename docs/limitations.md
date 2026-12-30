# Delivered scope and known limitations

Morrow implements accepted recruiting **Phase 1**: a shared workspace, four staff
roles, sessions, invitation and reset flows, jobs/public careers,
applications with private PDF/DOCX resumes, candidates, per-application stages and
notes, search/filters and actor/time audit. Historical guides call its delivered
increments Stages 1–4; these are not later product phases. Placeholder schema
tables do not establish implemented features.

Structured interview feedback and manual scheduling are available in application detail.
Candidate rejection dispatch requires the Neander-managed email binding.
The template otherwise requires no delivery account. See [recruiting workflows](recruiting-workflows.md).
Tasks and reminders, offers and approvals, reporting, CSV export, retention and
Google or Microsoft calendar integrations remain outside scope.

## Accounts and recovery

With the Neander-managed email binding, invitations and password links are sent by
email. Without it, an Admin copies a one-time link and shares it privately. Never
put bearer links or tokens in public issues, screenshots or logs.

Without email, a signed-out sole Admin who forgets their password has no
self-service recovery flow. Authorized support/database intervention is required.
Delivery included a proposed database-recovery procedure, but it has **not been
independently executed or verified**. This repository does not run that procedure.
Have an operational recovery plan before real use; template seeding is not a
password-recovery mechanism.

## Submissions and data

Anyone can apply without proving their email address. Staff see "Not confirmed"
beside such an address. An application with a known address never joins or changes
the person already there; staff see that both may be the same person. An exact
copy for the same job is kept once and noted for staff. Any other application is
kept as its own record. The public answer is always the same.

Each signed browser identity can make ten attempts and five applications per
minute, and five applications per ten minutes. When Neander supplies the
optional trusted client IP binding (`TRUSTED_CLIENT_IP_HEADER`), everyone behind
one client address also shares thirty applications and ninety uploads per ten
minutes. IPv6 addresses count per /64. Without the binding all applicants share
150 applications and 450 uploads per ten minutes. Uploads count before the file
is read. A résumé is stored only together with its application, so a broken or
abandoned upload leaves nothing behind. Morrow never reads `X-Forwarded-For` for
application limits.

Neander fills the binding for cloud Preview when it can confirm the preview's
allocation at launch; a Preview launched after that check failed or timed out
runs without it. A Published app gets it only once Neander serves that app
through its load balancer alone, which Neander enables per deployment and never
on a first Publish. Desktop Preview never gets it.

Staff sign-in is limited per client address. It uses the trusted client address
when the binding supplies one. Otherwise it keys on the first `X-Forwarded-For`
address, which the client controls.

There is no candidate/application delete route or retention workflow. Resume
bytes are private PostgreSQL records; deployments need an authorized backup and
data-lifecycle policy. Role checks alone do not establish compliance or a complete
production ATS.

Seeds contain fictional records only. Repeated seeding preserves subsequent edits
and passwords. Never point seeds or tests at an original/live customer workspace.
