#!/usr/bin/env node
import { readdirSync, readFileSync, statSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

const ROOT = process.cwd();

const IGNORED_DIRS = new Set([
  ".git",
  "node_modules",
  ".next",
  "dist",
  "dist-electron",
  "coverage",
  ".turbo"
]);

const IGNORED_FILES = new Set([
  "package-lock.json",
  ".env.example"
]);

const SECRET_RULES = [
  { name: "AWS Access Key ID", regex: /\bAKIA[0-9A-Z]{16}\b/g },
  { name: "OpenAI Secret Key", regex: /\bsk-(?:proj-)?[A-Za-z0-9_-]{32,}\b/g },
  { name: "Anthropic Secret Key", regex: /\bsk-ant-[A-Za-z0-9_-]{24,}\b/g },
  { name: "GitHub Personal Access Token", regex: /\b(?:ghp|gho|ghu|ghs|ghr)_[A-Za-z0-9]{30,}\b/g },
  { name: "GitHub Fine-Grained PAT", regex: /\bgithub_pat_[A-Za-z0-9_]{30,}\b/g },
  { name: "Stripe Live Secret Key", regex: /\bsk_live_[0-9a-zA-Z]{24,}\b/g },
  { name: "PEM Private Key Block", regex: /-----BEGIN (?:RSA |EC |DSA |OPENSSH )?PRIVATE KEY-----/g },
  { name: "Slack Bot/User Token", regex: /\bxox[baprs]-[0-9]{10,}-[A-Za-z0-9-]{10,}\b/g }
];

function isTextFile(filePath) {
  const ext = path.extname(filePath).toLowerCase();
  const binaryExts = new Set([
    ".png", ".jpg", ".jpeg", ".gif", ".webp", ".ico", ".woff", ".woff2",
    ".ttf", ".eot", ".zip", ".gz", ".tar", ".pdf", ".exe", ".dll", ".node", ".db", ".sqlite"
  ]);
  return !binaryExts.has(ext);
}

function walk(dir, files = []) {
  for (const entry of readdirSync(dir)) {
    if (IGNORED_DIRS.has(entry)) continue;
    const full = path.join(dir, entry);
    const stat = statSync(full);
    if (stat.isDirectory()) {
      walk(full, files);
    } else if (stat.isFile()) {
      if (IGNORED_FILES.has(entry) || entry.endsWith(".tsbuildinfo")) continue;
      if (isTextFile(full) && stat.size <= 2 * 1024 * 1024) {
        files.push(full);
      }
    }
  }
  return files;
}

export function scanRepositoryForSecrets(rootDir = ROOT) {
  const files = walk(rootDir);
  const findings = [];

  for (const file of files) {
    const rel = path.relative(rootDir, file).replace(/\\/g, "/");
    const content = readFileSync(file, "utf8");
    const lines = content.split(/\r?\n/);

    for (let i = 0; i < lines.length; i += 1) {
      const line = lines[i];
      if (line.includes("secret-scan:ignore")) continue;
      for (const rule of SECRET_RULES) {
        rule.regex.lastIndex = 0;
        const match = rule.regex.exec(line);
        if (match) {
          findings.push({
            file: rel,
            line: i + 1,
            rule: rule.name,
            snippet: match[0].slice(0, 12) + "..."
          });
        }
      }
    }
  }

  return { scannedFiles: files.length, findings };
}

if (process.argv[1] && import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href) {
  const result = scanRepositoryForSecrets(ROOT);
  if (result.findings.length > 0) {
    console.error(`Secret scan FAILED: ${result.findings.length} finding(s) across ${result.scannedFiles} files:`);
    for (const f of result.findings) {
      console.error(`  - ${f.file}:${f.line} [${f.rule}] (${f.snippet})`);
    }
    process.exit(1);
  }
  console.log(`Secret scan PASSED: 0 findings across ${result.scannedFiles} files.`);
}
