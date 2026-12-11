# portfolio

A list of the projects shipped by the **Daily Build Loop**: Claude Code running unattended on my own
agent harness. It picks ideas, plans them as issues, opens pull requests and merges them once CI passes.
I review the results once a week.

Built by Claude Code on my harness.

**Live:** <https://dioletone.github.io/portfolio/> (GitHub Pages) · <https://dioletone-portfolio.vercel.app> (Vercel, deploys on every merge to `main`)

## Filtering by tag
Click a tag to filter the project grid. Add `?tag=<tag>` to the URL to share a filtered view.

## Linking to one project
Click a project's name to get its link, such as `#project-claude-code-harness`.
The linked card is outlined.

## Adding a project
Add an entry to `projects.json`. Allowed keys: `name`, `summary`, `repo`, `url`, `status`, `started`, `tags`.
`url` is optional; `repo` and `started` must be present (`null` if there is none). Tags must be unique
within an entry. CI checks its fields (`node scripts/check-projects.mjs`), validates
`index.html` and `404.html`, and scans for secrets with gitleaks.

## Run locally
```sh
python3 -m http.server 8000   # then open http://localhost:8000
```
