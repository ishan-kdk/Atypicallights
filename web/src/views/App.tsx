import { useEffect, useState } from "react";
import type { FormEvent } from "react";
import { BrowserRouter, Link, Navigate, Route, Routes, useLocation, useNavigate, useParams } from "react-router-dom";
import { ArrowLeft, ArrowRight, ArrowUpRight, Camera, ChevronLeft, ChevronRight, Image as ImageIcon, Menu, Music2, Pause, Play, X } from "lucide-react";
import { api } from "../utils/api";
import Admin from "./Admin";

type Photo = {
  id: string; title: string; slug: string; description?: string; altText?: string;
  location?: string; camera?: string; lens?: string; captureDate?: string;
  status: "DRAFT" | "PUBLISHED" | "TRASHED"; featured: boolean;
  displayUrl: string; thumbnailUrl: string; width?: number; height?: number;
};

function Shell({ children }: { children: React.ReactNode }) {
  const [open, setOpen] = useState(false);
  const [siteName, setSiteName] = useState("ATYPICAL LIGHTS");
  const [tagline, setTagline] = useState("Nature, observed.");
  const [socials, setSocials] = useState<Array<{ id: string; platform: string; url: string }>>([]);

  useEffect(() => {
    api<{ settings: { siteName?: string; tagline?: string | null }; socials: Array<{ id: string; platform: string; url: string }> }>("/api/settings")
      .then(({ settings, socials: links }) => {
        setSiteName(settings.siteName || "ATYPICAL LIGHTS");
        setTagline(settings.tagline || "Nature, observed.");
        setSocials(links);
      })
      .catch((error) => console.error("Failed to load public site settings.", error));
  }, []);

  return (
    <div className="site">
      <header className="nav">
        <Link className="wordmark" to="/">{siteName}</Link>
        <button className="menu-button" aria-label="Toggle menu" onClick={() => setOpen(!open)}>{open ? <X /> : <Menu />}</button>
        <nav className={open ? "nav-links open" : "nav-links"}>
          <Link to="/gallery" onClick={() => setOpen(false)}>Gallery</Link>
          <Link to="/collections" onClick={() => setOpen(false)}>Collections</Link>
          <Link to="/about" onClick={() => setOpen(false)}>About</Link>
          <Link to="/contact" onClick={() => setOpen(false)}>Contact</Link>
        </nav>
      </header>
      <main>{children}</main>
      <footer><span>{siteName}</span><span>{tagline}</span>{socials.filter((social) => social.url.startsWith("https://")).map((social) => <a key={social.id} href={social.url} target="_blank" rel="noreferrer">{social.platform}</a>)}</footer>
    </div>
  );
}

function Home() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [currentSlide, setCurrentSlide] = useState(0);
  const [slideDirection, setSlideDirection] = useState<"next" | "previous">("next");
  const [isPlaying, setIsPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  useEffect(() => { api<{items: Photo[]}>("/api/photos?pageSize=12").then(d => setPhotos(d.items)).catch(() => setPhotos([])); }, []);
  useEffect(() => {
    if (!isPlaying || photos.length < 2) return;
    const timer = window.setInterval(() => {
      setSlideDirection("next");
      setCurrentSlide((slide) => (slide + 1) % photos.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [isPlaying, photos.length]);
  function moveSlide(direction: "next" | "previous") {
    setSlideDirection(direction);
    setCurrentSlide((slide) => (slide + (direction === "next" ? 1 : photos.length - 1)) % photos.length);
  }
  const activeSlide = photos.length ? currentSlide % photos.length : 0;
  const activePhoto = photos[activeSlide];
  return (
    <Shell>
      <section className="hero" aria-label="Featured photographs" aria-roledescription="carousel">
        <div className="hero-mark"><span>01</span><span>Nature photography</span></div>
        {activePhoto ? <img key={activePhoto.id} className={`hero-slide hero-slide-${slideDirection}`} src={activePhoto.displayUrl} alt={activePhoto.altText || activePhoto.title} /> : <div className="hero-placeholder"><ImageIcon size={42} /><span>No photographs published yet</span></div>}
        <div className="hero-copy">
          <p>Field notes and quiet encounters</p>
          <h1>Finding wonder<br />in the overlooked.</h1>
        </div>
        {photos.length > 1 && <div className="hero-controls">
          <div className="hero-dots" aria-label="Choose a photograph">
            {photos.map((photo, index) => <button key={photo.id} type="button" className={index === activeSlide ? "is-active" : ""}
              aria-label={`Show photograph ${index + 1} of ${photos.length}`} aria-current={index === activeSlide ? "true" : undefined}
              onClick={() => { setSlideDirection(index >= activeSlide ? "next" : "previous"); setCurrentSlide(index); }} />)}
          </div>
          <button type="button" aria-label="Previous photograph" onClick={() => moveSlide("previous")}><ChevronLeft size={18} /></button>
          <span className="hero-slide-count" aria-live="polite">{String(activeSlide + 1).padStart(2, "0")} / {String(photos.length).padStart(2, "0")}</span>
          <button type="button" aria-label="Next photograph" onClick={() => moveSlide("next")}><ChevronRight size={18} /></button>
          <button type="button" aria-label={isPlaying ? "Pause slideshow" : "Play slideshow"} onClick={() => setIsPlaying((playing) => !playing)}>
            {isPlaying ? <Pause size={16} /> : <Play size={16} />}
          </button>
        </div>}
      </section>
      <section className="intro">
        <p className="eyebrow">The portfolio</p>
        <h2>Nature photography shaped by patience, place, and light.</h2>
        <Link className="text-link" to="/gallery">Explore the gallery <ArrowRight size={16} /></Link>
      </section>
      {photos.length > 0 && <section className="photo-section">
        <div className="section-heading"><p className="eyebrow">Selected work</p><h2>Recent observations</h2></div>
        <div className="masonry">{photos.map(photo => <Link className="photo-card" key={photo.id} to={`/photo/${photo.slug}`}><img loading="lazy" src={photo.thumbnailUrl} alt={photo.altText || photo.title} /><div><h3>{photo.title}</h3><span>View photograph</span></div></Link>)}</div>
      </section>}
      <section className="cta"><p className="eyebrow">Commissions & enquiries</p><h2>Let’s create something<br />connected to the wild.</h2><Link className="button" to="/contact">Get in touch</Link></section>
    </Shell>
  );
}

function Gallery() {
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");
  useEffect(() => {
    api<{items: Photo[]}>(`/api/photos?pageSize=100&search=${encodeURIComponent(search)}&sort=${sort}`).then(d => setPhotos(d.items)).catch(() => setPhotos([]));
  }, [search, sort]);
  return <Shell><section className="page-head"><p className="eyebrow">Archive</p><h1>Gallery</h1></section><div className="gallery-tools"><input aria-label="Search photographs" value={search} onChange={e => setSearch(e.target.value)} placeholder="Search photographs" /><select value={sort} onChange={e => setSort(e.target.value)}><option value="newest">Newest</option><option value="oldest">Oldest</option><option value="featured">Featured</option></select></div>{photos.length ? <div className="masonry gallery-grid">{photos.map(photo => <Link className="photo-card" key={photo.id} to={`/photo/${photo.slug}`}><img loading="lazy" src={photo.thumbnailUrl} alt={photo.altText || photo.title} /><div><h3>{photo.title}</h3></div></Link>)}</div> : <div className="empty-state"><ImageIcon /><h2>No photographs found</h2><p>Published photographs will appear here.</p></div>}</Shell>;
}

function PhotoDetail() {
  const { id } = useParams();
  const [photo, setPhoto] = useState<Photo | null>(null);
  useEffect(() => { if (id) api<{item: Photo}>(`/api/photos/${id}`).then(d => setPhoto(d.item)).catch(() => setPhoto(null)); }, [id]);
  if (!photo) return <Shell><div className="empty-state"><h1>Photograph not found</h1></div></Shell>;
  return <Shell><article className="detail"><Link className="back-link" to="/gallery"><ArrowLeft size={16} /> Gallery</Link><div className="detail-image"><img src={photo.displayUrl} alt={photo.altText || photo.title} /></div><div className="detail-copy"><p className="eyebrow">Field record</p><h1>{photo.title}</h1>{photo.description && <p className="description">{photo.description}</p>}<dl>{photo.location && <><dt>Location</dt><dd>{photo.location}</dd></>}{photo.camera && <><dt>Camera</dt><dd>{photo.camera}</dd></>}{photo.lens && <><dt>Lens</dt><dd>{photo.lens}</dd></>}{photo.captureDate && <><dt>Captured</dt><dd>{new Date(photo.captureDate).toLocaleDateString()}</dd></>}</dl></div></article></Shell>;
}

function Collections() {
  const [items, setItems] = useState<any[]>([]);
  useEffect(() => { api<{items:any[]}>("/api/collections").then(d => setItems(d.items)).catch(() => setItems([])); }, []);
  return <Shell><section className="page-head"><p className="eyebrow">Stories by place</p><h1>Collections</h1></section>{items.length ? <div className="collection-grid">{items.map((item) => <article key={item.id} className="collection-card">{item.coverUrl?.startsWith("/uploads/") ? <img src={item.coverUrl} alt="" /> : <div className="hero-placeholder" />}<p>{item.description}</p><h2>{item.name}</h2></article>)}</div> : <div className="empty-state"><h2>No collections yet</h2><p>Collections will appear once published.</p></div>}</Shell>;
}

function About() {
  const [aboutText, setAboutText] = useState("");
  const [error, setError] = useState("");
  useEffect(() => {
    api<{ settings: { aboutText?: string | null } }>("/api/settings")
      .then(({ settings }) => setAboutText(settings.aboutText || ""))
      .catch((loadError) => setError(loadError instanceof Error ? loadError.message : "Unable to load website content."));
  }, []);
  const paragraphs = aboutText.split(/\n{2,}/).filter(Boolean);
  return <Shell><section className="editorial"><p className="eyebrow">About</p><h1>Attentive to the<br />quiet details.</h1>{error && <p className="form-error" role="status">{error}</p>}<div className="editorial-body">{paragraphs.length ? paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>) : <><p>ATYPICAL LIGHTS is an independent nature photography practice focused on the patterns, scale, and fleeting light found in the natural world.</p><p>Each photograph begins with observation: time spent in a place, learning its rhythms, and waiting for a scene to reveal itself.</p></>}</div></section></Shell>;
}

function Contact() {
  const [sent, setSent] = useState(false);
  const [error, setError] = useState("");
  const [contactEmail, setContactEmail] = useState("");
  const [socials, setSocials] = useState<Array<{ platform: string; url: string }>>([]);
  useEffect(() => {
    api<{ settings: { contactEmail?: string | null }; socials: Array<{ platform: string; url: string }> }>("/api/settings")
      .then(({ settings, socials: links }) => {
        setContactEmail(settings.contactEmail || "");
        setSocials(links);
      })
      .catch((loadError) => console.error("Failed to load contact settings.", loadError));
  }, []);
  const instagramUrl = socials.find((social) => /^insta(?:gram)?$/i.test(social.platform.trim()) && social.url.startsWith("https://"))?.url;
  const tiktokUrl = socials.find((social) => /^tik[\s-]?tok$/i.test(social.platform.trim()) && social.url.startsWith("https://"))?.url;
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try { await api("/api/contact", { method: "POST", body: JSON.stringify(data) }); setSent(true); } catch (err) { setError((err as Error).message); }
  }
  const followCards = [
    { name: "Instagram", detail: "Visual notes from the field", url: instagramUrl, icon: <Camera size={24} aria-hidden="true" />, style: "instagram" },
    { name: "TikTok", detail: "Short moments from the wild", url: tiktokUrl, icon: <Music2 size={24} aria-hidden="true" />, style: "tiktok" },
  ];
  return <Shell><section className="contact-page">
    <div><p className="eyebrow">Enquiries</p><h1>Start a conversation.</h1><p>For print requests, commissions, licensing, or field collaborations, send a note.</p>{contactEmail && <p><a href={`mailto:${contactEmail}`}>{contactEmail}</a></p>}</div>
    {sent ? <div className="success"><h2>Message received.</h2><p>Thank you for reaching out.</p></div> : <form className="contact-form" onSubmit={submit}><label>Name<input name="name" required minLength={2} /></label><label>Email<input name="email" type="email" required /></label><label>Subject<input name="subject" /></label><label>Message<textarea name="message" required minLength={10} /></label>{error && <p className="form-error">{error}</p>}<button className="button" type="submit">Send message</button></form>}
    <section className="contact-social" aria-labelledby="contact-social-title">
      <div className="contact-social-heading"><p className="eyebrow">Out in the field</p><h2 id="contact-social-title">Follow along.</h2><p>Field notes, small discoveries, and glimpses behind the photographs.</p></div>
      <div className="social-card-grid">{followCards.map((card) => card.url
        ? <a className={`social-card social-card-${card.style}`} href={card.url} key={card.name} target="_blank" rel="noreferrer">
          <span className="social-card-icon">{card.icon}</span><span className="social-card-copy"><span>{card.name}</span><strong>{card.detail}</strong><small>Follow on {card.name}</small></span><ArrowUpRight size={18} aria-hidden="true" />
        </a>
        : <div className={`social-card social-card-${card.style} is-coming-soon`} key={card.name}>
          <span className="social-card-icon">{card.icon}</span><span className="social-card-copy"><span>{card.name}</span><strong>{card.detail}</strong><small>Profile coming soon</small></span>
        </div>)}</div>
    </section>
  </section></Shell>;
}

function AdminLogin() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setError("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try { await api("/api/auth/login", { method: "POST", body: JSON.stringify(data) }); navigate("/admin"); } catch (err) { setError((err as Error).message); }
  }
  return <main className="login-page"><form className="login-card" onSubmit={submit}><Link className="wordmark" to="/">ATYPICAL <span>LIGHTS</span></Link><p className="eyebrow">Private administration</p><h1>Welcome back.</h1><label>Email<input name="email" type="email" autoComplete="username" required /></label><label>Password<input name="password" type="password" autoComplete="current-password" required /></label>{error && <p className="form-error">{error}</p>}<button className="button" type="submit">Sign in</button></form></main>;
}

export default function App() {
  return <BrowserRouter><SiteMetadata /><Routes><Route path="/" element={<Home />} /><Route path="/gallery" element={<Gallery />} /><Route path="/photo/:id" element={<PhotoDetail />} /><Route path="/collections" element={<Collections />} /><Route path="/about" element={<About />} /><Route path="/contact" element={<Contact />} /><Route path="/admin/login" element={<AdminLogin />} /><Route path="/admin/*" element={<Admin />} /><Route path="*" element={<Navigate to="/" replace />} /></Routes></BrowserRouter>;
}

function SiteMetadata() {
  const location = useLocation();

  useEffect(() => {
    api<{ settings: { siteName?: string; tagline?: string | null; seoTitle?: string | null; seoDescription?: string | null; seoKeywords?: string | null; seoImageUrl?: string | null } }>("/api/settings")
      .then(({ settings }) => {
        const title = settings.seoTitle || settings.siteName || "ATYPICAL LIGHTS";
        const description = settings.seoDescription || settings.tagline || "Nature photography from ATYPICAL LIGHTS.";
        document.title = title;
        const setMeta = (selector: string, attribute: "name" | "property", key: string, content: string) => {
          let element = document.head.querySelector<HTMLMetaElement>(selector);
          if (!element) {
            element = document.createElement("meta");
            element.setAttribute(attribute, key);
            document.head.append(element);
          }
          element.content = content;
        };
        setMeta('meta[name="description"]', "name", "description", description);
        setMeta('meta[name="keywords"]', "name", "keywords", settings.seoKeywords || "");
        setMeta('meta[property="og:title"]', "property", "og:title", title);
        setMeta('meta[property="og:description"]', "property", "og:description", description);
        if (settings.seoImageUrl && /^\/uploads\/[a-zA-Z0-9][a-zA-Z0-9._-]*\.webp$/.test(settings.seoImageUrl)) {
          setMeta('meta[property="og:image"]', "property", "og:image", new URL(settings.seoImageUrl, window.location.origin).toString());
        } else {
          document.head.querySelector('meta[property="og:image"]')?.remove();
        }
      })
      .catch((error) => console.error("Failed to load SEO settings.", error));
  }, [location.pathname]);

  return null;
}
