import {
  EC2Client,
  DescribeInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
  type Instance,
} from "@aws-sdk/client-ec2";
import { config } from "./config.js";

const client = new EC2Client({ region: config.awsRegion });

// "absent" means the server has been turned off: only a backup of its disk
// exists, and turning it on builds a new server from that backup.
export type Ec2State =
  | "pending"
  | "running"
  | "shutting-down"
  | "terminated"
  | "stopping"
  | "stopped"
  | "absent"
  | "unknown";

export interface Ec2Status {
  instanceId: string;
  state: Ec2State;
  publicDnsName: string | null;
  publicIpAddress: string | null;
  // true when Start/Stop go through the aws-infra "minecraft" workflow
  // (Stop backs up the disk and deletes the server; Start restores it).
  usesBackups: boolean;
}

const LIVE_STATES = ["pending", "running", "stopping", "stopped"];

// The server is found by its Name tag, because each time it's turned back on
// it is a new instance with a new ID. EC2_INSTANCE_ID, if set, is only used
// while that instance still exists.
async function findInstance(): Promise<Instance | undefined> {
  const byName = await client.send(
    new DescribeInstancesCommand({
      Filters: [
        { Name: "tag:Name", Values: [config.ec2InstanceName] },
        { Name: "instance-state-name", Values: LIVE_STATES },
      ],
    }),
  );
  const found = byName.Reservations?.flatMap((r) => r.Instances ?? []) ?? [];
  if (found.length > 0) return found[0];

  if (config.ec2InstanceId) {
    try {
      const byId = await client.send(
        new DescribeInstancesCommand({ InstanceIds: [config.ec2InstanceId] }),
      );
      const inst = byId.Reservations?.[0]?.Instances?.[0];
      if (inst?.State?.Name && LIVE_STATES.includes(inst.State.Name)) {
        return inst;
      }
    } catch {
      // The instance no longer exists.
    }
  }
  return undefined;
}

export async function getEc2Status(): Promise<Ec2Status> {
  const inst = await findInstance();
  if (!inst) {
    return {
      instanceId: "",
      state: "absent",
      publicDnsName: null,
      publicIpAddress: null,
      usesBackups: !!config.githubToken,
    };
  }
  return {
    instanceId: inst.InstanceId ?? "",
    state: (inst.State?.Name as Ec2State) ?? "unknown",
    publicDnsName: inst.PublicDnsName || null,
    publicIpAddress: inst.PublicIpAddress || null,
    usesBackups: !!config.githubToken,
  };
}

// Runs the aws-infra "minecraft" workflow with action "on" or "off".
async function runInfraWorkflow(action: "on" | "off"): Promise<void> {
  const url = `https://api.github.com/repos/${config.infraRepo}/actions/workflows/${config.infraWorkflow}/dispatches`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      Accept: "application/vnd.github+json",
      Authorization: `Bearer ${config.githubToken}`,
      "X-GitHub-Api-Version": "2022-11-28",
    },
    body: JSON.stringify({ ref: "main", inputs: { action } }),
  });
  if (!res.ok) {
    const text = await res.text();
    throw new Error(
      `GitHub refused to run the ${action} workflow (${res.status}): ${text}`,
    );
  }
}

export async function startEc2(): Promise<void> {
  const inst = await findInstance();
  if (inst?.InstanceId && inst.State?.Name === "stopped") {
    await client.send(
      new StartInstancesCommand({ InstanceIds: [inst.InstanceId] }),
    );
    return;
  }
  if (inst) return; // already running or on its way
  if (!config.githubToken) {
    throw new Error(
      "The server is off and only its backup exists. Set GITHUB_TOKEN in server/.env so Start can restore it, or run the minecraft workflow in aws-infra.",
    );
  }
  await runInfraWorkflow("on");
}

export async function stopEc2(): Promise<void> {
  if (config.githubToken) {
    // Stops the server, backs up its disk, then deletes the server.
    await runInfraWorkflow("off");
    return;
  }
  const inst = await findInstance();
  if (!inst?.InstanceId) return;
  await client.send(
    new StopInstancesCommand({ InstanceIds: [inst.InstanceId] }),
  );
}
