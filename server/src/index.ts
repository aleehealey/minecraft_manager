import express from "express";
import cors from "cors";
import { z } from "zod";
import { config } from "./config.js";
import { getEc2Status, startEc2, stopEc2 } from "./ec2.js";
import { RemoteNotReachableError } from "./ssh.js";
import {
  deleteBackup,
  deleteWorld,
  enableRcon,
  getMinecraftStatus,
  getRconStatus,
  getWorldsOverview,
  installVersion,
  readOps,
  readProperties,
  resolveMojangProfile,
  restartMinecraft,
  restoreWorld,
  runConsole,
  snapshotWorld,
  startMinecraft,
  stopMinecraft,
  tailLogs,
  writeOps,
  writeProperties,
} from "./minecraft.js";
import { listVersions, resolveVersion } from "./versions.js";

const app = express();
app.use(cors());
app.use(express.json({ limit: "1mb" }));

function wrap(fn: (req: express.Request, res: express.Response) => Promise<unknown>) {
  return async (req: express.Request, res: express.Response) => {
    try {
      const out = await fn(req, res);
      if (!res.headersSent) res.json(out);
    } catch (err) {
      const msg = err instanceof Error ? err.message : String(err);
      if (err instanceof RemoteNotReachableError) {
        res.status(503).json({ error: msg, remoteReachable: false });
      } else {
        console.error(err);
        res.status(500).json({ error: msg });
      }
    }
  };
}

app.get(
  "/api/status",
  wrap(async () => {
    const ec2 = await getEc2Status();
    if (ec2.state !== "running") {
      return { ec2, minecraft: null, remoteReachable: false };
    }
    try {
      const minecraft = await getMinecraftStatus();
      return { ec2, minecraft, remoteReachable: true };
    } catch (err) {
      return {
        ec2,
        minecraft: null,
        remoteReachable: false,
        remoteError: err instanceof Error ? err.message : String(err),
      };
    }
  }),
);

app.post(
  "/api/ec2/start",
  wrap(async () => {
    await startEc2();
    return { ok: true };
  }),
);

app.post(
  "/api/ec2/stop",
  wrap(async () => {
    await stopEc2();
    return { ok: true };
  }),
);

app.post(
  "/api/minecraft/start",
  wrap(async () => {
    await startMinecraft();
    return { ok: true };
  }),
);

app.post(
  "/api/minecraft/stop",
  wrap(async () => {
    await stopMinecraft();
    return { ok: true };
  }),
);

app.post(
  "/api/minecraft/restart",
  wrap(async () => {
    await restartMinecraft();
    return { ok: true };
  }),
);

const flavorSchema = z.enum(["paper", "vanilla"]);

app.get(
  "/api/versions",
  wrap(async (req) => {
    const flavor = flavorSchema.parse(req.query.flavor);
    const versions = await listVersions(flavor);
    return { flavor, versions };
  }),
);

const installSchema = z.object({
  flavor: flavorSchema,
  version: z.string().min(1),
  backupWorld: z.boolean().default(true),
  keepWorld: z.boolean().default(true),
});

app.post(
  "/api/install",
  wrap(async (req) => {
    const body = installSchema.parse(req.body);
    const result = await installVersion(body.flavor, body.version, {
      backupWorld: body.backupWorld,
      keepWorld: body.keepWorld,
    });
    return result;
  }),
);

app.get(
  "/api/versions/resolve",
  wrap(async (req) => {
    const flavor = flavorSchema.parse(req.query.flavor);
    const version = z.string().min(1).parse(req.query.version);
    return resolveVersion(flavor, version);
  }),
);

app.get(
  "/api/properties",
  wrap(async () => {
    return { properties: await readProperties() };
  }),
);

app.put(
  "/api/properties",
  wrap(async (req) => {
    const body = z
      .object({ properties: z.record(z.string(), z.string()) })
      .parse(req.body);
    await writeProperties(body.properties);
    return { ok: true, properties: await readProperties() };
  }),
);

app.get(
  "/api/ops",
  wrap(async () => {
    return { ops: await readOps() };
  }),
);

app.put(
  "/api/ops",
  wrap(async (req) => {
    const body = z
      .object({
        ops: z.array(
          z.object({
            uuid: z.string(),
            name: z.string(),
            level: z.number().int().min(1).max(4),
            bypassesPlayerLimit: z.boolean(),
          }),
        ),
      })
      .parse(req.body);
    await writeOps(body.ops);
    return { ok: true, ops: await readOps() };
  }),
);

app.post(
  "/api/ops/resolve",
  wrap(async (req) => {
    const body = z.object({ username: z.string().min(1) }).parse(req.body);
    return resolveMojangProfile(body.username);
  }),
);

app.delete(
  "/api/world",
  wrap(async () => {
    return deleteWorld();
  }),
);

app.get(
  "/api/worlds",
  wrap(async () => {
    return getWorldsOverview();
  }),
);

app.post(
  "/api/worlds/snapshot",
  wrap(async (req) => {
    const body = z
      .object({ name: z.string().max(60).optional() })
      .parse(req.body ?? {});
    return snapshotWorld(body.name);
  }),
);

app.post(
  "/api/worlds/restore",
  wrap(async (req) => {
    const body = z.object({ file: z.string().min(1) }).parse(req.body);
    return restoreWorld(body.file);
  }),
);

app.delete(
  "/api/worlds/backup",
  wrap(async (req) => {
    const file = z.string().min(1).parse(req.query.file);
    await deleteBackup(file);
    return { ok: true };
  }),
);

app.get(
  "/api/console/status",
  wrap(async () => {
    return getRconStatus();
  }),
);

app.post(
  "/api/console/enable",
  wrap(async () => {
    const r = await enableRcon();
    // Don't ship the password back to the browser; it's stored in server.properties.
    return { ok: true, port: r.port, restarted: r.restarted };
  }),
);

app.post(
  "/api/console",
  wrap(async (req) => {
    const body = z.object({ command: z.string().min(1).max(2000) }).parse(req.body);
    return runConsole(body.command);
  }),
);

app.get(
  "/api/logs",
  wrap(async (req) => {
    const lines = Number(req.query.lines ?? 500);
    return tailLogs(Number.isFinite(lines) ? lines : 500);
  }),
);

app.listen(config.port, () => {
  console.log(`[minecraft-manager] listening on http://localhost:${config.port}`);
  console.log(
    `[minecraft-manager] EC2 instance tagged ${config.ec2InstanceName} in ${config.awsRegion}${config.githubToken ? " (on/off with backups via " + config.infraRepo + ")" : ""}`,
  );
});
