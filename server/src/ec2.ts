import {
  EC2Client,
  DescribeInstancesCommand,
  StartInstancesCommand,
  StopInstancesCommand,
} from "@aws-sdk/client-ec2";
import { config } from "./config.js";

const client = new EC2Client({ region: config.awsRegion });

export type Ec2State =
  | "pending"
  | "running"
  | "shutting-down"
  | "terminated"
  | "stopping"
  | "stopped"
  | "unknown";

export interface Ec2Status {
  instanceId: string;
  state: Ec2State;
  publicDnsName: string | null;
  publicIpAddress: string | null;
}

export async function getEc2Status(): Promise<Ec2Status> {
  const res = await client.send(
    new DescribeInstancesCommand({ InstanceIds: [config.ec2InstanceId] }),
  );
  const inst = res.Reservations?.[0]?.Instances?.[0];
  return {
    instanceId: config.ec2InstanceId,
    state: (inst?.State?.Name as Ec2State) ?? "unknown",
    publicDnsName: inst?.PublicDnsName || null,
    publicIpAddress: inst?.PublicIpAddress || null,
  };
}

export async function startEc2(): Promise<void> {
  await client.send(
    new StartInstancesCommand({ InstanceIds: [config.ec2InstanceId] }),
  );
}

export async function stopEc2(): Promise<void> {
  await client.send(
    new StopInstancesCommand({ InstanceIds: [config.ec2InstanceId] }),
  );
}
