import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export interface ManifestFileEntry {
  path: string;
  width?: number;
  height?: number;
}

export interface ManifestDesign {
  id: string;
  title: string;
  files?: Record<string, ManifestFileEntry | undefined>;
}

export interface PodManifest {
  brand: string;
  collection: string;
  designs: ManifestDesign[];
}

export type FetchLike = typeof fetch;

export interface BackupOptions {
  rootDir: string;
  backupDir?: string;
  driveFolderId?: string;
  env?: Record<string, string | undefined>;
  fetchFn?: FetchLike;
  overwrite?: boolean;
  archive?: boolean;
  dryRun?: boolean;
  now?: Date;
}

export type CopyOutcome = "copied" | "overwritten" | "unchanged" | "skipped-conflict";

export interface BackupResult {
  mode: "google-drive" | "local";
  targetDir: string;
  copied: string[];
  overwritten: string[];
  unchanged: string[];
  skippedConflicts: string[];
  archived: string[];
}

interface RemoteFileEntry {
  id: string;
  name: string;
  md5?: string;
}

interface BackupStorage {
  readonly mode: "google-drive" | "local";
  readonly rootTargetLabel: string;
  ensureFolder(segments: string[], dryRun: boolean): Promise<string>;
  listFiles(folderRef: string): Promise<RemoteFileEntry[]>;
  writeFile(
    folderRef: string,
    fileName: string,
    localSrcPath: string,
    existing: RemoteFileEntry | undefined,
    options: { overwrite: boolean; dryRun: boolean },
  ): Promise<CopyOutcome>;
  archiveFile(
    file: RemoteFileEntry,
    fromFolderRef: string,
    archiveFolderSegments: string[],
    dryRun: boolean,
  ): Promise<void>;
}

/**
 * Loads key=value pairs from `.env.local` and `.env` into `process.env`
 * without overriding already-set environment variables.
 */
export function loadEnvLocal(rootDir: string): void {
  for (const fileName of [".env.local", ".env"]) {
    const envPath = path.join(rootDir, fileName);
    if (!fs.existsSync(envPath)) continue;
    const lines = fs.readFileSync(envPath, "utf8").split(/\r?\n/);
    for (const line of lines) {
      const trimmed = line.trim();
      if (!trimmed || trimmed.startsWith("#")) continue;
      const eq = trimmed.indexOf("=");
      if (eq === -1) continue;
      const key = trimmed.slice(0, eq).trim();
      const val = trimmed
        .slice(eq + 1)
        .trim()
        .replace(/^["']|["']$/g, "");
      if (!process.env[key]) process.env[key] = val;
    }
  }
}

/**
 * Normalizes a brand or collection name into a filesystem-safe lowercase slug.
 */
export function slugifySegment(value: string): string {
  const slug = value
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]+/g, "-")
    .replace(/^-+|-+$/g, "");
  if (!slug) {
    throw new Error(`Cannot derive a valid directory slug from "${value}"`);
  }
  return slug;
}

/**
 * Extracts a Google Drive folder ID from either a raw ID or a Drive folder URL.
 */
export function parseDriveFolderId(rawValue: string): string {
  const trimmed = rawValue.trim();
  const urlMatch = trimmed.match(/\/folders\/([a-zA-Z0-9_-]+)/);
  if (urlMatch?.[1]) return urlMatch[1];
  if (/^[a-zA-Z0-9_-]{10,}$/.test(trimmed)) return trimmed;
  throw new Error(`Invalid GOOGLE_DRIVE_FOLDER_ID or Drive folder URL: "${rawValue}"`);
}

/**
 * Validates that `backupDir` is configured, exists as a directory, and is writable.
 */
export function validateBackupDir(backupDir: string | undefined): string {
  const trimmed = backupDir?.trim();
  if (!trimmed) {
    throw new Error(
      "Missing backup target. Set GOOGLE_DRIVE_FOLDER_ID (with Drive auth) or POD_BACKUP_DIR in environment or .env.local.",
    );
  }

  const resolved = path.resolve(trimmed);
  if (!fs.existsSync(resolved)) {
    throw new Error(`POD_BACKUP_DIR does not exist: ${resolved}`);
  }

  const stat = fs.statSync(resolved);
  if (!stat.isDirectory()) {
    throw new Error(`POD_BACKUP_DIR is not a directory: ${resolved}`);
  }

  try {
    fs.accessSync(resolved, fs.constants.W_OK);
  } catch {
    throw new Error(`POD_BACKUP_DIR is not writable: ${resolved}`);
  }

  return resolved;
}

function hashFile(filePath: string, algorithm: "sha256" | "md5"): string {
  const hash = crypto.createHash(algorithm);
  hash.update(fs.readFileSync(filePath));
  return hash.digest("hex");
}

function guessMimeType(fileName: string): string {
  const ext = path.extname(fileName).toLowerCase();
  if (ext === ".png") return "image/png";
  if (ext === ".svg") return "image/svg+xml";
  if (ext === ".json") return "application/json";
  if (ext === ".jpg" || ext === ".jpeg") return "image/jpeg";
  if (ext === ".webp") return "image/webp";
  return "application/octet-stream";
}

function createLocalStorage(backupRoot: string, collectionSegments: string[]): BackupStorage {
  const collectionDir = path.join(backupRoot, ...collectionSegments);

  return {
    mode: "local",
    rootTargetLabel: collectionDir,

    async ensureFolder(segments, dryRun) {
      const target = path.join(collectionDir, ...segments);
      if (!dryRun) {
        fs.mkdirSync(target, { recursive: true });
      }
      return target;
    },

    async listFiles(folderRef) {
      if (!fs.existsSync(folderRef)) return [];
      const entries = fs.readdirSync(folderRef, { withFileTypes: true });
      return entries
        .filter((e) => e.isFile())
        .map((e) => {
          const full = path.join(folderRef, e.name);
          return { id: full, name: e.name, md5: hashFile(full, "md5") };
        });
    },

    async writeFile(folderRef, fileName, localSrcPath, existing, options) {
      const dest = path.join(folderRef, fileName);
      if (existing) {
        const srcHash = hashFile(localSrcPath, "sha256");
        const destHash = hashFile(dest, "sha256");
        if (srcHash === destHash) return "unchanged";
        if (!options.overwrite) return "skipped-conflict";
        if (!options.dryRun) {
          fs.mkdirSync(path.dirname(dest), { recursive: true });
          fs.copyFileSync(localSrcPath, dest);
        }
        return "overwritten";
      }

      if (!options.dryRun) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.copyFileSync(localSrcPath, dest);
      }
      return "copied";
    },

    async archiveFile(file, _fromFolderRef, archiveFolderSegments, dryRun) {
      const dest = path.join(collectionDir, ...archiveFolderSegments, file.name);
      if (!dryRun) {
        fs.mkdirSync(path.dirname(dest), { recursive: true });
        fs.renameSync(file.id, dest);
      }
    },
  };
}

function base64UrlEncode(input: Buffer | string): string {
  return Buffer.from(input)
    .toString("base64")
    .replace(/\+/g, "-")
    .replace(/\//g, "_")
    .replace(/=+$/g, "");
}

interface ServiceAccountKey {
  client_email: string;
  private_key: string;
  token_uri?: string;
}

function loadServiceAccountKey(
  env: Record<string, string | undefined>,
  rootDir: string,
): ServiceAccountKey | null {
  const inlineJson = env.GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON?.trim();
  if (inlineJson) {
    return JSON.parse(inlineJson) as ServiceAccountKey;
  }
  const keyFile = env.GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY_FILE?.trim();
  if (keyFile) {
    const resolved = path.resolve(rootDir, keyFile);
    if (!fs.existsSync(resolved)) {
      throw new Error(`GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY_FILE not found: ${resolved}`);
    }
    return JSON.parse(fs.readFileSync(resolved, "utf8")) as ServiceAccountKey;
  }
  return null;
}

async function fetchDriveAccessToken(
  env: Record<string, string | undefined>,
  rootDir: string,
  fetchFn: FetchLike,
): Promise<string> {
  const clientId = env.GOOGLE_DRIVE_CLIENT_ID?.trim();
  const clientSecret = env.GOOGLE_DRIVE_CLIENT_SECRET?.trim();
  const refreshToken = env.GOOGLE_DRIVE_REFRESH_TOKEN?.trim();

  if (clientId && clientSecret && refreshToken) {
    const res = await fetchFn("https://oauth2.googleapis.com/token", {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        client_id: clientId,
        client_secret: clientSecret,
        refresh_token: refreshToken,
        grant_type: "refresh_token",
      }).toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Google OAuth2 token refresh failed (${res.status}): ${text}`);
    }
    const data = JSON.parse(text) as { access_token?: string };
    if (!data.access_token) throw new Error("Google OAuth2 response missing access_token");
    return data.access_token;
  }

  const sa = loadServiceAccountKey(env, rootDir);
  if (sa) {
    if (!sa.client_email || !sa.private_key) {
      throw new Error("Invalid Google Service Account JSON: missing client_email or private_key");
    }
    const tokenUri = sa.token_uri ?? "https://oauth2.googleapis.com/token";
    const nowSec = Math.floor(Date.now() / 1000);
    const header = base64UrlEncode(JSON.stringify({ alg: "RS256", typ: "JWT" }));
    const payload = base64UrlEncode(
      JSON.stringify({
        iss: sa.client_email,
        scope: "https://www.googleapis.com/auth/drive",
        aud: tokenUri,
        iat: nowSec,
        exp: nowSec + 3600,
      }),
    );
    const signingInput = `${header}.${payload}`;
    const signer = crypto.createSign("RSA-SHA256");
    signer.update(signingInput);
    const signature = base64UrlEncode(signer.sign(sa.private_key));
    const assertion = `${signingInput}.${signature}`;

    const res = await fetchFn(tokenUri, {
      method: "POST",
      headers: { "Content-Type": "application/x-www-form-urlencoded" },
      body: new URLSearchParams({
        grant_type: "urn:ietf:params:oauth:grant-type:jwt-bearer",
        assertion,
      }).toString(),
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Google Service Account token exchange failed (${res.status}): ${text}`);
    }
    const data = JSON.parse(text) as { access_token?: string };
    if (!data.access_token) throw new Error("Google token response missing access_token");
    return data.access_token;
  }

  throw new Error(
    "Missing Google Drive credentials. Set OAuth2 (GOOGLE_DRIVE_CLIENT_ID, GOOGLE_DRIVE_CLIENT_SECRET, GOOGLE_DRIVE_REFRESH_TOKEN) or Service Account (GOOGLE_DRIVE_SERVICE_ACCOUNT_KEY_FILE / GOOGLE_DRIVE_SERVICE_ACCOUNT_JSON) in .env.local.",
  );
}

function buildMultipartBody(
  metadata: Record<string, unknown>,
  fileBytes: Buffer,
  mimeType: string,
): { body: Buffer; contentType: string } {
  const boundary = `kg-pod-backup-${crypto.randomUUID()}`;
  const metaPart = Buffer.from(
    `--${boundary}\r\nContent-Type: application/json; charset=UTF-8\r\n\r\n${JSON.stringify(metadata)}\r\n`,
    "utf8",
  );
  const mediaHeader = Buffer.from(`--${boundary}\r\nContent-Type: ${mimeType}\r\n\r\n`, "utf8");
  const closing = Buffer.from(`\r\n--${boundary}--\r\n`, "utf8");
  return {
    body: Buffer.concat([metaPart, mediaHeader, fileBytes, closing]),
    contentType: `multipart/related; boundary=${boundary}`,
  };
}

async function createGoogleDriveStorage(
  rootFolderId: string,
  collectionSegments: string[],
  env: Record<string, string | undefined>,
  rootDir: string,
  fetchFn: FetchLike,
  dryRun: boolean,
): Promise<BackupStorage> {
  const accessToken = await fetchDriveAccessToken(env, rootDir, fetchFn);
  const folderCache = new Map<string, string>();

  async function driveJson<T>(url: string, init?: RequestInit): Promise<T> {
    const res = await fetchFn(url, {
      ...init,
      headers: {
        Authorization: `Bearer ${accessToken}`,
        ...(init?.headers ?? {}),
      },
    });
    const text = await res.text();
    if (!res.ok) {
      throw new Error(`Google Drive API ${res.status}: ${text}`);
    }
    return JSON.parse(text) as T;
  }

  // Verify root folder exists and is accessible
  const rootMeta = await driveJson<{ id: string; name: string; mimeType: string }>(
    `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(rootFolderId)}?fields=id,name,mimeType&supportsAllDrives=true`,
  );
  if (rootMeta.mimeType !== "application/vnd.google-apps.folder") {
    throw new Error(`Google Drive ID ${rootFolderId} is not a folder (${rootMeta.mimeType})`);
  }

  async function findOrCreateChildFolder(
    parentId: string,
    name: string,
    isDryRun: boolean,
  ): Promise<string> {
    const cacheKey = `${parentId}/${name}`;
    const cached = folderCache.get(cacheKey);
    if (cached) return cached;

    if (parentId.startsWith("dry-run:")) {
      const virtualId = `dry-run:${cacheKey}`;
      folderCache.set(cacheKey, virtualId);
      return virtualId;
    }

    const escapedName = name.replace(/\\/g, "\\\\").replace(/'/g, "\\'");
    const q = `'${parentId}' in parents and name = '${escapedName}' and mimeType = 'application/vnd.google-apps.folder' and trashed = false`;
    const listUrl = `https://www.googleapis.com/drive/v3/files?q=${encodeURIComponent(q)}&fields=files(id,name)&supportsAllDrives=true&includeItemsFromAllDrives=true`;
    const listed = await driveJson<{ files: Array<{ id: string; name: string }> }>(listUrl);
    if (listed.files[0]?.id) {
      folderCache.set(cacheKey, listed.files[0].id);
      return listed.files[0].id;
    }

    if (isDryRun) {
      const virtualId = `dry-run:${cacheKey}`;
      folderCache.set(cacheKey, virtualId);
      return virtualId;
    }

    const created = await driveJson<{ id: string }>(
      "https://www.googleapis.com/drive/v3/files?supportsAllDrives=true",
      {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({
          name,
          mimeType: "application/vnd.google-apps.folder",
          parents: [parentId],
        }),
      },
    );
    folderCache.set(cacheKey, created.id);
    return created.id;
  }

  async function resolveSegments(
    baseId: string,
    segments: string[],
    isDryRun: boolean,
  ): Promise<string> {
    let current = baseId;
    for (const seg of segments) {
      current = await findOrCreateChildFolder(current, seg, isDryRun);
    }
    return current;
  }

  const collectionFolderId = await resolveSegments(rootFolderId, collectionSegments, dryRun);

  return {
    mode: "google-drive",
    rootTargetLabel: `gdrive://${rootFolderId}/${collectionSegments.join("/")}`,

    async ensureFolder(segments, isDryRun) {
      return resolveSegments(collectionFolderId, segments, isDryRun);
    },

    async listFiles(folderRef) {
      if (folderRef.startsWith("dry-run:")) return [];
      const files: RemoteFileEntry[] = [];
      let pageToken: string | undefined;
      do {
        const q = `'${folderRef}' in parents and mimeType != 'application/vnd.google-apps.folder' and trashed = false`;
        const params = new URLSearchParams({
          q,
          fields: "nextPageToken,files(id,name,md5Checksum)",
          pageSize: "1000",
          supportsAllDrives: "true",
          includeItemsFromAllDrives: "true",
        });
        if (pageToken) params.set("pageToken", pageToken);
        const page = await driveJson<{
          nextPageToken?: string;
          files: Array<{ id: string; name: string; md5Checksum?: string }>;
        }>(`https://www.googleapis.com/drive/v3/files?${params.toString()}`);

        for (const f of page.files) {
          files.push({ id: f.id, name: f.name, md5: f.md5Checksum });
        }
        pageToken = page.nextPageToken;
      } while (pageToken);

      return files;
    },

    async writeFile(folderRef, fileName, localSrcPath, existing, options) {
      const localMd5 = hashFile(localSrcPath, "md5");
      if (existing) {
        if (existing.md5 && existing.md5 === localMd5) {
          return "unchanged";
        }
        if (!options.overwrite) {
          return "skipped-conflict";
        }
        if (!options.dryRun) {
          const bytes = fs.readFileSync(localSrcPath);
          const mimeType = guessMimeType(fileName);
          const multipart = buildMultipartBody({ name: fileName }, bytes, mimeType);
          await driveJson(
            `https://www.googleapis.com/upload/drive/v3/files/${encodeURIComponent(existing.id)}?uploadType=multipart&supportsAllDrives=true`,
            {
              method: "PATCH",
              headers: { "Content-Type": multipart.contentType },
              body: multipart.body,
            },
          );
        }
        return "overwritten";
      }

      if (!options.dryRun) {
        const bytes = fs.readFileSync(localSrcPath);
        const mimeType = guessMimeType(fileName);
        const multipart = buildMultipartBody(
          { name: fileName, parents: [folderRef] },
          bytes,
          mimeType,
        );
        await driveJson(
          "https://www.googleapis.com/upload/drive/v3/files?uploadType=multipart&supportsAllDrives=true",
          {
            method: "POST",
            headers: { "Content-Type": multipart.contentType },
            body: multipart.body,
          },
        );
      }
      return "copied";
    },

    async archiveFile(file, fromFolderRef, archiveFolderSegments, isDryRun) {
      const destFolderId = await resolveSegments(
        collectionFolderId,
        archiveFolderSegments,
        isDryRun,
      );
      if (!isDryRun) {
        const params = new URLSearchParams({
          addParents: destFolderId,
          removeParents: fromFolderRef,
          supportsAllDrives: "true",
        });
        await driveJson(
          `https://www.googleapis.com/drive/v3/files/${encodeURIComponent(file.id)}?${params.toString()}`,
          { method: "PATCH" },
        );
      }
    },
  };
}

function collectFilesRecursive(dir: string, baseDir: string = dir): string[] {
  if (!fs.existsSync(dir)) return [];
  const entries = fs.readdirSync(dir, { withFileTypes: true });
  const files: string[] = [];
  for (const entry of entries) {
    const fullPath = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      files.push(...collectFilesRecursive(fullPath, baseDir));
    } else if (entry.isFile()) {
      files.push(path.relative(baseDir, fullPath));
    }
  }
  return files;
}

function collectManifestFiles(
  manifest: PodManifest,
  rootDir: string,
): Array<{ relativePath: string; absolutePath: string; fileName: string }> {
  const referenced: Array<{ relativePath: string; absolutePath: string; fileName: string }> = [];
  const missing: string[] = [];
  const seen = new Set<string>();

  for (const design of manifest.designs) {
    if (!design.files) continue;
    for (const [slot, entry] of Object.entries(design.files)) {
      if (!entry?.path) continue;
      const normalizedRel = entry.path.replace(/\\/g, "/");
      if (seen.has(normalizedRel)) continue;
      seen.add(normalizedRel);

      const absPath = path.resolve(rootDir, entry.path);
      if (!fs.existsSync(absPath)) {
        missing.push(`${design.id}.${slot}: ${entry.path}`);
      } else {
        referenced.push({
          relativePath: normalizedRel,
          absolutePath: absPath,
          fileName: path.basename(absPath),
        });
      }
    }
  }

  if (missing.length > 0) {
    throw new Error(
      `Missing local POD files referenced in ready-for-print/manifest.json:\n- ${missing.join("\n- ")}`,
    );
  }

  return referenced;
}

function formatTimestamp(date: Date): string {
  return date.toISOString().replace(/[:.]/g, "-");
}

function recordOutcome(result: BackupResult, outcome: CopyOutcome, targetRelPath: string): void {
  if (outcome === "copied") result.copied.push(targetRelPath);
  else if (outcome === "overwritten") result.overwritten.push(targetRelPath);
  else if (outcome === "unchanged") result.unchanged.push(targetRelPath);
  else result.skippedConflicts.push(targetRelPath);
}

/**
 * Backs up POD raw assets, 300 DPI print-ready files, and `manifest.json`
 * either to Google Drive API v3 (`GOOGLE_DRIVE_FOLDER_ID`) or a local
 * Google Drive sync folder (`POD_BACKUP_DIR`).
 */
export async function runPodBackup(options: BackupOptions): Promise<BackupResult> {
  const {
    rootDir,
    env = process.env,
    fetchFn = fetch,
    overwrite = false,
    archive = false,
    dryRun = false,
    now = new Date(),
  } = options;

  const manifestPath = path.join(rootDir, "ready-for-print", "manifest.json");
  if (!fs.existsSync(manifestPath)) {
    throw new Error(`Missing manifest file: ${manifestPath}`);
  }

  const manifest = JSON.parse(fs.readFileSync(manifestPath, "utf8")) as PodManifest;
  if (!manifest.brand || !manifest.collection || !Array.isArray(manifest.designs)) {
    throw new Error(`Invalid manifest structure in ${manifestPath}`);
  }

  const printFiles = collectManifestFiles(manifest, rootDir);
  const collectionSegments = [slugifySegment(manifest.brand), slugifySegment(manifest.collection)];

  const rawDriveFolder = options.driveFolderId ?? env.GOOGLE_DRIVE_FOLDER_ID;
  const storage: BackupStorage = rawDriveFolder?.trim()
    ? await createGoogleDriveStorage(
        parseDriveFolderId(rawDriveFolder),
        collectionSegments,
        env,
        rootDir,
        fetchFn,
        dryRun,
      )
    : createLocalStorage(
        validateBackupDir(options.backupDir ?? env.POD_BACKUP_DIR),
        collectionSegments,
      );

  const collectionFolderRef = await storage.ensureFolder([], dryRun);
  const rawFolderRef = await storage.ensureFolder(["raw"], dryRun);
  const readyFolderRef = await storage.ensureFolder(["ready-for-print"], dryRun);
  await storage.ensureFolder(["archive"], dryRun);

  const result: BackupResult = {
    mode: storage.mode,
    targetDir: storage.rootTargetLabel,
    copied: [],
    overwritten: [],
    unchanged: [],
    skippedConflicts: [],
    archived: [],
  };

  // 1. Back up assets/ (master reference + raw concepts) into raw/
  const assetsDir = path.join(rootDir, "assets");
  const rawFolderCache = new Map<string, Map<string, RemoteFileEntry>>();

  async function getFolderIndex(folderRef: string): Promise<Map<string, RemoteFileEntry>> {
    const cached = rawFolderCache.get(folderRef);
    if (cached) return cached;
    const files = await storage.listFiles(folderRef);
    const map = new Map(files.map((f) => [f.name, f]));
    rawFolderCache.set(folderRef, map);
    return map;
  }

  for (const relAsset of collectFilesRecursive(assetsDir)) {
    const src = path.join(assetsDir, relAsset);
    const normalizedSub = relAsset.replace(/\\/g, "/").replace(/^raw\//, "");
    const parts = normalizedSub.split("/");
    const fileName = parts.pop()!;
    const subFolderRef =
      parts.length > 0 ? await storage.ensureFolder(["raw", ...parts], dryRun) : rawFolderRef;
    const index = await getFolderIndex(subFolderRef);
    const outcome = await storage.writeFile(subFolderRef, fileName, src, index.get(fileName), {
      overwrite,
      dryRun,
    });
    recordOutcome(result, outcome, `raw/${normalizedSub}`);
  }

  // 2. Back up print-ready files referenced by manifest.json into ready-for-print/
  const readyIndex = await getFolderIndex(readyFolderRef);
  const expectedPrintFiles = new Set<string>();
  for (const file of printFiles) {
    expectedPrintFiles.add(file.fileName);
    const outcome = await storage.writeFile(
      readyFolderRef,
      file.fileName,
      file.absolutePath,
      readyIndex.get(file.fileName),
      { overwrite, dryRun },
    );
    recordOutcome(result, outcome, `ready-for-print/${file.fileName}`);
  }

  // 3. Back up manifest.json snapshot
  const collectionIndex = await getFolderIndex(collectionFolderRef);
  const manifestOutcome = await storage.writeFile(
    collectionFolderRef,
    "manifest.json",
    manifestPath,
    collectionIndex.get("manifest.json"),
    { overwrite, dryRun },
  );
  recordOutcome(result, manifestOutcome, "manifest.json");

  // 4. Optionally archive orphaned files in backup ready-for-print/ not in manifest.json
  if (archive) {
    const stamp = formatTimestamp(now);
    for (const existing of readyIndex.values()) {
      if (expectedPrintFiles.has(existing.name)) continue;
      await storage.archiveFile(
        existing,
        readyFolderRef,
        ["archive", stamp, "ready-for-print"],
        dryRun,
      );
      result.archived.push(`archive/${stamp}/ready-for-print/${existing.name}`);
    }
  }

  return result;
}

function parseCliArgs(argv: string[]): {
  overwrite: boolean;
  archive: boolean;
  dryRun: boolean;
} {
  return {
    overwrite: argv.includes("--overwrite"),
    archive: argv.includes("--archive") || argv.includes("--prune"),
    dryRun: argv.includes("--dry-run"),
  };
}

async function main(): Promise<void> {
  const rootDir = process.cwd();
  loadEnvLocal(rootDir);
  const flags = parseCliArgs(process.argv.slice(2));
  const result = await runPodBackup({
    rootDir,
    ...flags,
  });

  const prefix = flags.dryRun ? "[dry-run] " : "";
  console.log(`${prefix}POD backup (${result.mode}) target: ${result.targetDir}`);
  console.log(
    `${prefix}Copied: ${result.copied.length}, Overwritten: ${result.overwritten.length}, Unchanged: ${result.unchanged.length}, Skipped conflicts: ${result.skippedConflicts.length}, Archived: ${result.archived.length}`,
  );
  if (result.skippedConflicts.length > 0) {
    console.warn(
      `Skipped existing files with differing content (re-run with --overwrite to update):\n- ${result.skippedConflicts.join("\n- ")}`,
    );
  }
  if (result.archived.length > 0) {
    console.log(`Archived orphaned files:\n- ${result.archived.join("\n- ")}`);
  }
}

const isMain =
  typeof process.argv[1] === "string" &&
  import.meta.url === pathToFileURL(path.resolve(process.argv[1])).href;

if (isMain) {
  main().catch((err) => {
    console.error(err instanceof Error ? err.message : err);
    process.exit(1);
  });
}
