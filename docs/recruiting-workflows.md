# Interview feedback, scheduling and rejection email

Interviewers use the application’s **Interview feedback** section to submit
their own assessment. Admins and Recruiters can save a rubric per job and assign
active job interviewers. Rubric edits apply to future application rounds.
Interviewers can resume their draft. Submitted scorecards are final, with
clarifications available through the normal application notes. Admins, Recruiters
and the assigned Hiring Manager see progress and submitted responses. Closing the
job pauses rubric and feedback edits. Reopening lets pending work continue.

In **Interviews**, an Admin or Recruiter can record an agreed time for one assigned
interviewer. The app stores the time as a UTC instant and displays the booking’s
IANA time zone. It checks overlapping bookings recorded in Morrow and keeps a
dated record of rescheduling and cancellation. Use **Copy interview details** to
share the current details manually. Morrow has no connected calendar or automated
invite delivery.

## Candidate rejection email

Admins and Recruiters can reject without email or prepare a job-specific message
and explicitly dispatch it. Neander provides the project sender, region,
configuration set and scoped AWS credentials to the Web container. Morrow calls
[Amazon SES SendEmail](https://docs.aws.amazon.com/ses/latest/APIReference-V2/API_SendEmail.html).
The app uses the recipient from the selected application and lists the sender
before dispatch.

Restoring the application cancels an unclaimed message. Morrow claims a message
in PostgreSQL before sending and records the provider's ID if SES accepts it.
SES acceptance confirms submission to the provider. Inbox delivery is a separate
outcome. When SES definitively refuses a request, the operator can explicitly
retry. If the result is uncertain, confirm delivery before taking another action.
First dispatch stores a formatted HTML alternative alongside the original text.
An explicit retry keeps those body alternatives. A message first attempted
before HTML was available keeps its original plain-text format.
Updates of the managed sender apply at dispatch only to unopened work and
definitively refused messages. The original sender stays on accepted and
uncertain records. Bulk or automated sends, webhooks and inbox sync are outside
scope.
