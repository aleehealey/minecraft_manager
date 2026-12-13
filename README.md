# Minecraft Manager

A browser dashboard for running a Minecraft server on AWS EC2 — spin the instance up or down, swap Minecraft versions in one click, edit `server.properties` and `ops.json`, snapshot and restore worlds, tail logs, and run Minecraft commands from a built-in console.

Stack: Node + Express + TypeScript on the backend, React + Vite + TypeScript on the frontend, Docker Compose to run them both.

## What it does

- **EC2 power control.** Start/stop the Minecraft instance via the AWS SDK. Public IP is re-fetched on every poll, so a new IP after a restart just works.
- **Version install.** Pick any Paper or Vanilla version from the live upstream APIs ([papermc.io v3](https://fill.papermc.io/v3) / [Mojang manifest](https://launchermeta.mojang.com/mc/game/version_manifest.json)); the manager downloads the jar, swaps it in, writes `eula.txt`, and restarts the server. Optionally snapshots the current world first.
- **Config editors.** Full key/value view of `server.properties` with a searchable table; ops managed by Minecraft username (UUID resolved via Mojang API).
- **Worlds history.** Lists every backup tarball; one-click restore with an automatic "pre-restore" safety snapshot. Manual snapshots with optional names.
- **In-browser console.** Sends commands to the running Java process over Minecraft's RCON protocol — tunneled through SSH so you don't need to open the RCON port externally. Up/down for history.
- **Log viewer.** Auto-refreshing tail of `logs/latest.log`.

## Architecture

```
┌──────────────────┐     http://localhost:5173
│  Browser (React) │ ─────────────────────────▶ vite dev server (web container)
└──────────────────┘                                     │  /api proxy
                                                         ▼
                                       ┌────────────────────────────────┐
                                       │ Node/Express API (server       │
                                       │ container)                     │
                                       │                                │
                                       │  @aws-sdk/client-ec2  ──── AWS EC2 API
                                       │  ssh2 (SFTP + exec)   ──── EC2 via SSH
                                       │  Mojang / PaperMC     ──── public APIs
                                       └────────────────────────────────┘
                                                         │
                                                 SSH / SFTP
                                                         ▼
                                       ┌────────────────────────────────┐
                                       │  EC2: Minecraft server         │
                                       │  systemd minecraft.service     │
                                       │  java -jar server.jar nogui    │
                                       └────────────────────────────────┘
```

Everything talks to EC2 over SSH on port 22. RCON on 25575 only needs to listen on the loopback inside the instance — the manager runs the RCON client *on the EC2* via SSH, so no additional ports have to be opened in the security group.

## Prerequisites

1. **Docker Desktop** (or `docker` + `docker compose` on Linux).
2. **AWS CLI configured** locally — the manager mounts your `~/.aws` into the container to reuse credentials. Verify with `aws sts get-caller-identity`.
3. **The SSH key** (`.pem`) that opens your EC2 instance, accessible from your filesystem.
4. **Minecraft running on an EC2 instance** with the server-side setup in [`ec2/`](./ec2) applied. If you're starting from zero, see [the EC2 README](./ec2/README.md).

## Quick start

```bash
git clone https://github.com/aleehealey/minecraft_manager.git
cd minecraft_manager

# 1. Place your SSH key one level up (default) or anywhere; the path is configurable.
#    Default is ../minecraft.pem relative to the repo root.

# 2. Configure the server env
cp server/.env.example server/.env
#    then edit server/.env: set EC2_INSTANCE_ID, AWS_REGION, SSH_KEY_PATH, etc.

# 3. Run both containers
docker compose up --build
```

Open:

- UI: <http://localhost:5173>
- API: <http://localhost:4000>

Stop with `Ctrl+C` or `docker compose down`.

### Running without Docker

```bash
cd minecraft_manager
npm install
npm run install:all   # installs deps in server/ and web/
npm run dev           # runs both server and web with concurrently
```

Same URLs as above.

## Configuration

`server/.env`:

| Variable          | Default               | Description                                                         |
| ----------------- | --------------------- | ------------------------------------------------------------------- |
| `AWS_REGION`      | `us-west-2`           | AWS region where the EC2 lives.                                     |
| `EC2_INSTANCE_NAME` | `minecraft`         | The server's Name tag. The manager finds the server by this tag.    |
| `GITHUB_TOKEN`    | *(empty)*             | Token that may run Actions on `aleehealey/aws-infra`. Turns on backups (below). |
| `EC2_INSTANCE_ID` | *(optional)*          | Only used while that exact instance still exists.                   |
| `SSH_USER`        | `ubuntu`              | SSH login user.                                                     |
| `SSH_KEY_PATH`    | `../../minecraft.pem` | Path to the `.pem` file. Absolute or relative to `server/`.         |
| `MC_DIR`          | `/home/ubuntu`        | Where the Minecraft files live on the EC2.                          |
| `PORT`            | `4000`                | Local API port.                                                     |

In Docker, the compose file remaps `SSH_KEY_PATH` to `/pem/minecraft.pem` (the file is bind-mounted read-only from `../minecraft.pem`) and mounts `~/.aws` for AWS creds. Override any of the above through `.env` at the repo root or by editing `docker-compose.yml`.

## Turning the server off with a backup

When `GITHUB_TOKEN` is set, Start and Stop go through the `minecraft` workflow
in [aws-infra](https://github.com/aleehealey/aws-infra):

- **Back up & shut down** stops the server, backs up its disk, waits until the
  backup is complete and then deletes the server and its disk, so nothing is
  billed but the backup. The newest 2 backups are kept.
- **Start EC2** builds a new server from the newest backup (or just starts it,
  if it's only stopped). It takes a few minutes, and the server gets a new IP
  and instance ID, which the manager picks up by the server's Name tag.

To set it up once: on GitHub, go to Settings > Developer settings >
Fine-grained tokens, make a token with access to only `aleehealey/aws-infra`
and the permission "Actions: Read and write", and put it in `server/.env` as
`GITHUB_TOKEN=...`.

Without a token, Start and Stop only start and stop the server, as before.

## Setting up a new EC2 server from scratch

If you're bringing up Minecraft on a fresh Ubuntu 24.04 EC2:

1. Launch an EC2 (t3.large or bigger recommended; 20–50 GB EBS).
2. Open these ports in the security group: **22** (SSH, your IP) and **25565** (Minecraft, 0.0.0.0/0). Do **not** open 25575.
3. SSH in and run `ec2/setup.sh` (installs Java 21 + Python 3, creates directories, installs the systemd unit). Full steps: see [`ec2/README.md`](./ec2/README.md).
4. Place a `server.jar` (or let the manager install one for you from the UI) and set `eula=true`.
5. In this repo, set `EC2_INSTANCE_ID` in `server/.env` and run `docker compose up`.

The IAM user whose credentials the manager uses needs `ec2:DescribeInstances`, `ec2:StartInstances`, `ec2:StopInstances`. Policy snippet in [`ec2/README.md`](./ec2/README.md).

## How the server side is managed

The manager installs a single systemd service — [`ec2/minecraft.service`](./ec2/minecraft.service) — that runs the Minecraft JAR as the `ubuntu` user. Everything else is just files in `/home/ubuntu`:

```
/home/ubuntu
├── server.jar              ← swapped by "Install version"
├── eula.txt                ← written on install
├── server.properties       ← edited by the Properties panel
├── ops.json                ← edited by the Ops panel
├── jvm-args.env            ← heap size, read by the systemd unit
├── world/                  ← active world
├── world_nether/
├── world_the_end/
├── backups/                ← .tar.gz snapshots (worlds panel)
├── downloads/              ← scratch dir for new JARs
└── logs/latest.log         ← tailed by the Logs panel
```

No daemons besides `minecraft.service`. No new packages beyond what Ubuntu ships with (Java, Python 3, curl, tar).

## Security notes

- Your AWS credentials and `.pem` never leave your machine; the container reads them from bind mounts.
- RCON binds on all interfaces inside the EC2 by default, but with port 25575 closed in the security group it's unreachable from the public internet. The manager connects via SSH exec on the EC2, not through a direct connection.
- The RCON password is random (`crypto.randomBytes(18).toString('base64url')`) and only stored in `server.properties` on the EC2.
- Never commit `server/.env` or your `.pem`. They are gitignored.

## Troubleshooting

**"EC2 instance is stopped, not running."** — Click *Start EC2* in the Status panel, wait ~60s for the instance and Minecraft to come up.

**Hot reload isn't picking up my edits (in Docker).** — The containers force `CHOKIDAR_USEPOLLING=true` already. If it's still stuck, try `docker compose restart`.

**"RCON authentication failed."** — Someone (or a plugin, or a manual edit) rotated `rcon.password` in `server.properties`. Click *Enable console* again to regenerate and restart Minecraft.

**Connection refused on first install.** — Minecraft takes a few seconds after the systemd unit reports "active" before it's actually accepting Minecraft or RCON connections. Just wait and retry.

**PaperMC 410 errors.** — The old v2 API is permanently gone. This repo uses the new v3 `fill.papermc.io` endpoints.

## License

MIT — see [LICENSE](./LICENSE).
