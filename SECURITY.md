# Security Policy

## Private deployment only

ZoOps can display workspace paths, logs, SQLite contents, service metadata, and system health. It has no application-level authentication and must only run behind Zo's private service authentication. Never publish ZoOps as a public service or expose its local port publicly.

## Reporting a vulnerability

Please do not open a public issue for a suspected vulnerability. Use GitHub's private vulnerability reporting feature for this repository. Include reproduction steps, affected versions or commits, and the potential impact.

## Sensitive data

Runtime data belongs under `data/` and is excluded from version control. Environment files, logs, databases, snapshots, identity tokens, reporting tokens, and workspace exports must never be committed.
