import "dotenv/config";
import path from "node:path";
import fs from "node:fs";

function required(name: string, fallback?: string): string {
  const v = process.env[name] ?? fallback;
  if (!v) throw new Error(`Missing required env var: ${name}`);
  return v;
}

const sshKeyPathRaw = required("SSH_KEY_PATH", "../../minecraft.pem");
const sshKeyPath = path.isAbsolute(sshKeyPathRaw)
  ? sshKeyPathRaw
  : path.resolve(process.cwd(), sshKeyPathRaw);

if (!fs.existsSync(sshKeyPath)) {
  throw new Error(`SSH key not found at: ${sshKeyPath}. Set SSH_KEY_PATH in server/.env.`);
}

export const config = {
  awsRegion: required("AWS_REGION", "us-west-2"),
  ec2InstanceId: required("EC2_INSTANCE_ID"),
  sshUser: required("SSH_USER", "ubuntu"),
  sshKeyPath,
  mcDir: required("MC_DIR", "/home/ubuntu"),
  port: Number(process.env.PORT ?? 4000),
};

export type AppConfig = typeof config;
