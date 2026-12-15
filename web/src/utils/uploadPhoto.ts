import imageCompression from "browser-image-compression";

type JsonObject = Record<string, unknown>;
type UploadAuth = { publicKey: string; token: string; signature: string; expire: number };

// Report the failing stage instead of trying to parse an empty response.
async function readJson(response: Response, stage: string): Promise<JsonObject> {
  const label = `${stage} (HTTP ${response.status})`;
  const raw = await response.text();
  if (!raw.trim()) throw new Error(`${label}: empty response from server`);
  let data: unknown;
  try { data = JSON.parse(raw); }
  catch { throw new Error(`${label}: expected JSON but received ${response.headers.get("content-type") || "non-JSON data"}`); }
  if (!data || typeof data !== "object" || Array.isArray(data)) throw new Error(`${label}: invalid JSON response`);
  const result = data as JsonObject;
  if (!response.ok) {
    const detail = result.message || result.error;
    throw new Error(`${label}: ${typeof detail === "string" ? detail.slice(0, 300) : "request rejected"}`);
  }
  return result;
}

async function requestJson(url: string, stage: string, init: RequestInit = {}) {
  let response: Response;
  try { response = await fetch(url, init); }
  catch { throw new Error(`${stage}: network request failed. Check the browser Network tab for blocked requests or connection errors.`); }
  return readJson(response, stage);
}

async function apiJson(path: string, stage: string, apiOrigin = "", init: RequestInit = {}) {
  return requestJson(`${apiOrigin.replace(/\/$/, "")}${path}`, stage, {
    ...init, credentials: "include", cache: "no-store",
  });
}

async function sendToImageKit(file: File, folder: "photos" | "covers", apiOrigin: string) {
  if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
    throw new Error(`Unsupported image: ${file.name}`);
  }
  let compressed: File;
  try {
    compressed = await imageCompression(file, {
      maxSizeMB: 0.8, maxWidthOrHeight: 2560, initialQuality: 0.9,
      fileType: "image/webp", useWebWorker: false,
    });
  } catch (error) {
    throw new Error(`Photo compression: ${error instanceof Error ? error.message : "failed"}`);
  }
  if (compressed.type !== "image/webp" || !compressed.size) throw new Error("Photo compression: WebP conversion failed");
  const auth = await apiJson("/api/imagekit/auth", "Upload authentication", apiOrigin);
  if (typeof auth.publicKey !== "string" || !auth.publicKey.startsWith("public_") ||
      typeof auth.token !== "string" || !auth.token || typeof auth.signature !== "string" || !auth.signature ||
      typeof auth.expire !== "number" || !Number.isFinite(auth.expire) || auth.expire <= Date.now() / 1000) {
    throw new Error("Upload authentication: invalid or expired ImageKit credentials returned by your backend");
  }
  const credentials = auth as UploadAuth;
  const filename = `${file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100) || "photo"}.webp`;
  const form = new FormData();
  form.append("file", compressed, filename);
  form.append("fileName", filename);
  form.append("folder", `/portfolio/${folder}`);
  form.append("useUniqueFileName", "true");
  form.append("publicKey", credentials.publicKey);
  form.append("token", credentials.token);
  form.append("signature", credentials.signature);
  form.append("expire", String(credentials.expire));
  // Send bytes directly to ImageKit, not to the Vercel API. Do not set a
  // Content-Type header manually: the browser supplies the multipart boundary.
  const result = await requestJson("https://upload.imagekit.io/api/v1/files/upload", "ImageKit upload", {
    method: "POST", body: form, credentials: "omit",
  });
  if (typeof result.fileId !== "string" || !result.fileId) throw new Error("ImageKit upload: no file ID returned");
  return result.fileId;
}

export async function uploadPhotos(files: FileList | File[], apiOrigin = "") {
  const items: any[] = [];
  let duplicatesSkipped = 0;
  for (const file of Array.from(files)) {
    const fileId = await sendToImageKit(file, "photos", apiOrigin);
    const data = await apiJson("/api/photos", "Save photograph to database", apiOrigin, {
      method: "POST", headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images: [{ fileId, originalName: file.name.slice(0, 255) }] }),
    });
    if (!Array.isArray(data.items)) throw new Error("Save photograph to database: missing items in response");
    items.push(...data.items);
    duplicatesSkipped += typeof data.duplicatesSkipped === "number" ? data.duplicatesSkipped : 0;
  }
  return { items, duplicatesSkipped };
}

export async function uploadCoverImage(file: File, apiOrigin = ""): Promise<{ url: string }> {
  const fileId = await sendToImageKit(file, "covers", apiOrigin);
  const data = await apiJson("/api/admin/cover-image", "Save cover image", apiOrigin, {
    method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify({ fileId }),
  });
  if (typeof data.url !== "string" || !data.url) throw new Error("Save cover image: missing image URL");
  return { url: data.url };
}
