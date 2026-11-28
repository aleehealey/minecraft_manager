# EC2 side of Minecraft Manager

This folder contains the pieces that need to exist **on your EC2 instance** for the manager app to control it.

## Files

- [`minecraft.service`](./minecraft.service) — the systemd unit that runs the Minecraft server. It sources `/home/ubuntu/jvm-args.env` so you can tune heap size without editing the unit.
- [`setup.sh`](./setup.sh) — idempotent setup script. Installs Java 21 + Python 3 if missing, creates `~/backups` and `~/downloads`, writes `jvm-args.env`, installs & enables the service, and cleans up any legacy `@reboot` cron entry.

## One-time server bootstrap (new EC2 or fresh user)

```bash
# On the EC2, as the user that will run Minecraft (usually 'ubuntu'):
cd /tmp
curl -fsSL https://raw.githubusercontent.com/aleehealey/minecraft_manager/main/ec2/setup.sh -o setup.sh
curl -fsSL https://raw.githubusercontent.com/aleehealey/minecraft_manager/main/ec2/minecraft.service -o minecraft.service
bash setup.sh
```

Then make sure the following exist under the Minecraft user's home directory (default `/home/ubuntu`):

- `server.jar` — the server binary. If you don't have one, the manager's UI can install Paper or Vanilla for you on first launch; just drop a placeholder `server.jar` first (e.g. `touch server.jar`) so the service unit resolves. Or install via SSH: `cd ~ && curl -fsSL -o server.jar <paper_jar_url>`.
- `eula.txt` with `eula=true` — Mojang requires EULA acceptance. The manager's install flow writes this for you; for a manual first launch: `echo 'eula=true' > ~/eula.txt`.

Start it:

```bash
sudo systemctl start minecraft.service
sudo journalctl -u minecraft.service -f
```

## AWS configuration required (one-time on your AWS account)

### IAM

The manager uses your local AWS CLI credentials. The IAM user needs at minimum:

```json
{
  "Version": "2012-10-17",
  "Statement": [
    {
      "Effect": "Allow",
      "Action": [
        "ec2:DescribeInstances",
        "ec2:StartInstances",
        "ec2:StopInstances"
      ],
      "Resource": "*"
    }
  ]
}
```

Tighten `Resource` to the specific instance ARN if you like.

### Security group

Open these inbound ports:

| Port    | Protocol | Source | Reason                          |
| ------- | -------- | ------ | ------------------------------- |
| `22`    | TCP      | your IP | SSH (manager and you)          |
| `25565` | TCP      | `0.0.0.0/0` | Minecraft client connections |

**Do not** open port `25575` (RCON) to the internet. The manager reaches RCON by SSH-tunneling in; the port only needs to listen on `localhost`-ish bindings inside the instance, which Minecraft does by default.

## Heap tuning

Edit `/home/ubuntu/jvm-args.env`:

```
JVM_ARGS=-Xmx6G -Xms3G
```

Then `sudo systemctl restart minecraft.service` (or use the "Restart MC" button in the UI).

## Rolling back the manager's footprint

If you ever want to remove everything the manager installed:

```bash
sudo systemctl disable --now minecraft.service
sudo rm /etc/systemd/system/minecraft.service
rm -rf ~/backups ~/downloads ~/jvm-args.env
```

This leaves your Minecraft world/config files untouched.
