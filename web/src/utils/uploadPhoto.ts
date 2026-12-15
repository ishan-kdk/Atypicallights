import { upload } from "@imagekit/javascript";
import imageCompression from "browser-image-compression";

// Use the same API origin as your existing Admin.tsx requests. Pass an
// absolute backend origin as apiOrigin if your frontend and API are separate.
async function apiJson(path: string, apiOrigin = "", init: RequestInit = {}) {
  const response = await fetch(`${apiOrigin.replace(/\/$/, "")}${path}`, {
    ...init,
    credentials: "include",
    cache: "no-store",
  });
  const data = await response.json().catch(() => null);
  if (!response.ok) throw new Error(data?.error || `Request failed (${response.status})`);
  return data;
}

async function sendToImageKit(file: File, folder: "photos" | "covers", apiOrigin: string) {
  if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
    throw new Error(`Unsupported image: ${file.name}`);
  }
  // Store a web-ready master, not a full-resolution camera original.
  const compressed = await imageCompression(file, {
    maxSizeMB: 0.8,
    maxWidthOrHeight: 2560,
    initialQuality: 0.9,
    fileType: "image/webp",
    useWebWorker: false,
  });
  if (compressed.type !== "image/webp") throw new Error("WebP conversion failed in this browser.");
  const auth = await apiJson("/api/imagekit/auth", apiOrigin);
  const result = await upload({
    file: compressed,
    fileName: `${file.name.replace(/\.[^.]+$/, "").replace(/[^a-zA-Z0-9_-]/g, "-").slice(0, 100) || "photo"}.webp`,
    folder: `/portfolio/${folder}`,
    useUniqueFileName: true,
    publicKey: auth.publicKey,
    token: auth.token,
    signature: auth.signature,
    expire: auth.expire,
  });
  if (!result.fileId) throw new Error("ImageKit did not return a file ID.");
  return result.fileId;
}

// Saves each photograph immediately so earlier successful uploads are not lost
// if a later upload fails. Existing API response shape is preserved.
export async function uploadPhotos(files: FileList | File[], apiOrigin = "") {
  const items: any[] = [];
  let duplicatesSkipped = 0;
  for (const file of Array.from(files)) {
    const fileId = await sendToImageKit(file, "photos", apiOrigin);
    const data = await apiJson("/api/photos", apiOrigin, {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ images: [{ fileId, originalName: file.name.slice(0, 255) }] }),
    });
    items.push(...data.items);
    duplicatesSkipped += data.duplicatesSkipped || 0;
  }
  return { items, duplicatesSkipped };
}

// Use for category covers, collection covers and SEO images.
export async function uploadCoverImage(file: File, apiOrigin = ""): Promise<{ url: string }> {
  const fileId = await sendToImageKit(file, "covers", apiOrigin);
  return apiJson("/api/admin/cover-image", apiOrigin, {
    method: "POST",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify({ fileId }),
  });
}
