# Identity and licence

## Check the starting point

Find the template's placeholder tokens (`{{PROJECT_NAME}}`, `{{DESCRIPTION}}`, and any other `{{NAME}}` token a later step lists):

```bash
grep -rlE '\{\{[A-Z_]+\}\}' . --exclude-dir=.git --exclude-dir=setup --exclude-dir=hooks
```

If none remain, setup has already run: say so, and offer to re-run single steps instead (see SKILL.md). Otherwise run `git status` and, if there are uncommitted changes, ask whether to continue.

## Collect the details

Ask for:

- **Project name**, for example `Acme.Orders` or `acme-orders`.
- **One-line description.**
- **Author or organisation** for the copyright line, default: `git config user.name`.
- **Year**, default: the current year.
- **Licence.** There is no default: the user must choose. Offer:
  - **MIT**
  - **Apache-2.0**
  - **Proprietary** (all rights reserved)
  - **Another licence GitHub knows**: list them with `gh api licenses --jq '.[] | "\(.key)\t\(.name)"'` and let the user pick a key.

Done when every value is confirmed by the user, including an explicit licence choice.

## Fill in the placeholders

Replace `{{PROJECT_NAME}}` and `{{DESCRIPTION}}` with their values in every file the grep found. Later steps fill any tokens of their own.

## Write the licence

There is no `LICENSE` file in the template. Create it:

- **MIT, Apache-2.0 or another GitHub licence:** write the licence text from `gh api licenses/<key> --jq .body` (keys: `mit`, `apache-2.0`, …) to `LICENSE`. Fill its copyright placeholders, if it has any (`[year]`, `[yyyy]`, `[fullname]`, `[name of copyright owner]`), with the year and author. If `gh` cannot reach GitHub, tell the user, and record a row in the setup report with the fix: run the command above once signed in.
- **Proprietary:** write `Copyright (c) <year> <author>. All rights reserved.` to `LICENSE`.

Done when `LICENSE` exists with the chosen licence, and the grep above finds no `{{PROJECT_NAME}}` or `{{DESCRIPTION}}`.
