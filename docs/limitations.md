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

A browser identity is free to request, so these limits alone do not stop one
client that asks for a new identity before each request. When Neander supplies
the optional trusted client IP binding (`TRUSTED_CLIENT_IP_HEADER`), all browser
identities from one client address also share thirty verification emails per ten
minutes. IPv6 addresses count per /64. Only a request that passes all three
limits spends the address and recipient budgets: they are reserved together, and
a denial by either spends neither. Requests for a recipient who is already at the
limit therefore leave the address's budget for its other applicants. Incomplete
forms and submissions with a delivered code spend neither budget, so applicants
behind one address can still submit their codes after the address has used its
budget. Neander's load balancer sets this header and
replaces any value the client sends. Morrow never reads `X-Forwarded-For` for
application limits.

Neander fills the binding for cloud Preview when it can confirm the preview's
allocation at launch; a Preview launched after that check failed or timed out
runs without it. A Published app gets it only once Neander serves that app
through its load balancer alone, which Neander enables per deployment and never
on a first Publish. Desktop Preview never gets it.
Without the binding, or on a request that lacks a valid address in the named
header, only the browser and recipient limits apply. Applicants with separate
browser identities and email addresses then have independent budgets.

Applicants behind one shared address, such as an office network or a mobile
carrier, share the per-address email budget. Once thirty codes have been sent
there in ten minutes, the next applicant there waits for the window to reopen.
A sender spread over many addresses is not bounded by it. Morrow has no
per-person or global cap.

Staff sign-in is limited per client address. It uses the trusted client address
when the binding supplies one. Otherwise it keys on the first `X-Forwarded-For`
address, which the client controls.

There is no candidate/application delete route or retention workflow. Resume
bytes are private PostgreSQL records; deployments need an authorized backup and
data-lifecycle policy. Role checks alone do not establish compliance or a complete
production ATS.

Seeds contain fictional records only. Repeated seeding preserves subsequent edits
and passwords. Never point seeds or tests at an original/live customer workspace.
