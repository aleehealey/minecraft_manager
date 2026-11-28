import { Client, type ConnectConfig, type SFTPWrapper } from "ssh2";
import fs from "node:fs";
import { config } from "./config.js";
import { getEc2Status } from "./ec2.js";

export class RemoteNotReachableError extends Error {
  constructor(message: string) {
    super(message);
    this.name = "RemoteNotReachableError";
  }
}

async function buildConnectConfig(): Promise<ConnectConfig> {
  const status = await getEc2Status();
  if (status.state !== "running") {
    throw new RemoteNotReachableError(
      `EC2 instance is ${status.state}, not running. Start it first.`,
    );
  }
  if (!status.publicDnsName && !status.publicIpAddress) {
    throw new RemoteNotReachableError("EC2 running but has no public address yet.");
  }
  return {
    host: status.publicDnsName ?? status.publicIpAddress!,
    port: 22,
    username: config.sshUser,
    privateKey: fs.readFileSync(config.sshKeyPath),
    readyTimeout: 15000,
    keepaliveInterval: 10000,
  };
}

function connect(cc: ConnectConfig): Promise<Client> {
  return new Promise((resolve, reject) => {
    const c = new Client();
    c.on("ready", () => resolve(c));
    c.on("error", reject);
    c.connect(cc);
  });
}

export interface ExecResult {
  stdout: string;
  stderr: string;
  code: number;
}

export async function exec(cmd: string): Promise<ExecResult> {
  const cc = await buildConnectConfig();
  const client = await connect(cc);
  try {
    return await new Promise<ExecResult>((resolve, reject) => {
      client.exec(cmd, (err, stream) => {
        if (err) return reject(err);
        let stdout = "";
        let stderr = "";
        let code = 0;
        stream
          .on("close", (c: number) => {
            code = c ?? 0;
            resolve({ stdout, stderr, code });
          })
          .on("data", (d: Buffer) => {
            stdout += d.toString();
          })
          .stderr.on("data", (d: Buffer) => {
            stderr += d.toString();
          });
      });
    });
  } finally {
    client.end();
  }
}

async function withSftp<T>(fn: (sftp: SFTPWrapper) => Promise<T>): Promise<T> {
  const cc = await buildConnectConfig();
  const client = await connect(cc);
  try {
    const sftp = await new Promise<SFTPWrapper>((resolve, reject) => {
      client.sftp((err, s) => (err ? reject(err) : resolve(s)));
    });
    try {
      return await fn(sftp);
    } finally {
      sftp.end();
    }
  } finally {
    client.end();
  }
}

export async function readFile(remotePath: string): Promise<string> {
  return withSftp(
    (sftp) =>
      new Promise((resolve, reject) => {
        sftp.readFile(remotePath, (err, data) => {
          if (err) return reject(err);
          resolve(data.toString("utf8"));
        });
      }),
  );
}

export async function writeFile(remotePath: string, content: string): Promise<void> {
  return withSftp(
    (sftp) =>
      new Promise((resolve, reject) => {
        sftp.writeFile(remotePath, Buffer.from(content, "utf8"), (err) => {
          if (err) return reject(err);
          resolve();
        });
      }),
  );
}
