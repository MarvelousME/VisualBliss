import { execFile } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import type { SafeZipInventory } from "./zip-safety";

export interface IsolatedBuildRequest {
  inventory: SafeZipInventory;
  /**
   * Explicit owner/user approval is mandatory before executing any build command.
   */
  approved: boolean;
  command?: "npm";
  args?: string[];
  timeoutMs?: number;
}

export interface IsolatedBuildResult {
  executed: boolean;
  exitCode: number;
  stdout: string;
  stderr: string;
  strippedSecretKeys: string[];
}

const SAFE_ENV_ALLOWLIST = new Set(["PATH", "SystemRoot", "TEMP", "TMP", "LANG", "LC_ALL"]);

export function buildNoSecretEnvironment(sourceEnv: NodeJS.ProcessEnv = process.env): {
  env: Record<string, string>;
  strippedKeys: string[];
} {
  const env: Record<string, string> = {
    NODE_ENV: "production",
    npm_config_ignore_scripts: "true",
    npm_config_audit: "false",
    npm_config_fund: "false"
  };
  const strippedKeys: string[] = [];

  for (const [key, value] of Object.entries(sourceEnv)) {
    if (value === undefined) continue;
    if (SAFE_ENV_ALLOWLIST.has(key)) {
      env[key] = value;
    } else {
      strippedKeys.push(key);
    }
  }
  return { env, strippedKeys };
}

/**
 * Runs an explicitly approved build in a fresh temporary workspace with ALL host
 * secrets stripped from the environment and lifecycle scripts disabled.
 */
export async function runIsolatedFrameworkBuild(req: IsolatedBuildRequest): Promise<IsolatedBuildResult> {
  if (!req.approved) {
    throw new Error("Explicit approval (approved: true) is required before executing an isolated framework build");
  }

  const workDir = await mkdtemp(path.join(tmpdir(), "visualbliss-isolated-build-"));
  const { env, strippedKeys } = buildNoSecretEnvironment();
  env.HOME = workDir;
  env.USERPROFILE = workDir;

  try {
    for (const entry of req.inventory.entries) {
      const target = path.resolve(workDir, entry.path);
      if (!target.startsWith(`${path.resolve(workDir)}${path.sep}`)) {
        throw new Error(`Refusing to write outside isolated workdir: ${entry.path}`);
      }
      await mkdir(path.dirname(target), { recursive: true });
      await writeFile(target, entry.data);
    }

    const command = req.command ?? "npm";
    const args = req.args ?? ["run", "build", "--ignore-scripts"];
    const timeoutMs = Math.min(60_000, Math.max(2_000, req.timeoutMs ?? 30_000));

    return await new Promise<IsolatedBuildResult>((resolve) => {
      execFile(
        /*turbopackIgnore: true*/ command,
        args,
        {
          cwd: workDir,
          env: env as NodeJS.ProcessEnv,
          timeout: timeoutMs,
          maxBuffer: 2 * 1024 * 1024,
          shell: process.platform === "win32"
        },
        (error, stdout, stderr) => {
          const exitCode = error && typeof (error as { code?: unknown }).code === "number"
            ? Number((error as { code: number }).code)
            : error ? 1 : 0;
          resolve({
            executed: true,
            exitCode,
            stdout: String(stdout ?? "").slice(0, 64_000),
            stderr: String(stderr ?? "").slice(0, 64_000),
            strippedSecretKeys: strippedKeys
          });
        }
      );
    });
  } finally {
    await rm(workDir, { recursive: true, force: true });
  }
}
