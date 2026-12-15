import express, { NextFunction, Request, Response } from "express";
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

app.use(helmet({ crossOriginResourcePolicy: { policy: "cross-origin" } }));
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
const uploadedImageUrl = z.string().regex(/^\/uploads\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.webp$/, {
  message: "Choose an image uploaded from your computer.",
});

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

// Keep all existing routes, but prevent file operations on Vercel until
// persistent object storage has been configured.
function requirePersistentUploadStorage(_req: Request, res: Response, next: NextFunction) {
  if (isVercel) {
    res.status(503).json({ error: "Persistent image storage must be configured for this deployment." });
    return;
  }
  next();
}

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

app.post("/api/admin/cover-image", auth, requirePersistentUploadStorage, storage.single("image"), asyncRoute(async (req, res) => {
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

app.post("/api/photos", auth, requirePersistentUploadStorage, storage.array("images", 20), asyncRoute(async (req, res) => {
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

app.delete("/api/admin/trash/:id", auth, requirePersistentUploadStorage, asyncRoute(async (req, res) => {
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
  await removeUploadedFiles([existing.originalUrl, existing.displayUrl, existing.thumbnailUrl]);
  res.status(204).send();
}));

app.delete("/api/admin/trash", auth, requirePersistentUploadStorage, asyncRoute(async (_req, res) => {
  const trashed = await prisma.photograph.findMany({
    where: inTrash,
    select: { id: true, originalUrl: true, displayUrl: true, thumbnailUrl: true },
  });
  if (!trashed.length) return res.json({ deleted: 0 });
  const ids = trashed.map((item) => item.id);
  await prisma.$transaction([
    prisma.siteSettings.updateMany({ where: { heroPhotographId: { in: ids } }, data: { heroPhotographId: null } }),
    prisma.photograph.deleteMany({ where: { id: { in: ids } } }),
  ]);
  await removeUploadedFiles(trashed.flatMap((item) => [item.originalUrl, item.displayUrl, item.thumbnailUrl]));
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
  if (error instanceof z.ZodError) return res.status(400).json({ error: "Invalid request", details: error.issues });
  console.error(error);
  res.status(500).json({ error: "An unexpected server error occurred" });
});

// Vercel invokes the exported Express app; standalone Node starts a server.
if (!isVercel) {
  app.listen(port, () => console.log(`ATYPICAL LIGHTS API listening on http://localhost:${port}`));
}

export default app;
