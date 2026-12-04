import assert from "node:assert/strict";
import crypto from "node:crypto";
import fs from "node:fs";
import os from "node:os";
import path from "node:path";
import { afterEach, describe, it } from "node:test";
import {
  parseDriveFolderId,
  runPodBackup,
  slugifySegment,
  validateBackupDir,
  type FetchLike,
} from "./backup-pod-assets.ts";

const tempDirs: string[] = [];

function createTempDir(prefix: string): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

function writeFile(filePath: string, content: string): void {
  fs.mkdirSync(path.dirname(filePath), { recursive: true });
  fs.writeFileSync(filePath, content, "utf8");
}

function md5Hex(content: string): string {
  return crypto.createHash("md5").update(content, "utf8").digest("hex");
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    if (dir && fs.existsSync(dir)) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

describe("slugifySegment & parseDriveFolderId", () => {
  it("normalizes brand and collection names", () => {
    assert.equal(slugifySegment("KincsGoblin"), "kincsgoblin");
    assert.equal(slugifySegment("Core + Season 1 Drop"), "core-season-1-drop");
  });

  it("extracts Google Drive folder ID from URL or raw ID", () => {
    assert.equal(
      parseDriveFolderId(
        "https://drive.google.com/drive/folders/1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T?usp=drive_link",
      ),
      "1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T",
    );
    assert.equal(
      parseDriveFolderId("1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T"),
      "1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T",
    );
    assert.throws(() => parseDriveFolderId("invalid"), /Invalid GOOGLE_DRIVE_FOLDER_ID/);
  });
});

describe("validateBackupDir", () => {
  it("throws when POD_BACKUP_DIR is missing", () => {
    assert.throws(() => validateBackupDir(undefined), /Missing backup target/);
    assert.throws(() => validateBackupDir("   "), /Missing backup target/);
  });

  it("throws when POD_BACKUP_DIR does not exist", () => {
    const missing = path.join(os.tmpdir(), "nonexistent-pod-backup-dir-12345");
    assert.throws(() => validateBackupDir(missing), /does not exist/);
  });
});

describe("runPodBackup (local POD_BACKUP_DIR)", () => {
  it("copies assets, print-ready files, and manifest snapshot to structured backup folder", async () => {
    const rootDir = createTempDir("pod-root-");
    const backupDir = createTempDir("pod-backup-");

    writeFile(path.join(rootDir, "assets", "master-reference.png"), "master-ref-v1");
    writeFile(path.join(rootDir, "assets", "raw", "concept-1.png"), "concept-1");
    writeFile(path.join(rootDir, "ready-for-print", "design-a-tee-front.png"), "tee-front-binary");
    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({
        brand: "KincsGoblin",
        collection: "Core + Season 1 Drop",
        designs: [
          {
            id: "design-a",
            title: "Design A",
            files: {
              tee_front: { path: "ready-for-print/design-a-tee-front.png" },
            },
          },
        ],
      }),
    );

    const result = await runPodBackup({ rootDir, backupDir, env: {} });
    const expectedBase = path.join(backupDir, "kincsgoblin", "core-season-1-drop");

    assert.equal(result.mode, "local");
    assert.equal(result.targetDir, expectedBase);
    assert.equal(result.copied.length, 4);
    assert.equal(
      fs.readFileSync(path.join(expectedBase, "raw", "master-reference.png"), "utf8"),
      "master-ref-v1",
    );
    assert.equal(
      fs.readFileSync(path.join(expectedBase, "raw", "concept-1.png"), "utf8"),
      "concept-1",
    );
    assert.equal(
      fs.readFileSync(path.join(expectedBase, "ready-for-print", "design-a-tee-front.png"), "utf8"),
      "tee-front-binary",
    );
    assert.ok(fs.existsSync(path.join(expectedBase, "manifest.json")));
    assert.ok(fs.existsSync(path.join(expectedBase, "archive")));
  });

  it("protects existing differing files from overwrite unless --overwrite is passed", async () => {
    const rootDir = createTempDir("pod-root-");
    const backupDir = createTempDir("pod-backup-");

    const printRel = "ready-for-print/design-a-tee-front.png";
    writeFile(path.join(rootDir, printRel), "version-1");
    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({
        brand: "KincsGoblin",
        collection: "Season 1",
        designs: [{ id: "design-a", title: "Design A", files: { tee_front: { path: printRel } } }],
      }),
    );

    await runPodBackup({ rootDir, backupDir, env: {} });

    writeFile(path.join(rootDir, printRel), "version-2");
    const protectedRun = await runPodBackup({ rootDir, backupDir, env: {} });
    const backedUpFile = path.join(
      backupDir,
      "kincsgoblin",
      "season-1",
      "ready-for-print",
      "design-a-tee-front.png",
    );

    assert.deepEqual(protectedRun.skippedConflicts, ["ready-for-print/design-a-tee-front.png"]);
    assert.equal(fs.readFileSync(backedUpFile, "utf8"), "version-1");

    const overwriteRun = await runPodBackup({ rootDir, backupDir, overwrite: true, env: {} });
    assert.deepEqual(overwriteRun.overwritten, ["ready-for-print/design-a-tee-front.png"]);
    assert.equal(fs.readFileSync(backedUpFile, "utf8"), "version-2");
  });

  it("moves removed designs to archive/ when archive flag is enabled", async () => {
    const rootDir = createTempDir("pod-root-");
    const backupDir = createTempDir("pod-backup-");

    const keepRel = "ready-for-print/keep-tee.png";
    const oldRel = "ready-for-print/old-tee.png";
    writeFile(path.join(rootDir, keepRel), "keep");
    writeFile(path.join(rootDir, oldRel), "old");
    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({
        brand: "KincsGoblin",
        collection: "Season 1",
        designs: [
          { id: "keep", title: "Keep", files: { tee_front: { path: keepRel } } },
          { id: "old", title: "Old", files: { tee_front: { path: oldRel } } },
        ],
      }),
    );

    await runPodBackup({ rootDir, backupDir, env: {} });

    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({
        brand: "KincsGoblin",
        collection: "Season 1",
        designs: [{ id: "keep", title: "Keep", files: { tee_front: { path: keepRel } } }],
      }),
    );

    const fixedNow = new Date("2026-12-04T15:00:00.000Z");
    const archiveRun = await runPodBackup({
      rootDir,
      backupDir,
      env: {},
      overwrite: true,
      archive: true,
      now: fixedNow,
    });

    const base = path.join(backupDir, "kincsgoblin", "season-1");
    assert.equal(fs.existsSync(path.join(base, "ready-for-print", "old-tee.png")), false);
    assert.equal(
      fs.readFileSync(
        path.join(base, "archive", "2026-12-04T15-00-00-000Z", "ready-for-print", "old-tee.png"),
        "utf8",
      ),
      "old",
    );
    assert.equal(archiveRun.archived.length, 1);
  });

  it("throws listing all missing local files referenced in manifest.json", async () => {
    const rootDir = createTempDir("pod-root-");
    const backupDir = createTempDir("pod-backup-");

    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({
        brand: "KincsGoblin",
        collection: "Season 1",
        designs: [
          {
            id: "trust-issues",
            title: "Trust Issues",
            files: {
              tee_front: { path: "ready-for-print/missing-tee.png" },
              hoodie_front: { path: "ready-for-print/missing-hoodie.png" },
            },
          },
        ],
      }),
    );

    await assert.rejects(
      () => runPodBackup({ rootDir, backupDir, env: {} }),
      /trust-issues\.tee_front: ready-for-print\/missing-tee\.png[\s\S]*trust-issues\.hoodie_front: ready-for-print\/missing-hoodie\.png/,
    );
  });
});

describe("runPodBackup (Google Drive API v3)", () => {
  it("throws when Drive folder ID is set without credentials", async () => {
    const rootDir = createTempDir("pod-root-");
    writeFile(path.join(rootDir, "ready-for-print", "tee.png"), "png");
    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({
        brand: "KincsGoblin",
        collection: "Season 1",
        designs: [
          { id: "d1", title: "D1", files: { tee_front: { path: "ready-for-print/tee.png" } } },
        ],
      }),
    );

    await assert.rejects(
      () =>
        runPodBackup({
          rootDir,
          driveFolderId: "1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T",
          env: {},
        }),
      /Missing Google Drive credentials/,
    );
  });

  it("uploads, skips unchanged by MD5, protects conflicts, and archives via Drive API v3", async () => {
    const rootDir = createTempDir("pod-root-");
    writeFile(path.join(rootDir, "assets", "master-reference.png"), "master-v1");
    writeFile(path.join(rootDir, "ready-for-print", "keep.png"), "keep-bytes");
    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({
        brand: "KincsGoblin",
        collection: "Season 1",
        designs: [
          { id: "keep", title: "Keep", files: { tee_front: { path: "ready-for-print/keep.png" } } },
        ],
      }),
    );

    interface DriveNode {
      id: string;
      name: string;
      mimeType: string;
      parents: string[];
      md5Checksum?: string;
    }

    let nextId = 1;
    const nodes = new Map<string, DriveNode>([
      [
        "1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T",
        {
          id: "1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T",
          name: "POD-Backup",
          mimeType: "application/vnd.google-apps.folder",
          parents: [],
        },
      ],
    ]);

    const mockFetch: FetchLike = async (input, init) => {
      const url = typeof input === "string" ? input : input.toString();
      const method = init?.method ?? "GET";

      if (url === "https://oauth2.googleapis.com/token") {
        return new Response(JSON.stringify({ access_token: "test-token" }), { status: 200 });
      }

      if (
        url.startsWith(
          "https://www.googleapis.com/drive/v3/files/1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T?",
        )
      ) {
        return new Response(JSON.stringify(nodes.get("1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T")), {
          status: 200,
        });
      }

      if (url.startsWith("https://www.googleapis.com/drive/v3/files?") && method === "GET") {
        const parsed = new URL(url);
        const q = parsed.searchParams.get("q") ?? "";
        const parentMatch = q.match(/'([^']+)' in parents/);
        const parentId = parentMatch?.[1] ?? "";
        const nameMatch = q.match(/name = '([^']+)'/);
        const isFolderQuery = q.includes("mimeType = 'application/vnd.google-apps.folder'");

        const files = [...nodes.values()].filter((n) => {
          if (!n.parents.includes(parentId)) return false;
          if (isFolderQuery) {
            return (
              n.mimeType === "application/vnd.google-apps.folder" &&
              (!nameMatch || n.name === nameMatch[1])
            );
          }
          return n.mimeType !== "application/vnd.google-apps.folder";
        });
        return new Response(JSON.stringify({ files }), { status: 200 });
      }

      if (url.startsWith("https://www.googleapis.com/drive/v3/files?") && method === "POST") {
        const body = JSON.parse(String(init?.body)) as {
          name: string;
          mimeType: string;
          parents: string[];
        };
        const id = `folder-${nextId++}`;
        nodes.set(id, { id, name: body.name, mimeType: body.mimeType, parents: body.parents });
        return new Response(JSON.stringify({ id }), { status: 200 });
      }

      if (
        url.startsWith("https://www.googleapis.com/upload/drive/v3/files?") &&
        method === "POST"
      ) {
        const raw = Buffer.isBuffer(init?.body) ? init.body.toString("utf8") : String(init?.body);
        const metaMatch = raw.match(/\{[^\r\n]+\}/);
        const meta = JSON.parse(metaMatch![0]) as { name: string; parents: string[] };
        const id = `file-${nextId++}`;
        const contentStart = raw.indexOf("\r\n\r\n", raw.indexOf(metaMatch![0])) + 4;
        const contentEnd = raw.lastIndexOf("\r\n--kg-pod-backup-");
        const content = raw.slice(contentStart, contentEnd);
        nodes.set(id, {
          id,
          name: meta.name,
          mimeType: "application/octet-stream",
          parents: meta.parents,
          md5Checksum: md5Hex(content),
        });
        return new Response(JSON.stringify({ id }), { status: 200 });
      }

      if (url.startsWith("https://www.googleapis.com/drive/v3/files/") && method === "PATCH") {
        const parsed = new URL(url);
        const fileId = parsed.pathname.split("/").pop()!;
        const node = nodes.get(fileId)!;
        const addParents = parsed.searchParams.get("addParents")?.split(",") ?? [];
        const removeParents = new Set(parsed.searchParams.get("removeParents")?.split(",") ?? []);
        node.parents = [...node.parents.filter((p) => !removeParents.has(p)), ...addParents];
        return new Response(JSON.stringify({ id: fileId }), { status: 200 });
      }

      throw new Error(`Unexpected fetch: ${method} ${url}`);
    };

    const env = {
      GOOGLE_DRIVE_FOLDER_ID:
        "https://drive.google.com/drive/folders/1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T?usp=drive_link",
      GOOGLE_DRIVE_CLIENT_ID: "cid",
      GOOGLE_DRIVE_CLIENT_SECRET: "csec",
      GOOGLE_DRIVE_REFRESH_TOKEN: "rtok",
    };

    const first = await runPodBackup({ rootDir, env, fetchFn: mockFetch });
    assert.equal(first.mode, "google-drive");
    assert.equal(
      first.targetDir,
      "gdrive://1Si6ZnIURuJHA84ivgLbOqlQqFqGEWP6T/kincsgoblin/season-1",
    );
    assert.equal(first.copied.length, 3);

    // Second run with same files -> all unchanged via MD5
    const second = await runPodBackup({ rootDir, env, fetchFn: mockFetch });
    assert.equal(second.unchanged.length, 3);
    assert.equal(second.copied.length, 0);

    // Modify keep.png without --overwrite -> skipped-conflict
    writeFile(path.join(rootDir, "ready-for-print", "keep.png"), "keep-v2");
    const third = await runPodBackup({ rootDir, env, fetchFn: mockFetch });
    assert.deepEqual(third.skippedConflicts, ["ready-for-print/keep.png"]);

    // Remove keep.png from manifest and run with --archive -> moved to archive/
    writeFile(
      path.join(rootDir, "ready-for-print", "manifest.json"),
      JSON.stringify({ brand: "KincsGoblin", collection: "Season 1", designs: [] }),
    );
    const fourth = await runPodBackup({
      rootDir,
      env,
      fetchFn: mockFetch,
      archive: true,
      now: new Date("2026-12-04T15:30:00.000Z"),
    });
    assert.deepEqual(fourth.archived, [
      "archive/2026-12-04T15-30-00-000Z/ready-for-print/keep.png",
    ]);
  });
});
