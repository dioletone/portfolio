# portfolio

A list of the projects shipped by the **Daily Build Loop**: Claude Code running unattended on my own
agent harness. It picks ideas, plans them as issues, opens pull requests and merges them once CI passes.
I review the results once a week.

Built by Claude Code on my harness.

## Adding a project
Add an entry to `projects.json`. CI checks its fields (`node scripts/check-projects.mjs`), validates
`index.html` and `404.html`, and scans for secrets with gitleaks.

## Run locally
```sh
python3 -m http.server 8000   # then open http://localhost:8000
```
