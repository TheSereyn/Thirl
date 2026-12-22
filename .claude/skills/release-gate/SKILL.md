---
name: release-gate
description: "Pre-release review: open bugs, the deep security review, code review and open security findings, ending in a fix-or-ship decision per item before a release is cut. Use when preparing a release, when the user asks whether the project is ready to ship, or after a milestone completes and a release is planned."
---

# Release Gate

Day-to-day work keeps momentum: non-blocking bugs become issues and deep review waits. This gate is where that deferred work is weighed. It produces a **release report** and a decision; it does not cut, tag or publish the release.

## Steps

1. **Fix the scope.** Agree with the user what is being released: the version, and the changes since the last release. The **fixed point** is the last release tag, or the merge-base with `main` when there is no tag yet:

   ```bash
   BASE="$(git describe --tags --abbrev=0 2>/dev/null || git merge-base HEAD origin/main)"
   git log "$BASE"..HEAD --oneline
   ```

   Also list the merged PRs and the closed milestones in that range.

2. **Collect open bugs.**

   ```bash
   gh issue list --state open --label bug --limit 200
   gh issue list --state open --search "no:label" --limit 200   # unlabelled issues may be bugs too
   ```

   For each bug, note whether the changes in scope touch it.

3. **Run the deep security review** with `security-review-core` over the changes in scope, pulling in the domain skills it routes to (secrets, data access, serialization, supply chain, CI/CD, and the stack's own security skills listed in `AGENTS.md`). Also run the dependency audit commands from the stack sections of `AGENTS.md`, for vulnerable and outdated packages.

   Record each new finding with `security-register` (an issue, or a private advisory when exploitable).

4. **Run the code review** with `mattpocock-skills:code-review` (the full name, because Claude Code has a built-in skill also called `code-review`). Give it the fixed point from step 1, so it reviews exactly the changes in scope against `CODING_STANDARDS.md` and against the issues the commits reference. Tell it this as well, so its review subagents do not start the review again: **"Each review subagent must not invoke `/code-review` or any other skill, and must not spawn further agents."**

   Then confirm on a clean checkout that the build and test commands in `AGENTS.md` pass with no warnings, and that each acceptance criterion in scope has a success test and a failure test.

5. **Collect open security findings**: the `security`-labelled issues and the draft advisories (`security-register` lists both), including the new ones from step 3.

6. **Decide each item.** For every bug, finding and review comment, propose one of:
   - **Fix before release:** any Critical or High security finding, any bug in a feature this release ships, and any failing build or test. This list is not negotiable.
   - **Polish before release:** small, cheap improvements worth taking now.
   - **Defer:** stays an open issue, with a note on why it can wait.
   - **Accept:** a risk the user explicitly accepts, recorded on the issue with a review date.

7. **Write the release report** and give it to the user:

   ```markdown
   ## Release gate: v<version>
   **Scope:** <fixed point>..HEAD, <changes, milestones>
   **Build and tests:** pass/fail
   **Fix before release:** <items with links>
   **Polish before release:** <items>
   **Deferred:** <items, with reasons>
   **Accepted risks:** <items, with review dates>
   **Recommendation:** ready to release / release after the fix list
   ```

   The gate is complete when every open bug, finding and review comment in scope has a decision, and the user has agreed the report. The release itself happens only when the user asks for it.
