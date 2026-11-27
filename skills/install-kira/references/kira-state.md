# Step 4 — Kira: install, repair, update, or leave alone

Read the state first (as `kira`, with `export PATH=$HOME/.local/bin:$PATH`):

```bash
ssh kira 'export PATH=$HOME/.local/bin:$PATH; command -v kira && kira version; kira status 2>&1 | tail -20; test -f ~/kira/.env && echo ENV_PRESENT; if test -f ~/kira/.kira-installed; then cat ~/kira/.kira-installed; fi'
curl -fsSL https://api.github.com/repos/AlexeyMihaylovDev/kira-agent/releases/latest | grep -m1 '"tag_name"'
```

| State | Action |
|---|---|
| No `kira` command, no `~/kira` | First install → 4.1 |
| Kira checkout has `.kira-installed` containing `autostart=false` | Resume the first install → 4.1, even if services are running; repeat installation configures autostart and sends confirmation |
| Kira checkout has `.kira-installing` and no `.kira-installed` | Resume the interrupted first install → 4.1; the installer reuses finished stages |
| Installed, services active, version = latest release | Leave alone. Tell the person "Kira is already installed (version X) and running" and go to step 6 |
| Installed, services stopped or failing | `kira doctor` (it repairs what it can), then `kira restart`; read `kira logs` if still failing |
| Installed, older than the latest release | `kira update`, then step 6 |
| Kira under another user or path | ask the person which one is theirs; do not touch the other |

A Mac target: same table, run locally (no `ssh kira`).

## Branch

Install the release from `main` by default. If the person explicitly asks for beta, fetch the beta installer and set
`KIRA_BETA=1` for the installer process. These are the two supported installation paths.

## 4.1 First install

Write the minimal env file from step 5 (`references/keys.md`), copy it to the server with mode 600, then:

```bash
ssh kira 'umask 077; cat > ~/kira-setup.env' < <local env file>
ssh kira 'curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/main/install.sh | bash -s -- --env-file ~/kira-setup.env; rc=$?; rm -f ~/kira-setup.env; exit $rc'
```

For an explicitly requested beta installation, use this installer command instead:

```bash
ssh kira 'curl -fsSL https://raw.githubusercontent.com/AlexeyMihaylovDev/kira-agent/beta/install.sh | KIRA_BETA=1 bash -s -- --env-file ~/kira-setup.env; rc=$?; rm -f ~/kira-setup.env; exit $rc'
```

`--env-file` runs without questions, including when a terminal is available. It is accepted for a first install or an
interrupted first install; a completed installation uses `kira config` instead.

The installer validates the keys, fills everything it derives (bearer, webhook secret, bot username, port, vault),
installs autostart and messages the person from the bot. It takes 3–10 minutes; the Chromium download is the longest
part. A dropped SSH connection stops setup and releases the installer lock. Recreate the temporary env file and run the
same command again: finished stages are skipped. An interactive repeat walks the setup with saved values as defaults.

Failure handling: read the last 40 lines of the installer output, fix the named cause (a wrong key or token → back to
step 5), re-run. Do not continue past a failed installer with manual steps.
