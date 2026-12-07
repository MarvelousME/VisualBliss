import { NextRequest, NextResponse } from "next/server";
import * as yauzl from "yauzl";
import { htmlToWebsite } from "@visualbliss/shared";
import { authenticateRequest, hasRole, sameOriginForCookieMutation } from "../../../../lib/auth";
import { createProject } from "../../../../lib/project-service";
import { readRequestBodyWithinLimit } from "../../../../lib/read-limited-body";

const archiveLimit = 100 * 1024 * 1024;
const entryLimit = 10 * 1024 * 1024;
const htmlLimit = 5 * 1024 * 1024;
const maxEntries = 1000;

function isSafeEntryName(name: string): boolean {
  if (!name || name.includes("\0") || name.includes("\\") || name.startsWith("/") || /^[a-z]:/i.test(name)) return false;
  return name.split("/").every((segment) => segment !== "..");
}

export async function POST(request: NextRequest) {
  const principal = await authenticateRequest(request);
  if (!principal) return NextResponse.json({ error: "Authentication required" }, { status: 401 });
  if (!hasRole(principal, "EDITOR")) return NextResponse.json({ error: "Editor role required" }, { status: 403 });
  if (!sameOriginForCookieMutation(request, principal)) return NextResponse.json({ error: "Invalid request origin" }, { status: 403 });
  const contentLength = Number(request.headers.get("content-length") ?? 0);
  const maxRequestBytes = archiveLimit + 1024 * 1024;
  if (contentLength > maxRequestBytes) return NextResponse.json({ error: "ZIP upload exceeds 100 MB" }, { status: 413 });
  const body = await readRequestBodyWithinLimit(request, maxRequestBytes);
  if (!body) return NextResponse.json({ error: "ZIP upload exceeds 100 MB" }, { status: 413 });
  const requestBody = new Uint8Array(body.byteLength);
  requestBody.set(body);
  let form: FormData;
  try {
    form = await new Request(request.url, {
      method: "POST",
      headers: { "content-type": request.headers.get("content-type") ?? "" },
      body: requestBody
    }).formData();
  } catch {
    return NextResponse.json({ error: "Invalid multipart ZIP upload" }, { status: 400 });
  }
  const file = form.get("file");
  if (!(file instanceof Blob) || file.size === 0 || file.size > archiveLimit) {
    return NextResponse.json({ error: "ZIP must be 1 byte to 100 MB" }, { status: 400 });
  }

  const bytes = Buffer.from(await file.arrayBuffer());
  const zip = await yauzl.fromBufferPromise(bytes, {
    autoClose: false,
    lazyEntries: true,
    validateEntrySizes: true,
    strictFileNames: true
  });
  const names = new Set<string>();
  let expandedBytes = 0;
  let entryCount = 0;
  let selectedHtml: { name: string; content: string } | null = null;
  try {
    if (zip.entryCount > maxEntries) return NextResponse.json({ error: "ZIP contains too many entries" }, { status: 400 });
    for await (const entry of zip.eachEntry()) {
      entryCount++;
      const name = entry.fileName;
      const normalizedName = name.normalize("NFC").toLocaleLowerCase("en-US");
      const unixMode = (entry.externalFileAttributes >>> 16) & 0o170000;
      if (!isSafeEntryName(name) || yauzl.validateFileName(name) || names.has(normalizedName) || unixMode === 0o120000) {
        return NextResponse.json({ error: "ZIP contains an unsafe, duplicate, or symbolic-link entry" }, { status: 400 });
      }
      names.add(normalizedName);
      if (entry.generalPurposeBitFlag & 1 || !entry.canDecodeFileData()) {
        return NextResponse.json({ error: "Encrypted or unsupported ZIP entries are not accepted" }, { status: 400 });
      }
      if (entry.uncompressedSize > entryLimit || entry.uncompressedSize > archiveLimit) {
        return NextResponse.json({ error: "ZIP entry exceeds extraction limits" }, { status: 400 });
      }
      if (entry.uncompressedSize > 1024 * 1024 && (entry.compressedSize === 0 || entry.uncompressedSize / entry.compressedSize > 100)) {
        return NextResponse.json({ error: "ZIP compression ratio exceeds the safety limit" }, { status: 400 });
      }

      const isHtml = /\.html?$/i.test(name);
      const chunks: Buffer[] = [];
      let entryBytes = 0;
      const stream = await zip.openReadStreamPromise(entry);
      for await (const chunk of stream) {
        const data = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
        entryBytes += data.length;
        expandedBytes += data.length;
        if (entryBytes > entryLimit || expandedBytes > archiveLimit) {
          stream.destroy(new Error("ZIP expanded data limit exceeded"));
          throw new Error("ZIP expanded data limit exceeded");
        }
        if (isHtml) {
          if (entryBytes > htmlLimit) {
            stream.destroy(new Error("HTML entry limit exceeded"));
            throw new Error("HTML entry exceeds the 5 MB parsing limit");
          }
          chunks.push(data);
        }
      }
      if (isHtml && entryBytes > 0) {
        const candidate = { name, content: Buffer.concat(chunks).toString("utf8") };
        if (!selectedHtml || /(^|\/)index\.html?$/i.test(name)) selectedHtml = candidate;
      }
    }
  } catch (error) {
    const message = error instanceof Error ? error.message : "ZIP could not be safely read";
    return NextResponse.json({ error: message }, { status: 400 });
  } finally {
    zip.close();
  }

  if (!selectedHtml) return NextResponse.json({ error: "ZIP must contain a supported HTML document" }, { status: 400 });
  try {
    const website = htmlToWebsite(selectedHtml.content, "import", selectedHtml.name.split("/").at(-1)?.replace(/\.html?$/i, ""));
    const saved = await createProject(principal, website, website.title);
    return NextResponse.json({ id: saved.project.id, website: saved.website, entries: entryCount }, { status: 201 });
  } catch (error) {
    const message = error instanceof Error ? error.message : "HTML document could not be imported";
    return NextResponse.json({ error: message }, { status: 400 });
  }
}
