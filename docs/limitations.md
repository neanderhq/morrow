# Delivered scope and known limitations

Morrow implements accepted recruiting **Phase 1**: a shared workspace, four staff
roles, sessions/manual invitation and reset flows, jobs/public careers,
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

Invitation and password-reset delivery is **manual**. An Admin copies a one-time
link and shares it privately; no email is sent. Never put bearer links or tokens
in public issues, screenshots or logs.

If a signed-out sole Admin forgets their password, there is no self-service
recovery flow. Authorized support/database intervention is required. Delivery
included a proposed database-recovery procedure, but it has **not been
independently executed or verified**. This repository does not run that procedure.
Have an operational recovery plan before real use; template seeding is not a
password-recovery mechanism.

## Submissions and data

Public applications require a code delivered to the applicant's email address.
Each signed browser identity can make ten attempts and five email-verified
submissions per minute. Verification email requests have separate limits of
five per ten minutes per browser identity and five per ten minutes per recipient.
The recipient limit applies across browser identities and job openings.

These limits are tied to a browser identity and an email address. Applicants
using separate browser identities and email addresses have independent budgets
even when they share a network. Morrow has no per-person or network-wide cap at
the published ingress.

There is no candidate/application delete route or retention workflow. Resume
bytes are private PostgreSQL records; deployments need an authorized backup and
data-lifecycle policy. Role checks alone do not establish compliance or a complete
production ATS.

Seeds contain fictional records only. Repeated seeding preserves subsequent edits
and passwords. Never point seeds or tests at an original/live customer workspace.
