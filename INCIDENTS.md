
## Bug #4 – Managers can access leads belonging to other teams

**Issue:**

Managers could view leads belonging to other teams. They could also access those leads directly using their IDs and add notes to them.

**Root Cause:**

The `leadScope()` function in `server/lib/access.js` treated both admins and managers as unrestricted users by returning `1 = 1`.

Additionally, the individual lead details and notes endpoints in `server/app.js` checked whether a lead existed but did not verify whether the current user had permission to access it.

**Fix:**

- Updated `leadScope()` so admins retain access to all leads, managers can access only leads belonging to their team, and members retain their existing restrictions.
- Applied the same access scope to the individual lead details endpoint.
- Applied the same access scope to the notes creation endpoint.

**Regression Tests:**

Added tests to verify that:
- Managers can only list leads belonging to their team.
- Managers cannot access another team's lead directly.
- Managers cannot add notes to another team's lead.

**Verification:**

Ran `npm test`.

Result: 7 tests passed, 0 failed.



## Bug #1 – Late-night leads missing from the morning digest

**Issue:**

Leads created during the previous IST calendar day could be excluded from the next morning's digest when the application ran in a UTC environment.

**Root Cause:**

In `server/lib/digest.js`, the start of the digest window was created using:

`new Date(`${ymd}T00:00:00`)`

This relied on the server's local timezone. AWS Lambda uses UTC by default, so the start boundary was calculated as midnight UTC instead of midnight IST.

**Fix:**

Changed the start boundary to explicitly use the IST timezone offset:

`new Date(`${ymd}T00:00:00+05:30`)`

The end boundary already used the explicit IST offset.

**Regression Test:**

Created `test/digest.test.js` to verify that the digest covers the complete previous IST calendar day.

Tested under UTC using:

`$env:TZ = "UTC"`

**Verification:**

Ran `npm test`.

Result: 8 tests passed, 0 failed.


## Bug #2 – Leads Today counter resets unexpectedly

**Issue:**

The dashboard's Leads Today counter could reset or display inconsistent values when the application restarted or multiple application instances were running.

**Root Cause:**

In `server/app.js`, the counter was maintained using in-memory variables (`leadsToday` and `counterDay`). Each application instance maintained its own counter, and new instances initialized it to zero.

**Fix:**

Removed the in-memory counter and changed the `/api/stats` endpoint to calculate the number of leads created during the current IST calendar day directly from the SQLite database.

The query uses explicit IST date boundaries converted to UTC.

**Regression Test:**

Added a test that creates two application instances sharing the same database, creates a lead through one instance, and verifies that the other instance reports the correct count.

**Verification:**

Ran `npm test`.

Result: 9 tests passed, 0 failed.



## Bug #3 – Lead list takes several seconds to load

**Issue:**

The lead list became slow when hundreds of leads were present.

**Root Cause:**

The `/api/leads` endpoint in `server/app.js` used multiple database queries for every lead:
- One query to retrieve the owner's name.
- One query to count the lead's notes.

This created an N+1 query problem, resulting in hundreds of additional database queries.

**Fix:**

Replaced the individual queries with a single SQL query using:
- LEFT JOIN to retrieve owner names.
- A grouped subquery to calculate note counts.
- COALESCE to return zero when a lead has no notes.

**Regression Test:**

Added a test verifying that the lead list correctly returns:
- Assigned owner's name.
- Correct note count.
- Null owner for unassigned leads.
- Zero notes for leads without notes.

**Verification:**

Ran `npm test`.

Result: 10 tests passed, 0 failed.


## Bug #5 – Existing notes disappear after migration

**Issue:**

Existing notes became unavailable after migration 003 introduced the new `content` column.

**Root Cause:**

Migration `003_notes_content.sql` contained:

`UPDATE notes SET content = body WHERE content IS NOT NULL;`

Newly added content values were NULL, so the condition prevented existing note contents from being copied from the old `body` column.

**Fix:**

Created a new migration, `004_fix_notes_content.sql`, containing:

`UPDATE notes SET content = body WHERE content IS NULL;`

The original migration was not modified because it may already have been applied in production.

**Regression Test:**

Added `test/migrations.test.js` to simulate the migration sequence, reproduce the missing content, apply migration 004, and verify that the original note is restored.

**Verification:**

Ran `npm test`.

Result: 11 tests passed, 0 failed.



## Bug #6 – Duplicate leads and thank-you emails

**Issue:**

Users on slow mobile connections could tap Send multiple times, creating duplicate leads and sending multiple thank-you emails.

**Root Cause:**

The backend accepted repeated submission IDs without checking whether they had already been processed. The database also had no unique constraint on `submission_id`.

Additionally, the thank-you email was sent before the lead was inserted.

**Fix:**

- Added migration `005_unique_submission_id.sql` to clean up repeated existing submission IDs and create a unique index.
- Updated the enquiry endpoint to insert the lead before sending the thank-you email.
- Used `ON CONFLICT(submission_id) DO NOTHING` to prevent duplicate leads.
- Duplicate requests now receive the original lead ID without triggering another email.
- Kept the frontend submission ID unchanged across retries.

**Regression Tests:**

Added tests verifying that:
- Repeated submissions create only one lead and one email.
- Simultaneous duplicate submissions create only one lead and one email.

**Verification:**

Ran `npm test`.

Result: 13 tests passed, 0 failed.

