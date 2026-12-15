import express, { NextFunction, Request, RequestHandler, Response } from "express";
import cors from "cors";
import helmet from "helmet";
import cookieParser from "cookie-parser";
import rateLimit from "express-rate-limit";
import multer from "multer";
import sharp from "sharp";
import bcrypt from "bcryptjs";
import jwt from "jsonwebtoken";
import crypto from "node:crypto";
import fs from "node:fs";
import path from "node:path";
import { PrismaClient, type Prisma } from "@prisma/client";
import { z } from "zod";

// Vercel injects environment variables at runtime. Local Node.js 22+ can
// load .env directly without requiring the dotenv/config package.
const isVercel = process.env.VERCEL === "1" || Boolean(process.env.VERCEL_ENV || process.env.VERCEL_URL);
if (!isVercel && fs.existsSync(path.resolve(".env"))) {
  process.loadEnvFile(path.resolve(".env"));
}

const app = express();
const port = Number(process.env.PORT || 4000);
const isProduction = isVercel || process.env.NODE_ENV === "production";
const serveLocalWeb = isProduction && !isVercel;
const allowedOrigins = (process.env.WEB_ORIGIN || "http://localhost:5173")
  .split(",")
  .map((value) => value.trim())
  .filter(Boolean);
const jwtSecret = process.env.JWT_SECRET || (isProduction ? "" : "development-only-change-this-secret");
const uploadDir = path.resolve(process.env.UPLOAD_DIR || "./uploads");
const webDistDir = path.resolve(process.env.WEB_DIST_DIR || path.join(__dirname, "../../web/dist"));

if (!Number.isInteger(port) || port < 1 || port > 65535) {
  throw new Error("PORT must be a valid TCP port.");
}
if (isProduction && (jwtSecret.length < 32 || /replace|change|development|secret/i.test(jwtSecret))) {
  throw new Error("Set JWT_SECRET to a unique random value of at least 32 characters in production.");
}
if (serveLocalWeb && !fs.existsSync(path.join(webDistDir, "index.html"))) {
  throw new Error(`Production web build not found at ${webDistDir}. Build the web app before starting the API.`);
}

// Vercel Functions cannot persist files in the deployment directory.
if (!isVercel) {
  fs.mkdirSync(uploadDir, { recursive: true });
}

app.use(helmet({
  crossOriginResourcePolicy: { policy: "cross-origin" },
  contentSecurityPolicy: { directives: {
    imgSrc: ["'self'", "data:", "blob:", "https:"],
    connectSrc: ["'self'", "https://upload.imagekit.io", "https://ik.imagekit.io"],
    workerSrc: ["'self'", "blob:"],
  } },
}));
app.use(cors({
  origin: (requestOrigin, callback) => {
    if (!requestOrigin || allowedOrigins.includes(requestOrigin)) return callback(null, true);
    callback(new Error("Origin is not allowed by CORS."));
  },
  credentials: true,
}));
app.use(express.json({ limit: "1mb" }));
app.use(cookieParser());
if (!isVercel) {
  app.use("/uploads", express.static(uploadDir));
}
app.use(rateLimit({ windowMs: 15 * 60 * 1000, max: 300 }));

const prisma = new PrismaClient();

// All Photograph documents must have an explicit deletedAt field.
// Uploads and restores set it to null; trashing sets it to a Date.
// For existing MongoDB data, normalize missing deletedAt fields once
// before using these filters (see the accompanying setup instructions).
const notDeleted: Prisma.PhotographWhereInput = {
  deletedAt: null,
};
const inTrash: Prisma.PhotographWhereInput = {
  OR: [
    { status: "TRASHED" },
    { deletedAt: { not: null } },
  ],
};
app.set("trust proxy", process.env.TRUST_PROXY === "1" ? 1 : false);
const httpsUrl = z.string().url().refine((value) => new URL(value).protocol === "https:", {
  message: "URL must use HTTPS.",
});
// ImageKit credentials are read only after the local .env has been loaded.
const imagekitPublicKey = process.env.IMAGEKIT_PUBLIC_KEY?.trim() || "";
const imagekitPrivateKey = process.env.IMAGEKIT_PRIVATE_KEY?.trim() || "";
const imagekitEndpoint = (process.env.IMAGEKIT_URL_ENDPOINT || process.env.NEXT_PUBLIC_IMAGEKIT_URL_ENDPOINT || "").trim().replace(/\/+$/, "");
const imagekitReady = Boolean(imagekitPublicKey && imagekitPrivateKey && /^https:\/\/ik\.imagekit\.io\/[a-zA-Z0-9_-]+$/.test(imagekitEndpoint));
const imagekitFileIdSchema = z.string().regex(/^[a-zA-Z0-9_-]{1,128}$/);

function isOwnedImagekitUrl(value: string) {
  if (!imagekitReady) return false;
  try {
    const url = new URL(value);
    const endpoint = new URL(imagekitEndpoint);
    return url.origin === endpoint.origin && !url.username && !url.password &&
      !url.hash && url.pathname.startsWith(`${endpoint.pathname}/portfolio/`) &&
      !decodeURIComponent(url.pathname).split("/").some((part) => part === ".." || part === ".");
  } catch { return false; }
}

const uploadedImageUrl = z.string().refine((value) =>
  /^\/uploads\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.webp$/.test(value) || isOwnedImagekitUrl(value), {
  message: "Choose an image uploaded to your portfolio storage.",
});

class HttpError extends Error {
  constructor(public status: number, message: string) { super(message); }
}

async function imagekitRequest(resource: string, method = "GET") {
  if (!imagekitReady) throw new HttpError(503, "ImageKit is not configured. Check the three environment variables.");
  const response = await fetch(`https://api.imagekit.io/v1/${resource}`, {
    method,
    headers: { Authorization: `Basic ${Buffer.from(`${imagekitPrivateKey}:`).toString("base64")}` },
    signal: AbortSignal.timeout(15000),
  });
  if (response.status === 404) return null;
  if (!response.ok) {
    console.error("ImageKit API failure:", method, response.status);
    throw new HttpError(502, "ImageKit could not complete the request.");
  }
  return response.status === 204 || method === "DELETE" ? null : response.json();
}

const imagekitDetailsSchema = z.object({
  fileId: imagekitFileIdSchema,
  name: z.string(), filePath: z.string(), url: z.string().url(),
  fileType: z.literal("image"), mime: z.enum(["image/jpeg", "image/png", "image/webp", "image/avif"]),
  width: z.number().int().positive(), height: z.number().int().positive(), size: z.number().int().positive(),
  isPrivateFile: z.boolean().optional(),
  isPublished: z.boolean().optional(),
});

async function getImagekitPhoto(fileId: string, folder: "photos" | "covers") {
  const raw = await imagekitRequest(`files/${encodeURIComponent(fileId)}/details`);
  if (!raw) throw new HttpError(404, "ImageKit file not found.");
  const parsed = imagekitDetailsSchema.safeParse(raw);
  if (!parsed.success) throw new HttpError(400, "The uploaded file is not a supported image.");
  const file = parsed.data;
  if (file.fileId !== fileId || file.isPrivateFile || file.isPublished === false || !isOwnedImagekitUrl(file.url) ||
      !file.filePath.startsWith(`/portfolio/${folder}/`) ||
      !new URL(file.url).pathname.startsWith(`${new URL(imagekitEndpoint).pathname}/portfolio/${folder}/`)) {
    throw new HttpError(400, "The image does not belong to the expected portfolio folder.");
  }
  if (file.size > 25 * 1024 * 1024) throw new HttpError(400, "Image exceeds the 25 MB upload limit.");
  return file;
}

function transformedImageUrl(url: string, width: number, quality: number) {
  const result = new URL(url);
  result.searchParams.set("tr", `w-${width},q-${quality},f-auto`);
  return result.toString();
}

// Reuse the existing unique string field so no Prisma schema change is required.
// Cloud assets use their ImageKit ID; legacy local assets still use SHA-256.
function cloudFileHash(fileId: string) { return `imagekit:${fileId}`; }

const directPhotoSchema = z.object({
  fileId: imagekitFileIdSchema,
  originalName: z.string().trim().min(1).max(255).optional(),
  title: z.string().trim().min(1).max(160).optional(),
});
const directPhotosSchema = z.object({ images: z.array(directPhotoSchema).min(1).max(20) });

type AuthRequest = Request & { user?: { id: string; role: "SUPER_ADMIN" | "ADMIN" | "EDITOR"; email: string } };

function auth(req: AuthRequest, res: Response, next: NextFunction) {
  const token = req.cookies?.at_session;
  if (!token) return res.status(401).json({ error: "Authentication required" });
  try {
    req.user = jwt.verify(token, jwtSecret) as AuthRequest["user"];
    next();
  } catch {
    res.status(401).json({ error: "Invalid or expired session" });
  }
}

function optionalAuth(req: AuthRequest, _res: Response, next: NextFunction) {
  const token = req.cookies?.at_session;
  if (token) {
    try {
      req.user = jwt.verify(token, jwtSecret) as AuthRequest["user"];
    } catch {}
  }
  next();
}

function slugify(value: string) {
  return value.trim().toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/(^-|-$)/g, "");
}

function routeId(req: AuthRequest) {
  return typeof req.params.id === "string" ? req.params.id : req.params.id[0];
}

function asyncRoute(handler: (req: AuthRequest, res: Response, next: NextFunction) => Promise<unknown>) {
  return (req: AuthRequest, res: Response, next: NextFunction) =>
    Promise.resolve(handler(req, res, next)).catch(next);
}

async function removeUploadedFiles(urls: Array<string | null | undefined>) {
  if (isVercel) return;
  const resolvedUploadDir = path.resolve(uploadDir);
  for (const url of urls) {
    if (!url || !url.startsWith("/uploads/")) continue;
    const filename = url.slice("/uploads/".length);
    if (!filename || filename === "." || filename === ".." || /[/\\]/.test(filename)) continue;
    const filePath = path.resolve(resolvedUploadDir, filename);
    if (!filePath.startsWith(resolvedUploadDir + path.sep)) continue;
    try {
      await fs.promises.unlink(filePath);
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException)?.code !== "ENOENT") {
        console.error(`Failed to delete uploaded file ${filePath}:`, error);
      }
    }
  }
}

// Cloud files are deleted only on permanent trash deletion, not on soft delete.
// Deletion follows the database transaction; log failures for manual cleanup.
async function cleanupPhotograph(photo: { fileHash: string | null; originalUrl: string | null; displayUrl: string | null; thumbnailUrl: string | null }) {
  if (photo.fileHash?.startsWith("imagekit:")) {
    const fileId = photo.fileHash.slice("imagekit:".length);
    if (!imagekitFileIdSchema.safeParse(fileId).success) return;
    try {
      const raw = await imagekitRequest(`files/${encodeURIComponent(fileId)}/details`);
      if (!raw) return;
      const file = imagekitDetailsSchema.parse(raw);
      if (file.fileId !== fileId || !photo.originalUrl || new URL(file.url).pathname !== new URL(photo.originalUrl).pathname || !isOwnedImagekitUrl(file.url) || !file.filePath.startsWith("/portfolio/photos/")) {
        throw new Error("ImageKit asset no longer matches the photograph record.");
      }
      await imagekitRequest(`files/${encodeURIComponent(fileId)}`, "DELETE");
    } catch (error) {
      console.error(`ImageKit cleanup failed for ${fileId}; remove manually if necessary:`, error);
    }
    return;
  }
  await removeUploadedFiles([photo.originalUrl, photo.displayUrl, photo.thumbnailUrl]);
}

const photoSchema = z.object({
  title: z.string().trim().min(1).max(160),
  description: z.string().max(5000).optional().nullable(),
  caption: z.string().max(500).optional().nullable(),
  altText: z.string().max(300).optional().nullable(),
  location: z.string().max(300).optional().nullable(),
  locationPublic: z.boolean().optional(),
  captureDate: z.string().datetime().optional().nullable(),
  camera: z.string().max(200).optional().nullable(),
  lens: z.string().max(200).optional().nullable(),
  featured: z.boolean().optional(),
  status: z.enum(["DRAFT", "PUBLISHED", "TRASHED"]).optional(),
  downloadable: z.boolean().optional(),
  categoryId: z.string().optional().nullable(),
});

const storage = multer({
  storage: multer.memoryStorage(),
  limits: { fileSize: Number(process.env.MAX_UPLOAD_MB || 25) * 1024 * 1024 },
  fileFilter: (_req, file, cb) => {
    cb(null, ["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.mimetype));
  },
});

// Existing multipart uploads remain available in standalone/local mode.
// On Vercel the frontend MUST upload bytes directly to ImageKit.
function localUploadOnly(_req: Request, res: Response, next: NextFunction) {
  if (isVercel) {
    res.status(400).json({ error: "Upload directly to ImageKit, then send JSON file IDs to this API." });
    return;
  }
  next();
}

// Skip multipart processing for cloud uploads (JSON requests).
function uploadMiddleware(middleware: RequestHandler) {
  return (req: Request, res: Response, next: NextFunction) => {
    if (req.is("application/json")) return next();
    return localUploadOnly(req, res, () => middleware(req, res, next));
  };
}

// A fresh, short-lived token is needed for every direct browser upload.
// Uses the existing at_session cookie authentication, including editor access.
app.get("/api/imagekit/auth", auth, rateLimit({ windowMs: 60 * 1000, max: 40 }), (_req, res) => {
  res.setHeader("Cache-Control", "no-store");
  if (!imagekitReady) return res.status(503).json({ error: "ImageKit configuration missing or invalid." });
  const token = crypto.randomUUID();
  const expire = Math.floor(Date.now() / 1000) + 300;
  const signature = crypto.createHmac("sha1", imagekitPrivateKey).update(token + expire).digest("hex");
  res.json({ token, expire, signature, publicKey: imagekitPublicKey });
});

// Test application startup independently of a database query.
app.get("/api/ping", (_req, res) => {
  res.json({ status: "ok" });
});

app.get("/api/health", asyncRoute(async (_req, res) => {
  // Use a normal Prisma query so the health check works with either connector.
  await prisma.user.findFirst({ select: { id: true } });
  res.json({ status: "ok" });
}));

app.post("/api/auth/login", asyncRoute(async (req, res) => {
  const body = z.object({ email: z.string().email(), password: z.string().min(8) }).parse(req.body);
  const user = await prisma.user.findUnique({ where: { email: body.email.toLowerCase() } });
  if (!user || !(await bcrypt.compare(body.password, user.passwordHash))) {
    return res.status(401).json({ error: "Invalid email or password" });
  }
  const token = jwt.sign({ id: user.id, email: user.email, role: user.role }, jwtSecret, { expiresIn: "8h" });
  res.cookie("at_session", token, { httpOnly: true, secure: isProduction, sameSite: "lax", maxAge: 8 * 60 * 60 * 1000 });
  res.json({ user: { id: user.id, name: user.name, email: user.email, role: user.role } });
}));

app.post("/api/auth/logout", auth, (_req, res) => {
  res.clearCookie("at_session");
  res.json({ ok: true });
});

app.get("/api/auth/me", auth, asyncRoute(async (req, res) => {
  const user = await prisma.user.findUnique({ where: { id: req.user!.id }, select: { id: true, name: true, email: true, role: true } });
  res.json({ user });
}));

app.post("/api/auth/forgot-password", asyncRoute(async (req, res) => {
  z.object({ email: z.string().email() }).parse(req.body);
  res.json({ ok: true, message: "If the account exists, password reset instructions will be sent." });
}));
app.post("/api/auth/reset-password", asyncRoute(async (req, res) => {
  z.object({ token: z.string().min(1), password: z.string().min(12) }).parse(req.body);
  res.status(501).json({ error: "Password reset requires an email provider and is not configured." });
}));

const defaultFaqs = [
  {
    enabled: true,
    q: "Are these photographs captured in the wild without staging?",
    a: "Yes. Every image in the archive is observed in natural conditions—shaped by weather, patience, and available light rather than staged setups.",
  },
  {
    enabled: true,
    q: "Can I order archival prints or license an image?",
    a: "Museum-grade fine art prints and editorial or commercial licensing are available for most photographs. Reach out via the Contact page with the photograph title.",
  },
  {
    enabled: true,
    q: "Why are exact GPS coordinates not always shared?",
    a: "Sensitive habitats, nesting sites, and fragile ecosystems are protected by sharing only general regions unless a location can safely handle foot traffic.",
  },
  {
    enabled: true,
    q: "Do you take on field commissions or conservation collaborations?",
    a: "Yes. Visual storytelling projects for conservation organizations, botanical journals, and place-based publications are welcome year-round.",
  },
  {
    enabled: true,
    q: "How often are new photographs and collections published?",
    a: "New observations are added after each field season once images are reviewed, cataloged, and sequenced into curated stories.",
  },
];
const faqSchema = z.object({
  heading: z.string().trim().min(1).max(160),
  enabled: z.boolean(),
  items: z.array(z.object({ q: z.string().trim().min(1).max(300), a: z.string().trim().min(1).max(5000), enabled: z.boolean() })).max(100),
});
async function getFaqContent() {
  const saved = await prisma.faqContent.findUnique({ where: { id: "main" } });
  return faqSchema.parse(saved || { heading: "Frequently asked questions", enabled: true, items: defaultFaqs });
}
app.get("/api/faqs", asyncRoute(async (_req, res) => {
  const content = await getFaqContent();
  res.json({ ...content, items: content.enabled ? content.items.filter(item => item.enabled) : [] });
}));
app.get("/api/admin/faqs", auth, asyncRoute(async (_req, res) => {
  res.json(await getFaqContent());
}));
app.put("/api/admin/faqs", auth, asyncRoute(async (req, res) => {
  const body = faqSchema.parse(req.body);
  await prisma.faqContent.upsert({ where: { id: "main" }, create: { id: "main", ...body }, update: body });
  res.json(body);
}));

app.get("/api/settings", asyncRoute(async (_req, res) => {
  const settings = await prisma.siteSettings.findUnique({ where: { id: "main" } });
  const socials = await prisma.socialLink.findMany({ orderBy: { position: "asc" } });
  res.json({ settings: settings || { siteName: "ATYPICAL LIGHTS", tagline: "Observations from the natural world." }, socials });
}));

app.put("/api/settings", auth, asyncRoute(async (req, res) => {
  const body = z.object({
    siteName: z.string().trim().min(1),
    tagline: z.string().optional().nullable(),
    aboutText: z.string().optional().nullable(),
    contactEmail: z.string().email().optional().nullable(),
    heroPhotographId: z.string().optional().nullable(),
    seoTitle: z.string().max(160).optional().nullable(),
    seoDescription: z.string().max(320).optional().nullable(),
    seoKeywords: z.string().max(500).optional().nullable(),
    seoImageUrl: uploadedImageUrl.optional().nullable(),
  }).parse(req.body);
  const settings = await prisma.siteSettings.upsert({ where: { id: "main" }, create: { id: "main", ...body }, update: body });
  res.json({ settings });
}));

app.post("/api/social-links", auth, asyncRoute(async (req, res) => {
  const body = z.object({
    platform: z.string().trim().min(1).max(40),
    url: httpsUrl,
    position: z.number().int().min(0).optional(),
  }).parse(req.body);
  const item = await prisma.socialLink.create({ data: body });
  res.status(201).json({ item });
}));

app.put("/api/social-links/:id", auth, asyncRoute(async (req, res) => {
  const body = z.object({
    platform: z.string().trim().min(1).max(40),
    url: httpsUrl,
    position: z.number().int().min(0).optional(),
  }).parse(req.body);
  const item = await prisma.socialLink.update({ where: { id: routeId(req) }, data: body });
  res.json({ item });
}));

app.delete("/api/social-links/:id", auth, asyncRoute(async (req, res) => {
  await prisma.socialLink.delete({ where: { id: routeId(req) } });
  res.status(204).send();
}));

app.get("/api/categories", asyncRoute(async (_req, res) => {
  const categories = await prisma.category.findMany({
    orderBy: { name: "asc" },
    include: { _count: { select: { photographs: { where: { ...notDeleted, status: { not: "TRASHED" } } } } } },
  });
  res.json({ items: categories });
}));

app.post("/api/categories", auth, asyncRoute(async (req, res) => {
  const body = z.object({ name: z.string().trim().min(1).max(80), coverUrl: uploadedImageUrl.optional().nullable() }).parse(req.body);
  const category = await prisma.category.create({ data: { name: body.name, slug: slugify(body.name), coverUrl: body.coverUrl } });
  res.status(201).json({ item: category });
}));

app.put("/api/categories/:id", auth, asyncRoute(async (req, res) => {
  const id = routeId(req);
  const body = z.object({ name: z.string().trim().min(1).max(80), coverUrl: uploadedImageUrl.optional().nullable() }).parse(req.body);
  const category = await prisma.category.update({ where: { id }, data: { name: body.name, slug: slugify(body.name), coverUrl: body.coverUrl } });
  res.json({ item: category });
}));

app.delete("/api/categories/:id", auth, asyncRoute(async (req, res) => {
  await prisma.category.delete({ where: { id: routeId(req) } });
  res.status(204).send();
}));

app.get("/api/collections", optionalAuth, asyncRoute(async (req, res) => {
  const admin = Boolean((req as AuthRequest).user);
  const items = await prisma.collection.findMany({
    where: admin ? undefined : { published: true },
    orderBy: { createdAt: "desc" },
    include: {
      photographs: {
        where: { photograph: { ...notDeleted, status: admin ? { not: "TRASHED" } : "PUBLISHED" } },
        include: { photograph: true },
        orderBy: { position: "asc" },
      },
    },
  });
  res.json({ items });
}));

app.post("/api/collections", auth, asyncRoute(async (req, res) => {
  const body = z.object({
    name: z.string().trim().min(1),
    description: z.string().optional().nullable(),
    coverUrl: uploadedImageUrl.optional().nullable(),
    published: z.boolean().optional(),
    photoIds: z.array(z.string()).optional(),
  }).parse(req.body);
  const { photoIds, ...data } = body;
  const item = await prisma.collection.create({
    data: {
      ...data,
      slug: `${slugify(body.name)}-${crypto.randomUUID().slice(0, 6)}`,
      photographs: photoIds ? {
        create: photoIds.map((photographId, position) => ({
          position,
          photograph: { connect: { id: photographId } },
        })),
      } : undefined,
    },
  });
  res.status(201).json({ item });
}));

app.put("/api/collections/:id", auth, asyncRoute(async (req, res) => {
  const id = routeId(req);
  const body = z.object({ name: z.string().trim().min(1).optional(), description: z.string().optional().nullable(), coverUrl: uploadedImageUrl.optional().nullable(), published: z.boolean().optional(), photoIds: z.array(z.string()).optional() }).parse(req.body);
  const { photoIds, ...data } = body;
  const item = await prisma.collection.update({ where: { id }, data });
  if (photoIds) {
    await prisma.collectionPhotograph.deleteMany({ where: { collectionId: item.id } });
    await prisma.collectionPhotograph.createMany({ data: photoIds.map((photographId, position) => ({ collectionId: item.id, photographId, position })) });
  }
  res.json({ item });
}));

app.delete("/api/collections/:id", auth, asyncRoute(async (req, res) => {
  await prisma.collection.delete({ where: { id: routeId(req) } });
  res.status(204).send();
}));

app.get("/api/photos", asyncRoute(async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 24)));
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  const category = typeof req.query.category === "string" ? req.query.category : undefined;
  const where: Prisma.PhotographWhereInput = {
    status: "PUBLISHED",
    AND: [notDeleted],
    ...(search ? { OR: [{ title: { contains: search } }, { description: { contains: search } }] } : {}),
    ...(category ? { category: { slug: category } } : {}),
  };
  const [items, total] = await Promise.all([
    prisma.photograph.findMany({ where, include: { category: true }, orderBy: req.query.sort === "oldest" ? { captureDate: "asc" } : req.query.sort === "featured" ? [{ featured: "desc" }, { createdAt: "desc" }] : { createdAt: "desc" }, skip: (page - 1) * pageSize, take: pageSize }),
    prisma.photograph.count({ where }),
  ]);
  res.json({ items, pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
}));

app.get("/api/admin/photos", auth, asyncRoute(async (req, res) => {
  const page = Math.max(1, Number(req.query.page || 1));
  const pageSize = Math.min(100, Math.max(1, Number(req.query.pageSize || 100)));
  const search = typeof req.query.search === "string" ? req.query.search : undefined;
  const status = typeof req.query.status === "string" ? req.query.status : undefined;
  const category = typeof req.query.category === "string" ? req.query.category : undefined;
  const conditions: Prisma.PhotographWhereInput[] = [];
  if (status === "TRASHED") {
    conditions.push(inTrash);
  } else {
    conditions.push(notDeleted);
    conditions.push({ status: status && ["DRAFT", "PUBLISHED"].includes(status) ? status : { not: "TRASHED" } });
  }
  if (search) {
    conditions.push({ OR: [{ title: { contains: search } }, { description: { contains: search } }] });
  }
  if (category) {
    conditions.push({ category: { slug: category } });
  }
  const where = { AND: conditions };
  const [items, total] = await Promise.all([
    prisma.photograph.findMany({
      where,
      include: { category: true },
      orderBy: status === "TRASHED" ? [{ deletedAt: "desc" }, { createdAt: "desc" }] : { createdAt: "desc" },
      skip: (page - 1) * pageSize,
      take: pageSize,
    }),
    prisma.photograph.count({ where }),
  ]);
  res.json({ items, pagination: { page, pageSize, total, pages: Math.ceil(total / pageSize) } });
}));

app.get("/api/photos/:id", asyncRoute(async (req, res) => {
  const id = routeId(req);
  const photo = await prisma.photograph.findFirst({ where: { OR: [{ id }, { slug: id }], status: "PUBLISHED", AND: [notDeleted] }, include: { category: true, tags: { include: { tag: true } } } });
  if (!photo) return res.status(404).json({ error: "Photograph not found" });
  res.json({ item: photo });
}));

app.post("/api/admin/cover-image", auth, uploadMiddleware(storage.single("image")), asyncRoute(async (req, res) => {
  if (req.is("application/json")) {
    const { fileId } = z.object({ fileId: imagekitFileIdSchema }).parse(req.body);
    const file = await getImagekitPhoto(fileId, "covers");
    return res.status(201).json({ url: transformedImageUrl(file.url, 2400, 88) });
  }
  const file = req.file;
  if (!file || file.size === 0) {
    return res.status(400).json({ error: "Choose a JPEG, PNG, WebP, or AVIF image." });
  }
  const filename = `cover-${crypto.randomUUID()}.webp`;
  await sharp(file.buffer)
    .rotate()
    .resize({ width: 2400, height: 1800, fit: "inside", withoutEnlargement: true })
    .webp({ quality: 88 })
    .toFile(path.join(uploadDir, filename));
  res.status(201).json({ url: `/uploads/${filename}` });
}));

app.post("/api/photos", auth, uploadMiddleware(storage.array("images", 20)), asyncRoute(async (req, res) => {
  if (req.is("application/json")) {
    const { images } = directPhotosSchema.parse(req.body);
    // Verify all submitted assets with ImageKit before writing photo records.
    const verified = await Promise.all(images.map(async (image) => ({ image, file: await getImagekitPhoto(image.fileId, "photos") })));
    const items = [];
    for (const { image, file } of verified) {
      const hash = cloudFileHash(file.fileId);
      const existing = await prisma.photograph.findUnique({ where: { fileHash: hash } });
      if (existing) continue;
      const id = crypto.randomUUID();
      const originalName = image.originalName || file.name;
      const title = (image.title || path.parse(originalName).name.replace(/[-_]+/g, " ").trim() || "Untitled photograph").slice(0, 160);
      try {
        const item = await prisma.photograph.create({ data: {
          title, slug: `${slugify(title)}-${id.slice(0, 6)}`, fileHash: hash, deletedAt: null,
          originalUrl: file.url,
          displayUrl: transformedImageUrl(file.url, 2400, 88),
          thumbnailUrl: transformedImageUrl(file.url, 480, 78),
          originalName, mimeType: file.mime, width: file.width, height: file.height, sizeBytes: file.size,
        } });
        items.push(item);
      } catch (error) {
        // A retry or concurrent request can race the unique fileHash constraint.
        if ((error as { code?: string })?.code === "P2002" && await prisma.photograph.findUnique({ where: { fileHash: hash } })) continue;
        throw error;
      }
    }
    return res.status(201).json({ items, duplicatesSkipped: images.length - items.length });
  }
  const files = req.files as Express.Multer.File[];
  if (!files?.length) return res.status(400).json({ error: "At least one image is required" });
  const items = [];
  for (const file of files) {
    const hash = crypto.createHash("sha256").update(file.buffer).digest("hex");
    const existing = await prisma.photograph.findUnique({ where: { fileHash: hash } });
    if (existing) continue;
    const id = crypto.randomUUID();
    const originalName = `${id}-original.${file.mimetype === "image/png" ? "png" : file.mimetype === "image/webp" ? "webp" : file.mimetype === "image/avif" ? "avif" : "jpg"}`;
    const displayName = `${id}-display.webp`;
    const thumbName = `${id}-thumb.webp`;
    await fs.promises.writeFile(path.join(uploadDir, originalName), file.buffer);
    const metadata = await sharp(file.buffer).metadata();
    await sharp(file.buffer).rotate().resize({ width: 2400, withoutEnlargement: true }).webp({ quality: 88 }).toFile(path.join(uploadDir, displayName));
    await sharp(file.buffer).rotate().resize({ width: 480, withoutEnlargement: true }).webp({ quality: 78 }).toFile(path.join(uploadDir, thumbName));
    const title = path.parse(file.originalname).name.replace(/[-_]+/g, " ").trim() || "Untitled photograph";
    const item = await prisma.photograph.create({
      data: {
        title, slug: `${slugify(title)}-${id.slice(0, 6)}`, fileHash: hash, deletedAt: null,
        originalUrl: `/uploads/${originalName}`, displayUrl: `/uploads/${displayName}`, thumbnailUrl: `/uploads/${thumbName}`,
        originalName: file.originalname, mimeType: file.mimetype, width: metadata.width, height: metadata.height, sizeBytes: file.size,
      },
    });
    items.push(item);
  }
  res.status(201).json({ items, duplicatesSkipped: files.length - items.length });
}));

app.put("/api/photos/:id", auth, asyncRoute(async (req, res) => {
  const body = photoSchema.parse(req.body);
  const data = {
    ...body,
    captureDate: body.captureDate ? new Date(body.captureDate) : body.captureDate === null ? null : undefined,
    ...(body.status === "TRASHED" ? { deletedAt: new Date() } : body.status ? { deletedAt: null } : {}),
  };
  const item = await prisma.photograph.update({ where: { id: routeId(req) }, data: data as any });
  res.json({ item });
}));

app.patch("/api/photos/:id/publish", auth, asyncRoute(async (req, res) => {
  const id = routeId(req);
  const body = z.object({ published: z.boolean() }).parse(req.body);
  const existing = await prisma.photograph.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Photograph not found" });
  if (existing.status === "TRASHED" || existing.deletedAt) {
    return res.status(400).json({ error: "Restore photograph from trash before publishing." });
  }
  const item = await prisma.photograph.update({ where: { id }, data: { status: body.published ? "PUBLISHED" : "DRAFT" } });
  res.json({ item });
}));

app.patch("/api/photos/:id/feature", auth, asyncRoute(async (req, res) => {
  const id = routeId(req);
  const body = z.object({ featured: z.boolean() }).parse(req.body);
  const existing = await prisma.photograph.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Photograph not found" });
  if (existing.status === "TRASHED" || existing.deletedAt) {
    return res.status(400).json({ error: "Restore photograph from trash before featuring." });
  }
  const item = await prisma.photograph.update({ where: { id }, data: { featured: body.featured } });
  res.json({ item });
}));

app.delete("/api/photos/:id", auth, asyncRoute(async (req, res) => {
  await prisma.photograph.update({ where: { id: routeId(req) }, data: { status: "TRASHED", deletedAt: new Date() } });
  res.status(204).send();
}));

app.get("/api/admin/trash", auth, asyncRoute(async (_req, res) => {
  const items = await prisma.photograph.findMany({
    where: inTrash,
    include: { category: true },
    orderBy: [{ deletedAt: "desc" }, { createdAt: "desc" }],
  });
  res.json({ items });
}));

app.patch("/api/admin/trash/:id/restore", auth, asyncRoute(async (req, res) => {
  const id = routeId(req);
  const existing = await prisma.photograph.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Photograph not found" });
  const item = await prisma.photograph.update({
    where: { id },
    data: { status: "DRAFT", deletedAt: null },
  });
  res.json({ item });
}));

app.delete("/api/admin/trash/:id", auth, asyncRoute(async (req, res) => {
  const id = routeId(req);
  const existing = await prisma.photograph.findUnique({ where: { id } });
  if (!existing) return res.status(404).json({ error: "Photograph not found" });
  if (existing.status !== "TRASHED" && !existing.deletedAt) {
    return res.status(400).json({ error: "Move photograph to trash before deleting permanently." });
  }
  await prisma.$transaction([
    prisma.siteSettings.updateMany({ where: { heroPhotographId: id }, data: { heroPhotographId: null } }),
    prisma.photograph.delete({ where: { id } }),
  ]);
  await cleanupPhotograph(existing);
  res.status(204).send();
}));

app.delete("/api/admin/trash", auth, asyncRoute(async (_req, res) => {
  const trashed = await prisma.photograph.findMany({
    where: inTrash,
    select: { id: true, fileHash: true, originalUrl: true, displayUrl: true, thumbnailUrl: true },
  });
  if (!trashed.length) return res.json({ deleted: 0 });
  const ids = trashed.map((item) => item.id);
  await prisma.$transaction([
    prisma.siteSettings.updateMany({ where: { heroPhotographId: { in: ids } }, data: { heroPhotographId: null } }),
    prisma.photograph.deleteMany({ where: { id: { in: ids } } }),
  ]);
  for (const item of trashed) await cleanupPhotograph(item);
  res.json({ deleted: trashed.length });
}));

app.get("/api/admin/dashboard", auth, asyncRoute(async (_req, res) => {
  const [photographs, published, drafts, trashed, categories, collections, recent] = await Promise.all([
    prisma.photograph.count({ where: { ...notDeleted, status: { not: "TRASHED" } } }),
    prisma.photograph.count({ where: { status: "PUBLISHED", ...notDeleted } }),
    prisma.photograph.count({ where: { status: "DRAFT", ...notDeleted } }),
    prisma.photograph.count({ where: inTrash }),
    prisma.category.count(),
    prisma.collection.count(),
    prisma.photograph.findMany({ where: { ...notDeleted, status: { not: "TRASHED" } }, take: 6, orderBy: { createdAt: "desc" }, include: { category: true } }),
  ]);
  res.json({ metrics: { photographs, published, drafts, trashed, categories, collections }, recent });
}));

app.get("/api/admin/activity", auth, asyncRoute(async (_req, res) => {
  const items = await prisma.activityLog.findMany({ take: 50, orderBy: { createdAt: "desc" }, include: { user: { select: { name: true } } } });
  res.json({ items });
}));

app.get("/api/admin/messages", auth, asyncRoute(async (_req, res) => {
  const items = await prisma.contactMessage.findMany({ orderBy: { createdAt: "desc" } });
  res.json({ items });
}));

app.patch("/api/admin/messages/:id", auth, asyncRoute(async (req, res) => {
  const body = z.object({ read: z.boolean() }).parse(req.body);
  const item = await prisma.contactMessage.update({ where: { id: routeId(req) }, data: body });
  res.json({ item });
}));

app.delete("/api/admin/messages/:id", auth, asyncRoute(async (req, res) => {
  await prisma.contactMessage.delete({ where: { id: routeId(req) } });
  res.status(204).send();
}));

app.get("/api/admin/media", auth, asyncRoute(async (_req, res) => {
  const items = await prisma.photograph.findMany({
    where: { ...notDeleted, status: { not: "TRASHED" } },
    select: {
      id: true,
      title: true,
      originalName: true,
      mimeType: true,
      sizeBytes: true,
      width: true,
      height: true,
      displayUrl: true,
      thumbnailUrl: true,
      createdAt: true,
    },
    orderBy: { createdAt: "desc" },
  });
  res.json({ items });
}));

app.post("/api/contact", asyncRoute(async (req, res) => {
  const body = z.object({ name: z.string().trim().min(2).max(100), email: z.string().email(), subject: z.string().max(150).optional(), message: z.string().trim().min(10).max(5000) }).parse(req.body);
  await prisma.contactMessage.create({ data: body });
  res.status(201).json({ ok: true, message: "Thank you. Your message has been received." });
}));

if (serveLocalWeb) {
  app.use(express.static(webDistDir, { index: false }));
  app.use((req, res, next) => {
    if (req.method !== "GET" || req.path.startsWith("/api/") || req.path.startsWith("/uploads/")) {
      return next();
    }
    res.sendFile(path.join(webDistDir, "index.html"), (error) => {
      if (error) next(error);
    });
  });
}

app.use((error: unknown, _req: Request, res: Response, _next: NextFunction) => {
  if (error instanceof HttpError) return res.status(error.status).json({ error: error.message });
  if (error instanceof multer.MulterError) return res.status(error.code === "LIMIT_FILE_SIZE" ? 413 : 400).json({ error: error.message });
  if (error instanceof z.ZodError) return res.status(400).json({ error: "Invalid request", details: error.issues });
  console.error(error);
  res.status(500).json({ error: "An unexpected server error occurred" });
});

// Vercel invokes the exported Express app; standalone Node starts a server.
if (!isVercel) {
  app.listen(port, () => console.log(`ATYPICAL LIGHTS API listening on http://localhost:${port}`));
}

export default app;
