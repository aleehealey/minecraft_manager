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
  // Optional: the server is found by its Name tag (EC2_INSTANCE_NAME).
  ec2InstanceId: process.env.EC2_INSTANCE_ID || "",
  ec2InstanceName: process.env.EC2_INSTANCE_NAME || "minecraft",
  // GitHub token allowed to run Actions on the aws-infra repo. With it,
  // Stop backs up the disk and deletes the server, and Start restores it.
  githubToken: process.env.GITHUB_TOKEN || "",
  infraRepo: process.env.INFRA_REPO || "aleehealey/aws-infra",
  infraWorkflow: process.env.INFRA_WORKFLOW || "minecraft.yml",
  sshUser: required("SSH_USER", "ubuntu"),
  sshKeyPath,
  mcDir: required("MC_DIR", "/home/ubuntu"),
  port: Number(process.env.PORT ?? 4000),
};

export type AppConfig = typeof config;
