# Deploy Alurb AI

This guide targets the `gathara1/Dark` repository and the Alurb AI branding defaults in `.env.example`.

## Important: use this repository

The existing `install.sh` defaults to cloning the original upstream repository. Do not run its upstream one-command `curl | sudo bash` command to deploy this fork. Clone this repository first and deploy from your own checkout; the default branding in `.env.example` is Alurb AI, created by Lycifer from fsociety.

## VPS deployment outline

1. Provision an Ubuntu 22.04+ or Debian 12+ VPS with at least 4 GB RAM and 15 GB free disk. Open ports 80 and 443. Point your domain's DNS A record at the VPS before enabling HTTPS.
2. Install Docker Engine and the Docker Compose plugin using their official installation instructions.
3. Clone this repository and check out the branch you intend to deploy (merge `alurb-ai-branding` to `main` first if deploying from the default branch):

   ```bash
   sudo git clone https://github.com/gathara1/Dark.git /opt/alurb-ai
   cd /opt/alurb-ai
   sudo git checkout alurb-ai-branding
   ```

   For a private repository, authenticate Git on the VPS before cloning; do not put a personal access token in a shell command or commit it to the repository.
4. Create and secure the runtime environment file. Set a real domain, unique random secrets, a database password, and an administrator login. Keep `.env` private and out of Git:

   ```bash
   cp .env.example .env
   chmod 600 .env
   openssl rand -hex 32
   ```

   Generate separate values for `JWT_SECRET`, `SESSION_SECRET`, and `ENCRYPTION_KEY`; also set `MONGO_ROOT_PASSWORD`, `DOMAIN`, `APP_URL=https://your-domain.example`, `ACME_EMAIL`, `ADMIN_EMAIL`, and a strong `ADMIN_PASSWORD`. Configure `SMTP_*` before inviting users or allowing public signups. Configure payment credentials only if you intend to enable billing.
5. Generate the Caddy configuration for your domain and start the services:

   ```bash
   sed "s|__DOMAIN__|${DOMAIN}|g" infrastructure/caddy/Caddyfile.domain.template > infrastructure/caddy/Caddyfile
   docker compose build --pull app
   docker compose up -d --remove-orphans
   docker compose ps
   docker compose logs -f app caddy
   ```

   In the `sed` command, replace `${DOMAIN}` with the actual domain if it is not exported in your shell. For an IP-only test without TLS, copy `infrastructure/caddy/Caddyfile.ip.template` to `infrastructure/caddy/Caddyfile` and use an `http://` `APP_URL`.
6. Wait for the Ollama model download and verify `https://your-domain.example/health`. The response should report `status: ok` and `database: connected`.

## Before making it public

- Configure SMTP and test email verification and password reset.
- Confirm the admin login works and change any temporary credentials.
- Test backups and restore using `backup.sh` and `restore.sh`.
- Keep Docker MongoDB and Ollama services private; the Compose configuration exposes them only inside its network.
- Avoid `docker compose down -v` on a live deployment; it deletes persistent data and downloaded models.

This repository is currently a fork with existing upstream identity strings in some documentation, translated UI copy, and operational scripts. The Alurb defaults above do not rename the GitHub repository or automatically rewrite existing deployments' `.env` values. Review the remaining branding and installer references before presenting the entire project as fully rebranded.
