# Reviewed course credit corrections

Course-level averages use the teacher's assessment category weights. A scored category at 0% is deliberately excluded; the submission dialog now requires an explicit acknowledgement or correction. French decimal scores are accepted without rewriting stored marks.

The official report-card average remains weighted by course credits. A simple mean and GPA are different calculations. No percentage is adjusted to reach a requested target.

Use reconcile-course-credits.mjs only for a school-approved credit correction. Run it within the Nexus API container, first without --apply. Supply the course ID, academic year, approved credits (1 or 2), expected current credits and a reason of at least ten characters. Review the proposed changes, then repeat with --apply.

The transaction locks the course, learners and teacher workspace; preserves every raw mark and submitted grade; changes only the matching course metadata; recalculates matching draft report cards using official submitted/approved results and existing hidden-course or subject corrections; refreshes academic metrics; and records the previous values in an audit entry. Another academic year's grades, reviewed cards or issued PDFs stop the operation rather than changing historical documents.

Run only after verifying a current database backup. No emails are sent. A failed transaction rolls back its changes.
