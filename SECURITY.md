# Security Policy

## Public repository and private data

Do not commit production databases, imported business documents, exports, backups,
private keys, environment files, credentials, workstation settings or internal
operational notes. Keep private material in ignored local paths; publish only
sanitized configuration examples. Run `npm run check:public` before committing.
The check inspects the Git index and reports filenames and finding categories,
without printing detected values. It cannot prove that every secret or internal
detail has been removed from application code.

`.gitignore` does not remove tracked files or erase earlier commits. Removing a
file from the index keeps the local copy, but the removal must be committed and
pushed before it changes the public branch. Published copies may still exist in
earlier commits, tags, forks, caches or releases.

Credentials already exposed must be revoked or rotated. Treat fixed/default
passwords present in public source as public information. Removing documents or
rewriting Git history does not make an exposed credential safe to reuse.

## Supported Versions

Security fixes are provided for the latest released version only.

## Reporting a Vulnerability

Please do **not** report security vulnerabilities via public GitHub issues.

Use one of the following private channels:

1. **GitHub Security Advisories** (preferred), if enabled for this repository.
2. **Private Vulnerability Reporting** on GitHub (if available/enabled).

If neither option is available, open a GitHub issue **without sensitive details** and request a private channel from the maintainers.

## What to include

- A clear description of the vulnerability and impact
- Steps to reproduce (proof of concept if possible)
- Affected version(s) and environment details (OS, app version, Electron/Node version)
- Any suggested mitigation

## Response Timeline

We aim to acknowledge valid reports within **72 hours** and provide a remediation plan based on severity and complexity.

## Coordinated Disclosure

We follow coordinated vulnerability disclosure practices. Please allow a reasonable time to address the issue before public disclosure.
