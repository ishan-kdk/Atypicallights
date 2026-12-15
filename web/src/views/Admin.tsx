import { useEffect, useId, useRef, useState } from "react";
import type { DragEvent, FormEvent, ReactNode } from "react";
import { Link, Navigate, NavLink, Route, Routes, useLocation, useNavigate, useSearchParams } from "react-router-dom";
import { UploadCloud } from "lucide-react";
import { api } from "../utils/api";
import { uploadPhotos, uploadCoverImage } from "../utils/uploadPhoto";

type User = { id: string; name: string; email: string };
type Photo = {
  id: string;
  title: string;
  slug: string;
  description?: string | null;
  altText?: string | null;
  location?: string | null;
  camera?: string | null;
  lens?: string | null;
  captureDate?: string | null;
  categoryId?: string | null;
  status: "DRAFT" | "PUBLISHED" | "TRASHED";
  featured: boolean;
  downloadable?: boolean;
  displayUrl: string;
  thumbnailUrl: string;
  originalName?: string;
  mimeType?: string;
  sizeBytes?: number;
  width?: number | null;
  height?: number | null;
  deletedAt?: string | null;
  createdAt?: string;
};
type Category = { id: string; name: string; slug: string; coverUrl?: string | null; _count?: { photographs: number } };
type Collection = {
  id: string;
  name: string;
  description?: string | null;
  coverUrl?: string | null;
  published: boolean;
  photographs: Array<{ photographId: string; photograph: Photo }>;
};
type Message = {
  id: string;
  name: string;
  email: string;
  subject?: string | null;
  message: string;
  read: boolean;
  createdAt: string;
};
type SocialLink = { id: string; platform: string; url: string; position: number };
type Settings = {
  siteName: string;
  tagline: string | null;
  aboutText: string | null;
  contactEmail: string | null;
  seoTitle: string | null;
  seoDescription: string | null;
  seoKeywords: string | null;
  seoImageUrl: string | null;
};
type MediaItem = {
  id: string;
  title: string;
  originalName: string;
  mimeType: string;
  sizeBytes: number;
  displayUrl: string;
  thumbnailUrl: string;
};
type Dashboard = {
  metrics: { photographs: number; published: number; drafts: number; categories: number; collections: number };
  recent: Photo[];
};

const emptySettings: Settings = {
  siteName: "ATYPICAL LIGHTS",
  tagline: "Observations from the natural world.",
  aboutText: "",
  contactEmail: "",
  seoTitle: "",
  seoDescription: "",
  seoKeywords: "",
  seoImageUrl: "",
};

const adminPages = [
  { path: "/admin", label: "Overview", end: true },
  { path: "/admin/photographs", label: "Photographs" },
  { path: "/admin/upload", label: "Upload Photos" },
  { path: "/admin/trash", label: "Trash" },
  { path: "/admin/categories", label: "Categories" },
  { path: "/admin/collections", label: "Collections" },
  { path: "/admin/media", label: "Media Library" },
  { path: "/admin/messages", label: "Messages" },
  { path: "/admin/content", label: "Website Content" },
  { path: "/admin/seo", label: "SEO Settings" },
  { path: "/admin/settings", label: "Site Settings" },
];

function messageFrom(error: unknown) {
  return error instanceof Error ? error.message : "Something went wrong.";
}

function secureUrl(value?: string | null) {
  return value?.startsWith("https://") ? value : "";
}

function uploadedImage(value?: string | null) {
  if (!value) return "";
  if (/^\/uploads\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.webp$/.test(value)) return value;
  try {
    const url = new URL(value);
    if (url.origin === "https://ik.imagekit.io" && !url.username && !url.password &&
        !url.hash && /^\/[a-zA-Z0-9_-]+\/portfolio\/.+/.test(url.pathname)) return value;
  } catch { /* Invalid URL. */ }
  return "";
}

function AdminPage({ title, children, actions }: { title: string; children: ReactNode; actions?: ReactNode }) {
  return (
    <>
      <header className="admin-page-heading">
        <div><p className="eyebrow">Workspace</p><h1>{title}</h1></div>
        {actions}
      </header>
      {children}
    </>
  );
}

function Notice({ error, success }: { error?: string; success?: string }) {
  if (!error && !success) return null;
  return <p className={error ? "form-error admin-notice" : "success-message admin-notice"} role="status">{error || success}</p>;
}

function SettingsEditor({ children, onSubmit, saving }: { children: ReactNode; onSubmit: (event: FormEvent<HTMLFormElement>) => void; saving: boolean }) {
  return <form className="admin-form" onSubmit={(event) => {
    if (event.currentTarget.querySelector('[data-cover-uploading="true"]')) {
      event.preventDefault();
      return;
    }
    onSubmit(event);
  }}>{children}<button className="button" disabled={saving}>{saving ? "Saving…" : "Save changes"}</button></form>;
}

function Admin() {
  const [user, setUser] = useState<User | null>(null);
  const [loading, setLoading] = useState(true);
  const [logoutError, setLogoutError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();

  useEffect(() => {
    api<{ user: User }>("/api/auth/me")
      .then(({ user: currentUser }) => setUser(currentUser))
      .catch(() => setUser(null))
      .finally(() => setLoading(false));
  }, []);

  async function logout() {
    setLogoutError("");
    try {
      await api("/api/auth/logout", { method: "POST", body: "{}" });
      navigate("/admin/login", { replace: true });
    } catch (error) {
      setLogoutError(messageFrom(error));
    }
  }

  if (loading) return <main className="login-page"><p>Loading workspace…</p></main>;
  if (!user) return <Navigate to="/admin/login" replace state={{ from: location }} />;

  const pageTitle = adminPages.find((page) => page.path === location.pathname)?.label || "Overview";

  return (
    <div className="admin-shell">
      <aside className="admin-sidebar">
        <Link className="wordmark" to="/">ATYPICAL <span>LIGHTS</span></Link>
        <nav aria-label="Admin navigation">
          {adminPages.map((page) => (
            <NavLink key={page.path} to={page.path} end={page.end}>{page.label}</NavLink>
          ))}
        </nav>
        <div className="admin-sidebar-footer">
          <span>{user.name}</span>
          <button onClick={logout}>Sign out</button>
        </div>
      </aside>
      <main className="admin-main">
        {logoutError && <Notice error={logoutError} />}
        <Routes>
          <Route index element={<DashboardPage />} />
          <Route path="photographs" element={<PhotographsPage />} />
          <Route path="upload" element={<UploadPage />} />
          <Route path="trash" element={<TrashPage />} />
          <Route path="categories" element={<CategoriesPage />} />
          <Route path="collections" element={<CollectionsPage />} />
          <Route path="media" element={<MediaPage />} />
          <Route path="messages" element={<MessagesPage />} />
          <Route path="content" element={<WebsiteContentPage />} />
          <Route path="seo" element={<SeoPage />} />
          <Route path="settings" element={<SiteSettingsPage />} />
          <Route path="*" element={<Navigate to="/admin" replace />} />
        </Routes>
        <span className="sr-only" aria-live="polite">{pageTitle}</span>
      </main>
    </div>
  );
}

function DashboardPage() {
  const [dashboard, setDashboard] = useState<Dashboard | null>(null);
  const [error, setError] = useState("");

  async function loadDashboard() {
    setDashboard(await api<Dashboard>("/api/admin/dashboard"));
  }

  useEffect(() => {
    api<Dashboard>("/api/admin/dashboard")
      .then(setDashboard)
      .catch((loadError) => setError(messageFrom(loadError)));
  }, []);

  return (
    <AdminPage title="Overview">
      <Notice error={error} />
      {dashboard && <>
        <div className="metric-grid">
          <article><span>Photographs</span><strong>{dashboard.metrics.photographs}</strong></article>
          <article><span>Published</span><strong>{dashboard.metrics.published}</strong></article>
          <article><span>Drafts</span><strong>{dashboard.metrics.drafts}</strong></article>
          <article><span>Collections</span><strong>{dashboard.metrics.collections}</strong></article>
        </div>
        <PhotoUploadPanel onUploaded={() => loadDashboard().catch((loadError) => setError(messageFrom(loadError)))} />
        <section className="admin-table">
          <div className="table-heading"><h2>Recent photographs</h2><Link to="/admin/photographs">Manage photographs</Link></div>
          {dashboard.recent.length ? <PhotoTable photos={dashboard.recent} onChanged={() => loadDashboard().catch((loadError) => setError(messageFrom(loadError)))} /> : <p className="admin-empty">No photographs uploaded yet.</p>}
        </section>
      </>}
    </AdminPage>
  );
}

function PhotoTable({ photos, onChanged }: { photos: Photo[]; onChanged?: () => void }) {
  const [error, setError] = useState("");
  const [busyId, setBusyId] = useState("");

  async function changePhoto(photo: Photo, action: "publish" | "feature" | "trash") {
    setError("");
    setBusyId(photo.id);
    try {
      if (action === "publish") {
        await api(`/api/photos/${photo.id}/publish`, {
          method: "PATCH",
          body: JSON.stringify({ published: photo.status !== "PUBLISHED" }),
        });
      } else if (action === "feature") {
        await api(`/api/photos/${photo.id}/feature`, {
          method: "PATCH",
          body: JSON.stringify({ featured: !photo.featured }),
        });
      } else {
        if (!window.confirm(`Move "${photo.title}" to trash?`)) return;
        await api(`/api/photos/${photo.id}`, { method: "DELETE" });
      }
      onChanged?.();
    } catch (changeError) {
      setError(messageFrom(changeError));
    } finally {
      setBusyId("");
    }
  }

  return (
    <>
      <Notice error={error} />
      <div className="admin-table-scroll">
        <table>
          <thead><tr><th>Image</th><th>Title</th><th>Status</th><th>Featured</th><th>Actions</th></tr></thead>
          <tbody>{photos.map((photo) => (
            <tr key={photo.id}>
              <td><img src={photo.thumbnailUrl} alt="" /></td>
              <td>{photo.title}</td>
              <td><span className={`status ${photo.status.toLowerCase()}`}>{photo.status}</span></td>
              <td>{photo.featured ? "Yes" : "No"}</td>
              <td className="admin-actions">
                <Link to={`/admin/photographs?edit=${photo.id}`}>Edit</Link>
                <button disabled={busyId === photo.id || photo.status === "TRASHED"} onClick={() => changePhoto(photo, "publish")}>
                  {photo.status === "PUBLISHED" ? "Unpublish" : "Publish"}
                </button>
                <button disabled={busyId === photo.id || photo.status === "TRASHED"} onClick={() => changePhoto(photo, "feature")}>
                  {photo.featured ? "Unfeature" : "Feature"}
                </button>
                {photo.status !== "TRASHED" && <button disabled={busyId === photo.id} onClick={() => changePhoto(photo, "trash")}>Trash</button>}
              </td>
            </tr>
          ))}</tbody>
        </table>
      </div>
    </>
  );
}

function PhotographsPage() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [filter, setFilter] = useState("all");
  const [categories, setCategories] = useState<Category[]>([]);
  const [error, setError] = useState("");
  const [saving, setSaving] = useState(false);
  const [searchParams, setSearchParams] = useSearchParams();
  const editId = searchParams.get("edit");
  const editing = editId ? photos.find((item) => item.id === editId) ?? null : null;

  async function loadPhotos() {
    const query = filter === "all" ? "" : `&status=${filter}`;
    const result = await api<{ items: Photo[] }>(`/api/admin/photos?pageSize=100${query}`);
    setPhotos(result.items);
  }

  useEffect(() => {
    const query = filter === "all" ? "" : `&status=${filter}`;
    api<{ items: Photo[] }>(`/api/admin/photos?pageSize=100${query}`)
      .then((result) => setPhotos(result.items))
      .catch((loadError) => setError(messageFrom(loadError)));
  }, [filter]);

  useEffect(() => {
    api<{ items: Category[] }>("/api/categories").then(({ items }) => setCategories(items)).catch((loadError) => setError(messageFrom(loadError)));
  }, []);

  async function savePhoto(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!editing) return;
    const values = new FormData(event.currentTarget);
    const captureDate = String(values.get("captureDate") || "");
    const body = {
      title: String(values.get("title") || ""),
      description: String(values.get("description") || "") || null,
      altText: String(values.get("altText") || "") || null,
      location: String(values.get("location") || "") || null,
      camera: String(values.get("camera") || "") || null,
      lens: String(values.get("lens") || "") || null,
      captureDate: captureDate ? new Date(captureDate).toISOString() : null,
      categoryId: String(values.get("categoryId") || "") || null,
      featured: values.get("featured") === "on",
    };
    setSaving(true);
    try {
      await api(`/api/photos/${editing.id}`, { method: "PUT", body: JSON.stringify(body) });
      setSearchParams({}, { replace: true });
      setError("");
      await loadPhotos();
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminPage title="Photographs" actions={<Link className="table-action" to="/admin/trash">View trash</Link>}>
      <Notice error={error} />
      <div className="admin-toolbar">
        <label>Show
          <select value={filter} onChange={(event) => setFilter(event.target.value)}>
            <option value="all">All photographs</option><option value="DRAFT">Drafts</option><option value="PUBLISHED">Published</option>
          </select>
        </label>
      </div>
      {photos.length ? <PhotoTable photos={photos} onChanged={() => loadPhotos().catch((loadError) => setError(messageFrom(loadError)))} /> : <p className="admin-empty">No photographs in this view.</p>}
      {editing && <section className="admin-editor">
        <div className="admin-editor-heading"><h2>Edit photograph</h2><button className="table-action" onClick={() => setSearchParams({}, { replace: true })}>Close</button></div>
        <SettingsEditor onSubmit={savePhoto} saving={saving}>
          <label>Title<input name="title" defaultValue={editing.title} required maxLength={160} /></label>
          <label>Description<textarea name="description" defaultValue={editing.description || ""} maxLength={5000} /></label>
          <label>Alt text<input name="altText" defaultValue={editing.altText || ""} maxLength={300} /></label>
          <label>Location<input name="location" defaultValue={editing.location || ""} maxLength={300} /></label>
          <label>Camera<input name="camera" defaultValue={editing.camera || ""} maxLength={200} /></label>
          <label>Lens<input name="lens" defaultValue={editing.lens || ""} maxLength={200} /></label>
          <label>Captured<input type="datetime-local" name="captureDate" defaultValue={editing.captureDate ? new Date(editing.captureDate).toISOString().slice(0, 16) : ""} /></label>
          <label>Category<select name="categoryId" defaultValue={editing.categoryId || ""}><option value="">Uncategorized</option>{categories.map((category) => <option key={category.id} value={category.id}>{category.name}</option>)}</select></label>
          <label className="admin-checkbox"><input type="checkbox" name="featured" defaultChecked={editing.featured} /> Featured photograph</label>
        </SettingsEditor>
      </section>}
    </AdminPage>
  );
}

function PhotoUploadPanel({ onUploaded }: { onUploaded?: () => void }) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [dragging, setDragging] = useState(false);

  const uploadLock = useRef(false);
  const [progress, setProgress] = useState({ completed: 0, total: 0 });

  async function upload(files: FileList | File[]) {
    const selected = Array.from(files);
    if (!selected.length || uploadLock.current) return;
    setError("");
    setSuccess("");
    if (selected.length > 20) {
      setError("Choose no more than 20 images at a time.");
      return;
    }
    const acceptedTypes = new Set(["image/jpeg", "image/png", "image/webp", "image/avif"]);
    const invalidFile = selected.find((file) => !acceptedTypes.has(file.type));
    if (invalidFile) {
      setError(`${invalidFile.name} is not a supported image. Use JPEG, PNG, WebP, or AVIF.`);
      return;
    }
    uploadLock.current = true;
    setUploading(true);
    setProgress({ completed: 0, total: selected.length });
    let count = 0;
    let duplicates = 0;
    try {
      // Register each file immediately; keep earlier successes if a later upload fails.
      for (const [index, file] of selected.entries()) {
        try {
          const result = await uploadPhotos([file]);
          count += result.items.length;
          duplicates += result.duplicatesSkipped || 0;
          setProgress({ completed: index + 1, total: selected.length });
        } catch (uploadError) {
          throw new Error(`${file.name}: ${messageFrom(uploadError)}. ${count} photograph(s) saved before the error; ${selected.length - index - 1} file(s) not attempted.`);
        }
      }
      setSuccess(`${count} photograph${count === 1 ? "" : "s"} uploaded. ${duplicates ? `${duplicates} duplicate(s) skipped.` : ""}`);
    } catch (uploadError) {
      setError(messageFrom(uploadError));
    } finally {
      uploadLock.current = false;
      setUploading(false);
      if (count > 0) onUploaded?.();
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files);
  }

  return (
    <section className={`photo-dropzone${dragging ? " is-dragging" : ""}`}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      aria-label="Upload photographs">
      <UploadCloud size={34} aria-hidden="true" />
      <h2>{uploading ? `Uploading photographs… ${progress.completed}/${progress.total}` : "Drag photos here"}</h2>
      {uploading && <progress aria-label="Photographs processed" value={progress.completed} max={progress.total} />}
      <p>or choose images from your computer · JPEG, PNG, WebP, or AVIF · Up to 20 files · Automatically compressed</p>
      <label className="button" htmlFor={inputId}>{uploading ? "Please wait…" : "Choose from computer"}
        <input id={inputId} className="upload-file-input" type="file" multiple accept="image/jpeg,image/png,image/webp,image/avif"
          disabled={uploading} onChange={(event) => { void upload(event.target.files || []); event.target.value = ""; }} />
      </label>
      <Notice error={error} success={success} />
    </section>
  );
}

function ImageUploadField({ name, label, value, onChange }: { name: string; label: string; value: string; onChange: (value: string) => void }) {
  const inputId = useId();
  const [uploading, setUploading] = useState(false);
  const [dragging, setDragging] = useState(false);
  const [error, setError] = useState("");

  const uploadLock = useRef(false);

  async function upload(file?: File) {
    if (!file || uploadLock.current) return;
    setError("");
    if (!["image/jpeg", "image/png", "image/webp", "image/avif"].includes(file.type)) {
      setError("Choose a JPEG, PNG, WebP, or AVIF image.");
      return;
    }

    uploadLock.current = true;
    setUploading(true);
    try {
      const result = await uploadCoverImage(file);
      if (typeof result.url !== "string" || !uploadedImage(result.url)) throw new Error("The server returned an invalid image path.");
      onChange(result.url);
    } catch (uploadError) {
      setError(messageFrom(uploadError));
    } finally {
      uploadLock.current = false;
      setUploading(false);
    }
  }

  function onDrop(event: DragEvent<HTMLDivElement>) {
    event.preventDefault();
    setDragging(false);
    void upload(event.dataTransfer.files[0]);
  }

  return (
    <div className={`cover-image-uploader${dragging ? " is-dragging" : ""}`}
      onDragEnter={(event) => { event.preventDefault(); setDragging(true); }}
      onDragOver={(event) => { event.preventDefault(); setDragging(true); }}
      onDragLeave={(event) => {
        if (!event.currentTarget.contains(event.relatedTarget as Node | null)) setDragging(false);
      }}
      onDrop={onDrop}
      aria-label={`${label} upload`} data-cover-uploading={uploading}>
      <input type="hidden" name={name} value={value} />
      {value ? <img className="cover-image-preview" src={value} alt={`${label} preview`} /> : <UploadCloud size={28} aria-hidden="true" />}
      <p>{uploading ? "Uploading image…" : value ? "Drop a replacement image or choose another file." : "Drop an image here or choose a file."}</p>
      <div className="cover-image-actions">
        <label className="button" htmlFor={inputId}>{uploading ? "Uploading…" : "Choose image"}
          <input id={inputId} className="upload-file-input" type="file" accept="image/jpeg,image/png,image/webp,image/avif"
            disabled={uploading} onChange={(event) => { void upload(event.target.files?.[0]); event.target.value = ""; }} />
        </label>
        {value && <button className="table-action" type="button" disabled={uploading} onClick={() => onChange("")}>Remove image</button>}
      </div>
      {error && <Notice error={error} />}
    </div>
  );
}

function UploadPage() {
  return (
    <AdminPage title="Upload Photos">
      <PhotoUploadPanel />
      <p className="admin-help">New uploads are saved as drafts. Publish them from <Link to="/admin/photographs">Photographs</Link>.</p>
    </AdminPage>
  );
}

function TrashPage() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [loading, setLoading] = useState(true);
  const [busyId, setBusyId] = useState("");
  const [emptying, setEmptying] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function loadTrash() {
    const result = await api<{ items: Photo[] }>("/api/admin/trash");
    setPhotos(result.items);
  }

  useEffect(() => {
    api<{ items: Photo[] }>("/api/admin/trash")
      .then((result) => setPhotos(result.items))
      .catch((loadError) => setError(messageFrom(loadError)))
      .finally(() => setLoading(false));
  }, []);

  async function restorePhoto(photo: Photo) {
    setError("");
    setSuccess("");
    setBusyId(photo.id);
    try {
      await api(`/api/admin/trash/${photo.id}/restore`, { method: "PATCH", body: "{}" });
      setSuccess(`Restored "${photo.title}" to drafts.`);
      await loadTrash();
    } catch (restoreError) {
      setError(messageFrom(restoreError));
    } finally {
      setBusyId("");
    }
  }

  async function deletePermanently(photo: Photo) {
    if (!window.confirm(`Permanently delete "${photo.title}"? This removes the image files and cannot be undone.`)) return;
    setError("");
    setSuccess("");
    setBusyId(photo.id);
    try {
      await api(`/api/admin/trash/${photo.id}`, { method: "DELETE" });
      setSuccess(`Permanently deleted "${photo.title}".`);
      await loadTrash();
    } catch (deleteError) {
      setError(messageFrom(deleteError));
    } finally {
      setBusyId("");
    }
  }

  async function emptyTrash() {
    if (!window.confirm(`Permanently delete all ${photos.length} trashed photograph${photos.length === 1 ? "" : "s"}? This cannot be undone.`)) return;
    setError("");
    setSuccess("");
    setEmptying(true);
    try {
      const result = await api<{ deleted: number }>("/api/admin/trash", { method: "DELETE" });
      setSuccess(`Permanently deleted ${result.deleted} photograph${result.deleted === 1 ? "" : "s"}.`);
      await loadTrash();
    } catch (emptyError) {
      setError(messageFrom(emptyError));
    } finally {
      setEmptying(false);
    }
  }

  return (
    <AdminPage
      title="Trash"
      actions={photos.length > 0 ? (
        <button type="button" className="button danger-button" disabled={emptying || Boolean(busyId)} onClick={emptyTrash}>
          {emptying ? "Emptying…" : "Empty trash"}
        </button>
      ) : undefined}
    >
      <Notice error={error} success={success} />
      {loading ? <p>Loading trash…</p> : photos.length ? (
        <div className="admin-table">
          <div className="admin-table-scroll">
            <table>
              <thead><tr><th>Image</th><th>Title</th><th>Trashed</th><th>Actions</th></tr></thead>
              <tbody>{photos.map((photo) => (
                <tr key={photo.id}>
                  <td><img src={photo.thumbnailUrl} alt="" /></td>
                  <td>{photo.title}</td>
                  <td>{photo.deletedAt ? new Date(photo.deletedAt).toLocaleString() : "—"}</td>
                  <td className="admin-actions">
                    <button type="button" disabled={emptying || busyId === photo.id} onClick={() => restorePhoto(photo)}>Restore</button>
                    <button type="button" className="danger-action" disabled={emptying || busyId === photo.id} onClick={() => deletePermanently(photo)}>Delete permanently</button>
                  </td>
                </tr>
              ))}</tbody>
            </table>
          </div>
        </div>
      ) : (
        <div className="admin-table"><p className="admin-empty">Trash is empty.</p></div>
      )}
      <p className="admin-help">Trashed photographs are removed from the website. Restoring returns them as drafts; deleting permanently removes them and their image files from the server.</p>
    </AdminPage>
  );
}

function CategoriesPage() {
  const [categories, setCategories] = useState<Category[]>([]);
  const [editing, setEditing] = useState<Category | null>(null);
  const [coverUrl, setCoverUrl] = useState("");
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  async function load() {
    const response = await api<{ items: Category[] }>("/api/categories");
    setCategories(response.items);
  }

  useEffect(() => {
    api<{ items: Category[] }>("/api/categories")
      .then((response) => setCategories(response.items))
      .catch((loadError) => setError(messageFrom(loadError)));
  }, []);

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const body = {
      name: String(values.get("name") || ""),
      coverUrl: String(values.get("coverUrl") || "") || null,
    };
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await api(editing ? `/api/categories/${editing.id}` : "/api/categories", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      setEditing(null);
      setCoverUrl("");
      setSuccess(editing ? "Category updated." : "Category created.");
      await load();
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function remove(category: Category) {
    if (!window.confirm(`Delete category "${category.name}"?`)) return;
    setError("");
    try {
      await api(`/api/categories/${category.id}`, { method: "DELETE" });
      setSuccess("Category deleted.");
      await load();
    } catch (removeError) {
      setError(messageFrom(removeError));
    }
  }

  return (
    <AdminPage title="Categories">
      <Notice error={error} success={success} />
      <section className="admin-editor">
        <h2>{editing ? "Edit category" : "Add a category"}</h2>
        <SettingsEditor key={editing?.id || "new"} onSubmit={save} saving={saving}>
          <label>Name<input name="name" defaultValue={editing?.name || ""} required maxLength={80} /></label>
          <label>Cover image</label><ImageUploadField name="coverUrl" label="Cover image" value={coverUrl} onChange={setCoverUrl} />
          {editing && <button type="button" className="table-action" onClick={() => { setEditing(null); setCoverUrl(""); }}>Cancel edit</button>}
        </SettingsEditor>
      </section>
      <section className="admin-table">
        <div className="table-heading"><h2>All categories</h2></div>
        {categories.length ? <div className="admin-table-scroll"><table><thead><tr><th>Name</th><th>Slug</th><th>Photographs</th><th>Actions</th></tr></thead><tbody>
          {categories.map((category) => <tr key={category.id}><td>{category.name}</td><td>{category.slug}</td><td>{category._count?.photographs ?? 0}</td><td className="admin-actions"><button onClick={() => { setEditing(category); setCoverUrl(uploadedImage(category.coverUrl)); setSuccess(""); }}>Edit</button><button onClick={() => remove(category)}>Delete</button></td></tr>)}
        </tbody></table></div> : <p className="admin-empty">No categories yet.</p>}
      </section>
    </AdminPage>
  );
}

function CollectionsPage() {
  const [collections, setCollections] = useState<Collection[]>([]);
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [editing, setEditing] = useState<Collection | null>(null);
  const [coverUrl, setCoverUrl] = useState("");
  const [selectedPhotoIds, setSelectedPhotoIds] = useState<string[]>([]);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  const [saving, setSaving] = useState(false);

  async function loadCollections() {
    const response = await api<{ items: Collection[] }>("/api/collections");
    setCollections(response.items);
  }

  useEffect(() => {
    api<{ items: Collection[] }>("/api/collections")
      .then((response) => setCollections(response.items))
      .catch((loadError) => setError(messageFrom(loadError)));
    api<{ items: Photo[] }>("/api/admin/photos?pageSize=100").then(({ items }) => setPhotos(items)).catch((loadError) => setError(messageFrom(loadError)));
  }, []);

  function editCollection(collection: Collection) {
    setEditing(collection);
    setCoverUrl(uploadedImage(collection.coverUrl));
    setSelectedPhotoIds(collection.photographs.map((item) => item.photographId));
    setSuccess("");
  }

  function resetForm() {
    setEditing(null);
    setCoverUrl("");
    setSelectedPhotoIds([]);
  }

  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    const body = {
      name: String(values.get("name") || ""),
      description: String(values.get("description") || "") || null,
      coverUrl: String(values.get("coverUrl") || "") || null,
      published: values.get("published") === "on",
      photoIds: selectedPhotoIds,
    };
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await api(editing ? `/api/collections/${editing.id}` : "/api/collections", {
        method: editing ? "PUT" : "POST",
        body: JSON.stringify(body),
      });
      resetForm();
      setSuccess(editing ? "Collection updated." : "Collection created.");
      await loadCollections();
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function remove(collection: Collection) {
    if (!window.confirm(`Delete collection "${collection.name}"?`)) return;
    setError("");
    try {
      await api(`/api/collections/${collection.id}`, { method: "DELETE" });
      setSuccess("Collection deleted.");
      await loadCollections();
    } catch (removeError) {
      setError(messageFrom(removeError));
    }
  }

  return (
    <AdminPage title="Collections">
      <Notice error={error} success={success} />
      <section className="admin-editor">
        <h2>{editing ? "Edit collection" : "Create a collection"}</h2>
        <SettingsEditor key={editing?.id || "new"} onSubmit={save} saving={saving}>
          <label>Name<input name="name" defaultValue={editing?.name || ""} required maxLength={120} /></label>
          <label>Description<textarea name="description" defaultValue={editing?.description || ""} /></label>
          <label>Cover image</label><ImageUploadField name="coverUrl" label="Cover image" value={coverUrl} onChange={setCoverUrl} />
          <label>Photographs<select multiple value={selectedPhotoIds} onChange={(event) => setSelectedPhotoIds(Array.from(event.target.selectedOptions, (option) => option.value))}>{photos.map((photo) => <option key={photo.id} value={photo.id}>{photo.title}</option>)}</select></label>
          <label className="admin-checkbox"><input type="checkbox" name="published" defaultChecked={editing?.published || false} /> Publish collection</label>
          {editing && <button type="button" className="table-action" onClick={resetForm}>Cancel edit</button>}
        </SettingsEditor>
      </section>
      <section className="admin-table">
        <div className="table-heading"><h2>All collections</h2></div>
        {collections.length ? <div className="admin-table-scroll"><table><thead><tr><th>Name</th><th>Photographs</th><th>Status</th><th>Actions</th></tr></thead><tbody>
          {collections.map((collection) => <tr key={collection.id}><td>{collection.name}</td><td>{collection.photographs.length}</td><td>{collection.published ? "Published" : "Draft"}</td><td className="admin-actions"><button onClick={() => editCollection(collection)}>Edit</button><button onClick={() => remove(collection)}>Delete</button></td></tr>)}
        </tbody></table></div> : <p className="admin-empty">No collections yet.</p>}
      </section>
    </AdminPage>
  );
}

function MediaPage() {
  const [items, setItems] = useState<MediaItem[]>([]);
  const [search, setSearch] = useState("");
  const [error, setError] = useState("");

  useEffect(() => {
    api<{ items: MediaItem[] }>("/api/admin/media").then(({ items: media }) => setItems(media)).catch((loadError) => setError(messageFrom(loadError)));
  }, []);

  const filtered = items.filter((item) => `${item.title} ${item.originalName || ""}`.toLowerCase().includes(search.toLowerCase()));

  return (
    <AdminPage title="Media Library">
      <Notice error={error} />
      <div className="admin-toolbar"><input aria-label="Search media" placeholder="Search media" value={search} onChange={(event) => setSearch(event.target.value)} /><Link className="button" to="/admin/upload">Upload photos</Link></div>
      {filtered.length ? <div className="media-grid">{filtered.map((item) => <article className="media-card" key={item.id}>
        <img src={item.thumbnailUrl} alt={item.title} loading="lazy" />
        <div><strong>{item.originalName || item.title}</strong><span>{item.mimeType} · {Math.ceil((item.sizeBytes || 0) / 1024)} KB</span><Link to={`/admin/photographs?edit=${item.id}`}>Edit photograph</Link></div>
      </article>)}</div> : <p className="admin-empty">{items.length ? "No media matches your search." : "No uploaded media yet."}</p>}
    </AdminPage>
  );
}

function MessagesPage() {
  const [messages, setMessages] = useState<Message[]>([]);
  const [error, setError] = useState("");

  async function load() {
    const response = await api<{ items: Message[] }>("/api/admin/messages");
    setMessages(response.items);
  }

  useEffect(() => {
    api<{ items: Message[] }>("/api/admin/messages")
      .then((response) => setMessages(response.items))
      .catch((loadError) => setError(messageFrom(loadError)));
  }, []);

  async function markRead(message: Message) {
    setError("");
    try {
      await api(`/api/admin/messages/${message.id}`, { method: "PATCH", body: JSON.stringify({ read: !message.read }) });
      await load();
    } catch (updateError) {
      setError(messageFrom(updateError));
    }
  }

  async function remove(message: Message) {
    if (!window.confirm(`Delete the message from ${message.name}?`)) return;
    setError("");
    try {
      await api(`/api/admin/messages/${message.id}`, { method: "DELETE" });
      await load();
    } catch (deleteError) {
      setError(messageFrom(deleteError));
    }
  }

  return (
    <AdminPage title="Messages">
      <Notice error={error} />
      {messages.length ? <div className="message-list">{messages.map((message) => <article className={message.read ? "message-card" : "message-card unread"} key={message.id}>
        <header><div><h2>{message.subject || "No subject"}</h2><p>{message.name} · <a href={`mailto:${message.email}`}>{message.email}</a></p></div><time>{new Date(message.createdAt).toLocaleString()}</time></header>
        <p>{message.message}</p>
        <div className="admin-actions"><button onClick={() => markRead(message)}>{message.read ? "Mark unread" : "Mark read"}</button><button onClick={() => remove(message)}>Delete</button></div>
      </article>)}</div> : <p className="admin-empty">Your inbox is empty.</p>}
    </AdminPage>
  );
}

async function getSettings() {
  const response = await api<{ settings: Partial<Settings> }>("/api/settings");
  return { ...emptySettings, ...response.settings, seoImageUrl: uploadedImage(response.settings.seoImageUrl) || null };
}

async function saveSettings(settings: Settings) {
  const response = await api<{ settings: Settings }>("/api/settings", { method: "PUT", body: JSON.stringify({ ...settings, seoImageUrl: uploadedImage(settings.seoImageUrl) || null }) });
  return { ...emptySettings, ...response.settings };
}

function WebsiteContentPage() {
  const [settings, setSettings] = useState<Settings>(emptySettings);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    getSettings().then(setSettings).catch((loadError) => setError(messageFrom(loadError))).finally(() => setLoading(false));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveSettings({
        ...settings,
        tagline: String(values.get("tagline") || ""),
        aboutText: String(values.get("aboutText") || ""),
      });
      setSettings(saved);
      setSuccess("Website content saved.");
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminPage title="Website Content">
      <Notice error={error} success={success} />
      {loading ? <p>Loading content…</p> : <SettingsEditor onSubmit={submit} saving={saving}>
        <label>Tagline<input name="tagline" defaultValue={settings.tagline ?? ""} maxLength={200} /></label>
        <label>About page content<textarea name="aboutText" defaultValue={settings.aboutText ?? ""} rows={10} /></label>
      </SettingsEditor>}
      <FaqEditor />
    </AdminPage>
  );
}

type FaqContent = { heading: string; enabled: boolean; items: Array<{ q: string; a: string; enabled: boolean }> };
function FaqEditor() {
  const [content, setContent] = useState<FaqContent | null>(null);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");
  useEffect(() => { api<FaqContent>("/api/admin/faqs").then(setContent).catch(e => setError(messageFrom(e))); }, []);
  function changeItem(index: number, patch: Partial<FaqContent["items"][number]>) {
    setContent(c => c && ({ ...c, items: c.items.map((item, i) => i === index ? { ...item, ...patch } : item) }));
  }
  function move(index: number, offset: number) {
    setContent(c => {
      if (!c || index + offset < 0 || index + offset >= c.items.length) return c;
      const items = [...c.items];
      [items[index], items[index + offset]] = [items[index + offset], items[index]];
      return { ...c, items };
    });
  }
  async function save(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    if (!content || saving) return;
    setSaving(true); setError(""); setSuccess("");
    try {
      setContent(await api<FaqContent>("/api/admin/faqs", { method: "PUT", body: JSON.stringify(content) }));
      setSuccess("FAQs saved.");
    } catch (e) { setError(messageFrom(e)); } finally { setSaving(false); }
  }
  return <section className="admin-editor">
    <h2>Frequently asked questions</h2>
    <Notice error={error} success={success} />
    {!content ? <p>{error ? "Unable to load FAQs." : "Loading FAQs…"}</p> :
      <form className="admin-form" onSubmit={save}>
        <fieldset disabled={saving} style={{ border: 0, padding: 0, minWidth: 0 }}>
          <label>Section heading<input required maxLength={160} value={content.heading} onChange={e => setContent({ ...content, heading: e.target.value })} /></label>
          <label className="admin-checkbox"><input type="checkbox" checked={content.enabled} onChange={e => setContent({ ...content, enabled: e.target.checked })} /> Show FAQ section</label>
          {content.items.map((item, index) => <section className="admin-editor" key={index}>
            <h3>Question {index + 1}</h3>
            <label>Question<input required maxLength={300} value={item.q} onChange={e => changeItem(index, { q: e.target.value })} /></label>
            <label>Answer<textarea required maxLength={5000} rows={4} value={item.a} onChange={e => changeItem(index, { a: e.target.value })} /></label>
            <label className="admin-checkbox"><input type="checkbox" checked={item.enabled} onChange={e => changeItem(index, { enabled: e.target.checked })} /> Published</label>
            <div className="admin-actions">
              <button type="button" disabled={index === 0} onClick={() => move(index, -1)}>Move up</button>
              <button type="button" disabled={index === content.items.length - 1} onClick={() => move(index, 1)}>Move down</button>
              <button type="button" onClick={() => { if (window.confirm("Remove this FAQ?")) setContent({ ...content, items: content.items.filter((_, i) => i !== index) }); }}>Delete</button>
            </div>
          </section>)}
          <button type="button" className="table-action" disabled={content.items.length >= 100} onClick={() => setContent({ ...content, items: [...content.items, { q: "", a: "", enabled: true }] })}>+ Add FAQ</button>
        </fieldset>
        <button className="button" disabled={saving}>{saving ? "Saving…" : "Save FAQs"}</button>
      </form>}
  </section>;
}

function SeoPage() {
  const [settings, setSettings] = useState<Settings>(emptySettings);
  const [seoImageUrl, setSeoImageUrl] = useState("");
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  useEffect(() => {
    getSettings().then((loadedSettings) => {
      setSettings(loadedSettings);
      setSeoImageUrl(uploadedImage(loadedSettings.seoImageUrl));
    }).catch((loadError) => setError(messageFrom(loadError))).finally(() => setLoading(false));
  }, []);

  async function submit(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveSettings({
        ...settings,
        seoTitle: String(values.get("seoTitle") || ""),
        seoDescription: String(values.get("seoDescription") || ""),
        seoKeywords: String(values.get("seoKeywords") || ""),
        seoImageUrl: seoImageUrl || null,
      });
      setSettings(saved);
      setSeoImageUrl(uploadedImage(saved.seoImageUrl));
      setSuccess("SEO settings saved.");
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  return (
    <AdminPage title="SEO Settings">
      <Notice error={error} success={success} />
      {loading ? <p>Loading SEO settings…</p> : <SettingsEditor onSubmit={submit} saving={saving}>
        <label>Page title<input name="seoTitle" defaultValue={settings.seoTitle ?? ""} maxLength={160} /></label>
        <label>Meta description<textarea name="seoDescription" defaultValue={settings.seoDescription ?? ""} maxLength={320} rows={4} /></label>
        <label>Keywords<input name="seoKeywords" defaultValue={settings.seoKeywords ?? ""} maxLength={500} placeholder="nature, photography, wildlife" /></label>
        <label>Social sharing image</label><ImageUploadField name="seoImageUrl" label="Social sharing image" value={seoImageUrl} onChange={setSeoImageUrl} />
        <p className="admin-help">These values update the document title, search description, and social-sharing metadata.</p>
      </SettingsEditor>}
    </AdminPage>
  );
}

function SiteSettingsPage() {
  const [settings, setSettings] = useState<Settings>(emptySettings);
  const [socials, setSocials] = useState<SocialLink[]>([]);
  const [editingSocial, setEditingSocial] = useState<SocialLink | null>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [error, setError] = useState("");
  const [success, setSuccess] = useState("");

  async function loadSocials() {
    const response = await api<{ socials: SocialLink[] }>("/api/settings");
    setSocials(response.socials);
  }

  useEffect(() => {
    Promise.all([getSettings(), api<{ socials: SocialLink[] }>("/api/settings")])
      .then(([loadedSettings, response]) => {
        setSettings(loadedSettings);
        setSocials(response.socials);
      })
      .catch((loadError) => setError(messageFrom(loadError)))
      .finally(() => setLoading(false));
  }, []);

  async function submitSettings(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      const saved = await saveSettings({
        ...settings,
        siteName: String(values.get("siteName") || ""),
        contactEmail: String(values.get("contactEmail") || "") || null,
      });
      setSettings(saved);
      setSuccess("Site settings saved.");
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function submitSocial(event: FormEvent<HTMLFormElement>) {
    event.preventDefault();
    const values = new FormData(event.currentTarget);
    setSaving(true);
    setError("");
    setSuccess("");
    try {
      await api(editingSocial ? `/api/social-links/${editingSocial.id}` : "/api/social-links", {
        method: editingSocial ? "PUT" : "POST",
        body: JSON.stringify({
          platform: String(values.get("platform") || ""),
          url: String(values.get("url") || ""),
          position: Number(values.get("position") || 0),
        }),
      });
      setEditingSocial(null);
      setSuccess(editingSocial ? "Social link updated." : "Social link added.");
      await loadSocials();
    } catch (saveError) {
      setError(messageFrom(saveError));
    } finally {
      setSaving(false);
    }
  }

  async function removeSocial(item: SocialLink) {
    if (!window.confirm(`Delete the ${item.platform} link?`)) return;
    setError("");
    try {
      await api(`/api/social-links/${item.id}`, { method: "DELETE" });
      setSuccess("Social link deleted.");
      await loadSocials();
    } catch (deleteError) {
      setError(messageFrom(deleteError));
    }
  }

  return (
    <AdminPage title="Site Settings">
      <Notice error={error} success={success} />
      {loading ? <p>Loading settings…</p> : <>
        <section className="admin-editor">
          <h2>General</h2>
          <SettingsEditor onSubmit={submitSettings} saving={saving}>
            <label>Site name<input name="siteName" defaultValue={settings.siteName} required maxLength={120} /></label>
            <label>Contact email<input name="contactEmail" type="email" defaultValue={settings.contactEmail ?? ""} /></label>
          </SettingsEditor>
        </section>
        <section className="admin-editor">
          <h2>{editingSocial ? "Edit social link" : "Add social link"}</h2>
          <SettingsEditor key={editingSocial?.id || "new"} onSubmit={submitSocial} saving={saving}>
            <label>Platform<input name="platform" defaultValue={editingSocial?.platform || ""} required maxLength={40} placeholder="Instagram" /></label>
            <label>HTTPS URL<input name="url" type="url" pattern="https://.+" defaultValue={secureUrl(editingSocial?.url)} required placeholder="https://…" /></label>
            <label>Position<input name="position" type="number" min="0" defaultValue={editingSocial?.position ?? socials.length} /></label>
            {editingSocial && <button type="button" className="table-action" onClick={() => setEditingSocial(null)}>Cancel edit</button>}
          </SettingsEditor>
          <p className="admin-help">Use “Instagram” or “TikTok” as the platform name to show its follow card on the Contact page.</p>
        </section>
        <section className="admin-table">
          <div className="table-heading"><h2>Social links</h2></div>
          {socials.length ? <div className="admin-table-scroll"><table><thead><tr><th>Platform</th><th>URL</th><th>Position</th><th>Actions</th></tr></thead><tbody>
            {socials.map((item) => <tr key={item.id}><td>{item.platform}</td><td>{secureUrl(item.url) ? <a href={item.url} target="_blank" rel="noreferrer">{item.url}</a> : <span className="form-error">Insecure URL — edit to use HTTPS</span>}</td><td>{item.position}</td><td className="admin-actions"><button onClick={() => setEditingSocial(item)}>Edit</button><button onClick={() => removeSocial(item)}>Delete</button></td></tr>)}
          </tbody></table></div> : <p className="admin-empty">No social links configured.</p>}
        </section>
      </>}
    </AdminPage>
  );
}

export default Admin;
