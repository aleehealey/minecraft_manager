import { exec } from "./ssh.js";

export interface RconResult {
  response: string;
}

// Runs the RCON client *on the EC2 itself* via SSH exec. This avoids
// having to open the port in the security group and sidesteps ssh2's
// forwardOut quirks. Python 3 is installed on Ubuntu 24.04 by default.
const PY_RCON = `
import socket, struct, sys
host = "127.0.0.1"
port = int(sys.argv[1])
password = sys.argv[2]
cmd = sys.argv[3]
s = socket.socket(); s.settimeout(10); s.connect((host, port))
def send(pid, ptype, body):
    b = body.encode() + b"\\x00"
    pkt = struct.pack("<ii", pid, ptype) + b + b"\\x00"
    s.sendall(struct.pack("<i", len(pkt)) + pkt)
def recv():
    r = b""
    while len(r) < 4:
        chunk = s.recv(4 - len(r))
        if not chunk: raise SystemExit("RCON closed before response")
        r += chunk
    length = struct.unpack("<i", r)[0]
    d = b""
    while len(d) < length:
        chunk = s.recv(length - len(d))
        if not chunk: raise SystemExit("RCON closed mid-response")
        d += chunk
    pid, ptype = struct.unpack("<ii", d[:8])
    return pid, ptype, d[8:-2].decode("utf-8", errors="replace")
send(1, 3, password)
pid, ptype, payload = recv()
if pid == -1:
    print("AUTH_FAIL", file=sys.stderr); sys.exit(2)
send(2, 2, cmd)
# Pipelining trick: send a sentinel empty exec. Minecraft responds to
# packets in order, so when we see the sentinel echo we know the real
# response is complete, even if it spans multiple packets.
send(999, 2, "")
out = ""
while True:
    pid, ptype, payload = recv()
    if pid == 999: break
    out += payload
sys.stdout.write(out)
`.trim();

function shellQuote(arg: string): string {
  return `'${arg.replace(/'/g, `'\\''`)}'`;
}

export async function sendRconCommand(
  command: string,
  opts: { port: number; password: string },
): Promise<RconResult> {
  const cmd =
    `python3 -c ${shellQuote(PY_RCON)} ` +
    `${opts.port} ${shellQuote(opts.password)} ${shellQuote(command)}`;
  const result = await exec(cmd);
  if (result.code !== 0) {
    const err = (result.stderr || result.stdout).trim();
    if (/AUTH_FAIL/.test(err)) {
      throw new Error(
        "RCON authentication failed. The password in server.properties may have been edited externally — click 'Enable console' again to reset.",
      );
    }
    throw new Error(`RCON failed: ${err || `exit ${result.code}`}`);
  }
  return { response: result.stdout };
}
