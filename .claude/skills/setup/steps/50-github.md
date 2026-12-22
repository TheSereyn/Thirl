# Dependabot and labels

## Turn on Dependabot

```bash
git mv .github/dependabot.yml.template .github/dependabot.yml
```

Done when `.github/dependabot.yml` exists and the template file is gone.

## Create the issue labels

The workflow skills apply labels that a new repository does not have. Once `gh auth status` shows a sign-in, create any that are missing. `--force` updates a label that already exists instead of failing, so this is safe to re-run:

```bash
for label in needs-triage needs-info ready-for-agent ready-for-human wontfix \
             wayfinder:map wayfinder:research wayfinder:prototype wayfinder:grilling wayfinder:task; do
  gh label create "$label" --force
done
```

If the GitHub CLI is not signed in or the repository has no GitHub remote yet, skip this and add a row to the setup report with the fix: sign in, then run the loop above.

Done when `gh label list` shows all ten labels, or the setup report records the skip.
