# Step 1 — Target

Find where Kira goes. Propose the first match and ask the person to confirm; change nothing before the answer.

1. Environment: `KIRA_HOST`, `KIRA_SSH`, `VPS_IP`, `VPS_HOST`, `SERVER_IP` (`env | grep -E '^(KIRA_HOST|KIRA_SSH|VPS_IP|VPS_HOST|SERVER_IP)='`;
   Windows: `Get-ChildItem Env: | Where-Object Name -Match 'KIRA_HOST|KIRA_SSH|VPS_IP|VPS_HOST|SERVER_IP'`).
2. `~/.ssh/config`: a `Host kira` block, or a host whose name contains `kira`.
3. Mail, if you have a mail tool: messages from the last 30 days with "server is ready", "root password", "IP address",
   "VPS", "сервер готов", "данные для доступа". Show the person the sender, date and IP — never the password.
4. Otherwise ask: "Paste the email from your hosting provider, or say 'this computer' to install on this Mac."

From a hosting email take: IPv4, user (usually `root`), password. Save the password to a file with mode 600 at once
(`references/secrets.md`) and refer to the file from then on.

"This computer" is valid only on macOS (Kira 0.5.4+): skip steps 2–3, run the installer locally (`install.sh` detects
macOS and sets up launchd), and tell the person Kira works while the Mac is on, awake and logged in.
