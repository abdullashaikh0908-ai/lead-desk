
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
