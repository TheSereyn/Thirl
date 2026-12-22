---
name: security-register
description: "Track security findings on GitHub: public issues for non-exploitable findings, private security advisories for exploitable ones, with severity, CVSS and status, reviewed at the release gate. Use when recording a security finding from a review, scan or report, updating its status, or listing open findings before a release."
---

# Security Register

The register is GitHub itself, so findings live next to the work that fixes them:

- **Not exploitable** (hardening, defence in depth, informational, an outdated but unaffected dependency): a **GitHub issue** with the `security` label.
- **Exploitable** (an attacker could use it today, or the details would help one): a **private security advisory** on the repository. Keep the details of an exploitable finding out of public issues, commit messages, PR descriptions and comments; refer to it only by its advisory ID (`GHSA-xxxx-xxxx-xxxx`).

When unsure which applies, treat it as exploitable.

Open findings are reviewed at the release gate, not on every commit, unless the severity table below says otherwise.

## Recording a finding

Gather the fields first:

- **Title:** short and specific (`Order export allows path traversal`).
- **Severity:** from the table below, with a CVSS score and vector when you can calculate one.
- **Category:** the OWASP Top 10 or API Security Top 10 entry, and the CWE.
- **Source:** code review, dependency scan, pen test, external report.
- **Location:** file and line, endpoint, or component.
- **Description, impact and recommendation**, plus the CVE for a dependency finding.

### As an issue

```bash
gh label create security --description "Security finding" --color B60205 2>/dev/null || true
gh issue create --label security --title "Security: <title>" --body "<fields above>"
```

### As a private advisory

Create a draft repository security advisory. Only the repository admins and the collaborators you add can see it:

```bash
gh api repos/{owner}/{repo}/security-advisories --method POST --input - <<'JSON'
{
  "summary": "<title>",
  "description": "<description, impact, location and recommendation>",
  "severity": "high",
  "vulnerabilities": [{ "package": { "ecosystem": "other", "name": "<project name>" } }]
}
JSON
```

If the call is refused, ask the user to open **Security → Advisories → New draft security advisory** in the repository and paste the fields. Check the request shape against the [repository security advisories API](https://docs.github.com/rest/security-advisories/repository-advisories) if it has changed.

Fix an advisory in its temporary private fork, or on a branch whose name and commits do not describe the vulnerability. Publish the advisory only after the fix has shipped.

## Severity

| Severity | Definition | Response |
|----------|-----------|----------|
| **Critical** | Exploitable with severe impact: data breach, remote code execution, authentication bypass. | Stop other work and fix now, without waiting for the release gate. |
| **High** | Significant and exploitable: privilege escalation, data exposure. | Fix before the next release. |
| **Medium** | Limited impact, or needs specific conditions. | Decide at the release gate. |
| **Low** | Minor issue or defence-in-depth improvement. | Backlog. |
| **Informational** | An observation with no exploitable weakness. | Backlog, or close with a note. |

## Lifecycle

1. **Record** the finding as above.
2. **Fix** it on a branch. Reference the issue (`Fixes #12`); for an advisory, reference nothing that reveals it.
3. **Verify** the fix with a test that fails without it.
4. **Close** the issue, or publish the advisory once the fixed version is released.
5. **Accept a risk** only with the user's agreement: label the issue `risk-accepted`, record the justification and a review date in it, and leave it open until that date.

## Listing open findings

```bash
gh issue list --label security --state open
gh api repos/{owner}/{repo}/security-advisories \
  --jq '.[] | select(.state == "draft" or .state == "triage") | [.ghsa_id, .severity, .summary] | @tsv'
```

The list is complete when both commands have run and every open finding has a severity.

## CVSS Scoring

Use the Common Vulnerability Scoring System (CVSS) to provide objective, repeatable severity scores for findings.

### CVSS 3.1
CVSS 3.1 is widely adopted and should be included in finding entries when available. Add the score, qualitative rating, and vector string:

```
**CVSS 3.1:** 7.5 (High) AV:N/AC:L/PR:N/UI:N/S:U/C:H/I:N/A:N
```

| Score Range | Qualitative Rating |
|-------------|-------------------|
| 0.0 | None |
| 0.1–3.9 | Low |
| 4.0–6.9 | Medium |
| 7.0–8.9 | High |
| 9.0–10.0 | Critical |

Calculator: https://www.first.org/cvss/calculator/3.1

### CVSS 4.0
CVSS 4.0 (released November 2023) improves granularity, particularly for OT/IoT environments, and adds supplemental metrics (e.g., Automatable, Recovery, Value Density, Provider Urgency). Adopt CVSS 4.0 when your tooling and processes support it. Both versions may coexist during transition — include whichever version your scanning tools produce and note the version used.

Calculator: https://www.first.org/cvss/calculator/4.0

## References

- [OWASP Top 10](https://owasp.org/www-project-top-ten/)
- [OWASP API Security Top 10](https://owasp.org/www-project-api-security/)
- [FIRST CVSS v3.1 Specification](https://www.first.org/cvss/v3.1/specification-document)
- [FIRST CVSS v4.0 Specification](https://www.first.org/cvss/v4.0/specification-document)
