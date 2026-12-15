import { useEffect, useState } from "react";
import type { FormEvent, ReactNode } from "react";
import { BrowserRouter, Link, NavLink, Navigate, Route, Routes, useLocation, useNavigate, useParams, useSearchParams } from "react-router-dom";
import {
  ArrowLeft,
  ArrowRight,
  ArrowUpRight,
  Binoculars,
  Camera,
  ChevronLeft,
  ChevronRight,
  Compass,
  Image as ImageIcon,
  Layers,
  Mail,
  Menu,
  Minus,
  Music2,
  Pause,
  Play,
  Plus,
  Search,
  Sparkles,
  X,
} from "lucide-react";
import { api } from "../utils/api";
import Admin from "./Admin";

type Category = {
  id: string;
  name: string;
  slug: string;
  coverUrl?: string | null;
  _count?: { photographs: number };
};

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
  status: "DRAFT" | "PUBLISHED" | "TRASHED";
  featured: boolean;
  displayUrl: string;
  thumbnailUrl: string;
  width?: number | null;
  height?: number | null;
  category?: Category | null;
};

type CollectionItem = {
  id: string;
  name: string;
  slug: string;
  description?: string | null;
  coverUrl?: string | null;
  published: boolean;
  photographs?: Array<{ photograph: Photo }>;
};

type SiteSettingsData = {
  siteName?: string;
  tagline?: string | null;
  aboutText?: string | null;
  contactEmail?: string | null;
  seoTitle?: string | null;
  seoDescription?: string | null;
  seoKeywords?: string | null;
  seoImageUrl?: string | null;
};

type SocialLink = { id: string; platform: string; url: string };

const faqs = [
  {
    q: "Are these photographs captured in the wild without staging?",
    a: "Yes. Every image in the archive is observed in natural conditions—shaped by weather, patience, and available light rather than staged setups.",
  },
  {
    q: "Can I order archival prints or license an image?",
    a: "Museum-grade fine art prints and editorial or commercial licensing are available for most photographs. Reach out via the Contact page with the photograph title.",
  },
  {
    q: "Why are exact GPS coordinates not always shared?",
    a: "Sensitive habitats, nesting sites, and fragile ecosystems are protected by sharing only general regions unless a location can safely handle foot traffic.",
  },
  {
    q: "Do you take on field commissions or conservation collaborations?",
    a: "Yes. Visual storytelling projects for conservation organizations, botanical journals, and place-based publications are welcome year-round.",
  },
  {
    q: "How often are new photographs and collections published?",
    a: "New observations are added after each field season once images are reviewed, cataloged, and sequenced into curated stories.",
  },
];

function HeaderNav({
  siteName,
  heroMode = false,
}: {
  siteName: string;
  heroMode?: boolean;
}) {
  const [open, setOpen] = useState(false);
  const [overHero, setOverHero] = useState(heroMode);

  useEffect(() => {
    if (!heroMode) return;
    function updatePosition() {
      const hero = document.querySelector(".hero-frame");
      if (!hero) {
        setOverHero(false);
        return;
      }
      setOverHero(hero.getBoundingClientRect().bottom > 84);
    }
    updatePosition();
    window.addEventListener("scroll", updatePosition, { passive: true });
    window.addEventListener("resize", updatePosition, { passive: true });
    return () => {
      window.removeEventListener("scroll", updatePosition);
      window.removeEventListener("resize", updatePosition);
    };
  }, [heroMode]);

  const floating = heroMode && overHero;
  const navClass = [
    "site-nav",
    floating ? "is-floating" : "",
    heroMode ? "is-hero-overlay" : "",
  ]
    .filter(Boolean)
    .join(" ");

  return (
    <header className={navClass}>
      <Link className="site-brand" to="/" onClick={() => setOpen(false)}>
        <span className="site-brand-mark" aria-hidden="true">
          <Sparkles size={14} />
        </span>
        <span className="site-brand-text">{siteName}</span>
      </Link>

      <nav className={open ? "site-nav-links open" : "site-nav-links"} aria-label="Main navigation">
        <NavLink to="/" end onClick={() => setOpen(false)}>Home</NavLink>
        <NavLink to="/gallery" onClick={() => setOpen(false)}>Gallery</NavLink>
        <NavLink to="/collections" onClick={() => setOpen(false)}>Collections</NavLink>
        <NavLink to="/about" onClick={() => setOpen(false)}>About</NavLink>
        <NavLink className="mobile-only-link" to="/contact" onClick={() => setOpen(false)}>Contact</NavLink>
      </nav>

      <div className="site-nav-actions">
        <Link className="nav-icon-link" to="/gallery" aria-label="Search gallery">
          <Search size={16} />
        </Link>
        <Link className="pill-cta" to="/contact">
          <span>Contact</span>
          <ArrowRight size={15} />
        </Link>
        <button
          type="button"
          className="menu-button"
          aria-label="Toggle menu"
          aria-expanded={open}
          onClick={() => setOpen((current) => !current)}
        >
          {open ? <X size={20} /> : <Menu size={20} />}
        </button>
      </div>
    </header>
  );
}

function SiteFooter({
  siteName,
  tagline,
  contactEmail,
  socials,
}: {
  siteName: string;
  tagline: string;
  contactEmail: string;
  socials: SocialLink[];
}) {
  const safeSocials = socials.filter((social) => social.url.startsWith("https://"));

  return (
    <footer className="editorial-footer">
      <div className="footer-top">
        <div className="footer-lead">
          <p className="eyebrow footer-eyebrow">Enquiries & commissions</p>
          <h2>
            Let’s capture your <em>quiet light</em>
          </h2>
          <p className="footer-subcopy">{tagline}</p>
          <Link className="pill-cta is-light" to="/contact">
            <span>Start a conversation</span>
            <ArrowRight size={15} />
          </Link>
        </div>

        <div className="footer-meta-grid">
          <div className="footer-col">
            <span className="footer-col-label">Explore</span>
            <Link to="/gallery">Gallery</Link>
            <Link to="/collections">Collections</Link>
            <Link to="/about">About</Link>
            <Link to="/contact">Contact</Link>
          </div>
          <div className="footer-col">
            <span className="footer-col-label">Connect</span>
            {contactEmail && <a href={`mailto:${contactEmail}`}>{contactEmail}</a>}
            {safeSocials.length > 0 ? (
              <div className="footer-socials">
                {safeSocials.map((social) => (
                  <a key={social.id} href={social.url} target="_blank" rel="noreferrer" className="footer-social-pill">
                    {social.platform}
                    <ArrowUpRight size={13} />
                  </a>
                ))}
              </div>
            ) : (
              <span className="footer-muted">Field dispatches coming soon</span>
            )}
          </div>
        </div>
      </div>

      <div className="footer-wordmark-wrap" aria-hidden="true">
        <div className="footer-wordmark">{siteName}</div>
      </div>
    </footer>
  );
}

function Shell({ children, heroInShell = false }: { children: ReactNode; heroInShell?: boolean }) {
  const [settings, setSettings] = useState<SiteSettingsData>({});
  const [socials, setSocials] = useState<SocialLink[]>([]);

  useEffect(() => {
    api<{ settings: SiteSettingsData; socials: SocialLink[] }>("/api/settings")
      .then(({ settings: loaded, socials: links }) => {
        setSettings(loaded || {});
        setSocials(links || []);
      })
      .catch((error) => console.error("Failed to load public site settings.", error));
  }, []);

  const siteName = settings.siteName || "ATYPICAL LIGHTS";
  const tagline = settings.tagline || "Observations from the natural world.";
  const contactEmail = settings.contactEmail || "";

  return (
    <div className="site">
      <HeaderNav siteName={siteName} heroMode={heroInShell} />
      <main>{children}</main>
      <SiteFooter siteName={siteName} tagline={tagline} contactEmail={contactEmail} socials={socials} />
    </div>
  );
}

function Home() {
  const navigate = useNavigate();
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [totalPhotos, setTotalPhotos] = useState(0);
  const [categories, setCategories] = useState<Category[]>([]);
  const [collections, setCollections] = useState<CollectionItem[]>([]);
  const [settings, setSettings] = useState<SiteSettingsData>({});
  const [socials, setSocials] = useState<SocialLink[]>([]);
  const [currentSlide, setCurrentSlide] = useState(0);
  const [slideDirection, setSlideDirection] = useState<"next" | "previous">("next");
  const [isPlaying, setIsPlaying] = useState(() => !window.matchMedia("(prefers-reduced-motion: reduce)").matches);
  const [activeCategoryIdx, setActiveCategoryIdx] = useState(0);
  const [openFaq, setOpenFaq] = useState<number | null>(0);

  useEffect(() => {
    api<{ items: Photo[]; pagination?: { total: number } }>("/api/photos?pageSize=12&sort=featured")
      .then((data) => {
        setPhotos(data.items || []);
        setTotalPhotos(data.pagination?.total ?? data.items?.length ?? 0);
      })
      .catch(() => {
        setPhotos([]);
        setTotalPhotos(0);
      });

    api<{ items: Category[] }>("/api/categories")
      .then((data) => setCategories(data.items || []))
      .catch(() => setCategories([]));

    api<{ items: CollectionItem[] }>("/api/collections")
      .then((data) => setCollections(data.items || []))
      .catch(() => setCollections([]));

    api<{ settings: SiteSettingsData; socials: SocialLink[] }>("/api/settings")
      .then((data) => {
        setSettings(data.settings || {});
        setSocials(data.socials || []);
      })
      .catch(() => {});
  }, []);

  useEffect(() => {
    if (!isPlaying || photos.length < 2) return;
    const timer = window.setInterval(() => {
      setSlideDirection("next");
      setCurrentSlide((slide) => (slide + 1) % photos.length);
    }, 6000);
    return () => window.clearInterval(timer);
  }, [isPlaying, photos.length]);

  function moveSlide(direction: "next" | "previous") {
    if (!photos.length) return;
    setSlideDirection(direction);
    setCurrentSlide((slide) => (slide + (direction === "next" ? 1 : photos.length - 1)) % photos.length);
  }

  function jumpToSlide(index: number) {
    setSlideDirection(index >= activeSlide ? "next" : "previous");
    setCurrentSlide(index);
  }

  const siteName = settings.siteName || "ATYPICAL LIGHTS";
  const tagline = settings.tagline || "Discover the stillness, patterns, and fleeting light of untouched habitats.";
  const aboutSummary =
    settings.aboutText?.split(/\n{2,}/)[0] ||
    "Every photograph begins with patient observation—learning a place’s rhythms and waiting for light to reveal what usually goes unnoticed.";
  const activeSlide = photos.length ? currentSlide % photos.length : 0;
  const activePhoto = photos[activeSlide];

  // Window of up to 4 thumbnails in the hero strip
  const visibleThumbStart = photos.length <= 4 ? 0 : Math.min(Math.max(0, activeSlide - 1), photos.length - 4);
  const visibleThumbs = photos.slice(visibleThumbStart, visibleThumbStart + 4);

  const selectedWork = photos.slice(0, 6);
  const activeCategory = categories[activeCategoryIdx] || null;
  const categoryPreviewUrl =
    (activeCategory?.coverUrl?.startsWith("/uploads/") ? activeCategory.coverUrl : null) ||
    photos.find((photo) => photo.category?.id === activeCategory?.id)?.displayUrl ||
    activePhoto?.displayUrl ||
    photos[0]?.displayUrl ||
    null;

  const instagramUrl = socials.find((s) => /^insta(?:gram)?$/i.test(s.platform.trim()) && s.url.startsWith("https://"))?.url;

  return (
    <Shell heroInShell>
      {/* 1. Nature Hero (Reference 2 + Reference 1 Floating Nav) */}
      <section className="hero-frame" aria-label="Featured nature photography" aria-roledescription="carousel">
        <div className="hero-stage">
          {activePhoto ? (
            <img
              key={activePhoto.id}
              className={`hero-bg hero-slide-${slideDirection}`}
              src={activePhoto.displayUrl}
              alt={activePhoto.altText || activePhoto.title}
            />
          ) : (
            <div className="hero-bg-fallback" />
          )}
          <div className="hero-scrim" aria-hidden="true" />

          <div className="hero-body">
            <div className="hero-left">
              <div className="hero-index">
                <span className="hero-index-current">{photos.length ? String(activeSlide + 1).padStart(2, "0") : "00"}</span>
                <span className="hero-index-total">/{String(Math.max(photos.length, 1)).padStart(2, "0")}</span>
                <span className="hero-index-line" aria-hidden="true" />
              </div>

              <h1 className="hero-headline">
                A QUIETER
                <br />
                WORLD IN
                <br />
                <span className="hero-headline-accent">WILD LIGHT</span>
              </h1>

              <p className="hero-description">{tagline}</p>

              <div className="hero-cta-row">
                <Link className="hero-primary-btn" to="/gallery">
                  <span>Explore Gallery</span>
                  <ArrowRight size={16} />
                </Link>
                {photos.length > 1 && (
                  <button
                    type="button"
                    className="hero-play-btn"
                    onClick={() => setIsPlaying((playing) => !playing)}
                    aria-label={isPlaying ? "Pause slideshow" : "Play slideshow"}
                  >
                    <span className="hero-play-circle">{isPlaying ? <Pause size={14} /> : <Play size={14} />}</span>
                    <span>{isPlaying ? "Pause Slideshow" : "Play Slideshow"}</span>
                  </button>
                )}
              </div>

              {photos.length > 0 && (
                <div className="hero-thumb-bar" aria-label="Choose a featured photograph">
                  {photos.length > 1 && (
                    <button
                      type="button"
                      className="hero-thumb-arrow"
                      aria-label="Previous photograph"
                      onClick={() => moveSlide("previous")}
                    >
                      <ChevronLeft size={16} />
                    </button>
                  )}
                  <div className="hero-thumbs">
                    {visibleThumbs.map((photo, offset) => {
                      const realIndex = visibleThumbStart + offset;
                      return (
                        <button
                          key={photo.id}
                          type="button"
                          className={realIndex === activeSlide ? "hero-thumb is-active" : "hero-thumb"}
                          aria-label={`Show ${photo.title}`}
                          aria-current={realIndex === activeSlide ? "true" : undefined}
                          onClick={() => jumpToSlide(realIndex)}
                        >
                          <img src={photo.thumbnailUrl} alt={photo.altText || photo.title} />
                        </button>
                      );
                    })}
                  </div>
                  {photos.length > 1 && (
                    <button
                      type="button"
                      className="hero-thumb-arrow"
                      aria-label="Next photograph"
                      onClick={() => moveSlide("next")}
                    >
                      <ChevronRight size={16} />
                    </button>
                  )}
                </div>
              )}

              <div className="hero-stats">
                <div>
                  <strong>{totalPhotos > 0 ? `${totalPhotos}+` : "0"}</strong>
                  <span>Published Photos</span>
                </div>
                <div>
                  <strong>{categories.length > 0 ? `${categories.length}+` : "8+"}</strong>
                  <span>Habitats & Themes</span>
                </div>
                <div>
                  <strong>{collections.length > 0 ? `${collections.length}` : "Curated"}</strong>
                  <span>Field Stories</span>
                </div>
              </div>
            </div>

            <div className="hero-right">
              <div className="hero-explore-rail" aria-label="Quick navigation">
                <span className="hero-rail-label">EXPLORE</span>
                <span className="hero-rail-divider" aria-hidden="true" />
                <Link to="/gallery" title="Gallery" aria-label="Explore Gallery" className="is-highlighted">
                  <Camera size={16} />
                </Link>
                <Link to="/collections" title="Collections" aria-label="Explore Collections">
                  <Layers size={16} />
                </Link>
                <Link to="/about" title="About" aria-label="About the practice">
                  <Compass size={16} />
                </Link>
                <Link to="/contact" title="Contact" aria-label="Contact">
                  <Mail size={16} />
                </Link>
              </div>

              {activePhoto ? (
                <Link className="hero-spotlight-card" to={`/photo/${activePhoto.slug}`}>
                  <img src={activePhoto.thumbnailUrl} alt="" />
                  <div className="hero-spotlight-copy">
                    <strong>{activePhoto.title}</strong>
                    <span>{activePhoto.location || activePhoto.camera || "View field record"}</span>
                  </div>
                  <span className="hero-spotlight-arrow" aria-hidden="true">
                    <ArrowRight size={15} />
                  </span>
                </Link>
              ) : (
                <Link className="hero-spotlight-card" to="/admin">
                  <div className="hero-spotlight-placeholder">
                    <ImageIcon size={18} />
                  </div>
                  <div className="hero-spotlight-copy">
                    <strong>Archive awaiting</strong>
                    <span>Publish photos in Admin</span>
                  </div>
                  <span className="hero-spotlight-arrow" aria-hidden="true">
                    <ArrowRight size={15} />
                  </span>
                </Link>
              )}
            </div>
          </div>
        </div>
      </section>

      {/* 2. Editorial Quote & Practice (Reference 1) */}
      <section className="practice-section">
        <div className="practice-top">
          <p className="eyebrow-dot">About the practice</p>
          <h2 className="editorial-quote">
            “I don’t just take photos — I <em>wait for light</em>, quiet <em>ecosystems</em>, and fleeting moments that
            make the wild feel <em>alive</em>.”
          </h2>
        </div>

        <div className="practice-bottom">
          <div className="practice-card">
            {photos[1]?.displayUrl || activePhoto?.displayUrl ? (
              <img
                src={photos[1]?.displayUrl || activePhoto?.displayUrl}
                alt={photos[1]?.title || activePhoto?.title || "Field observation"}
              />
            ) : (
              <div className="practice-card-placeholder">
                <Binoculars size={32} />
                <span>Natural light field observations</span>
              </div>
            )}
          </div>

          <div className="practice-copy">
            <p>{aboutSummary}</p>
            <div className="practice-links">
              <Link className="text-action-link" to="/about">
                Read field notes <ArrowRight size={15} />
              </Link>
              <Link className="text-action-link" to="/contact">
                Let’s chat <ArrowRight size={15} />
              </Link>
            </div>
          </div>
        </div>
      </section>

      {/* 3. Staggered Portfolio Showcase (Reference 1) */}
      <section className="showcase-section">
        <div className="showcase-ring" aria-hidden="true" />
        <div className="showcase-header">
          <h2>
            {totalPhotos > 0 ? `${totalPhotos}+ field records` : "Selected field records"}
            <br />
            <em>— shaped by patience &amp; place</em>
          </h2>
          <Link className="pill-cta is-dark" to="/gallery">
            <span>View Gallery</span>
            <ArrowRight size={15} />
          </Link>
        </div>

        {selectedWork.length > 0 ? (
          <div className="stagger-grid">
            {selectedWork.map((photo, index) => (
              <Link key={photo.id} className={`stagger-card stagger-pos-${index % 6}`} to={`/photo/${photo.slug}`}>
                <div className="stagger-thumb">
                  <img loading="lazy" src={photo.thumbnailUrl} alt={photo.altText || photo.title} />
                </div>
                <div className="stagger-meta">
                  <h3>{photo.title}</h3>
                  <span>{photo.location || photo.category?.name || "Field record"}</span>
                </div>
              </Link>
            ))}
          </div>
        ) : (
          <div className="empty-card-panel">
            <ImageIcon size={36} />
            <h3>No published photographs yet</h3>
            <p>Once photographs are published in the workspace, they will appear across this showcase.</p>
          </div>
        )}
      </section>

      {/* 4. Dark Contrast Band — Categories / Habitats (Reference 1) */}
      <section className="dark-band">
        <div className="dark-band-inner">
          <div className="dark-band-preview">
            <div className="dark-preview-frame">
              {categoryPreviewUrl ? (
                <img src={categoryPreviewUrl} alt={activeCategory?.name || "Habitat preview"} />
              ) : (
                <div className="dark-preview-empty">
                  <Compass size={32} />
                </div>
              )}
            </div>
            <p>
              Explore observations organized by habitat, subject, and atmosphere across quiet landscapes and wildlife
              encounters.
            </p>
            <Link className="dark-band-link" to="/gallery">
              <span>Explore full archive</span>
              <ArrowRight size={15} />
            </Link>
          </div>

          <div className="dark-band-list" aria-label="Photography categories">
            <p className="eyebrow dark-band-eyebrow">Subjects &amp; Habitats</p>
            {categories.length > 0 ? (
              <ul>
                {categories.map((category, index) => (
                  <li key={category.id}>
                    <button
                      type="button"
                      className={index === activeCategoryIdx ? "dark-cat-row is-active" : "dark-cat-row"}
                      onMouseEnter={() => setActiveCategoryIdx(index)}
                      onFocus={() => setActiveCategoryIdx(index)}
                      onClick={() => navigate(`/gallery?category=${encodeURIComponent(category.slug)}`)}
                    >
                      <span className="dark-cat-title">
                        {category.name}
                        <sup>{String(category._count?.photographs ?? 0).padStart(2, "0")}</sup>
                      </span>
                      <ArrowUpRight size={18} className="dark-cat-arrow" />
                    </button>
                  </li>
                ))}
              </ul>
            ) : (
              <p className="dark-band-empty">Categories will appear once configured.</p>
            )}
          </div>
        </div>
      </section>

      {/* 5. Bento Highlights Section (Reference 1) */}
      <section className="bento-section">
        <div className="bento-header">
          <p className="eyebrow-dot">Field ethos</p>
          <h2>
            Why explore with —
            <br />
            <em>{siteName}</em>
          </h2>
        </div>

        <div className="bento-grid">
          <article className="bento-card bento-stat">
            <strong>{totalPhotos > 0 ? `${totalPhotos}+` : "100%"}</strong>
            <span>{totalPhotos > 0 ? "Published photographs cataloged in the archive" : "Unstaged natural-light observations"}</span>
          </article>

          {photos[0] && (
            <Link className="bento-card bento-photo" to={`/photo/${photos[0].slug}`}>
              <img loading="lazy" src={photos[0].thumbnailUrl} alt={photos[0].altText || photos[0].title} />
              <div className="bento-photo-overlay">
                <span>{photos[0].title}</span>
              </div>
            </Link>
          )}

          <Link className="bento-card bento-accent" to="/collections">
            <span className="bento-kicker">Stories by place</span>
            <strong>{collections.length || "Curated"} Collections</strong>
            <p>Sequenced series built around seasons, light, and ecology.</p>
            <span className="bento-link-inline">
              Open collections <ArrowRight size={14} />
            </span>
          </Link>

          {photos[2] && (
            <Link className="bento-card bento-photo" to={`/photo/${photos[2].slug}`}>
              <img loading="lazy" src={photos[2].thumbnailUrl} alt={photos[2].altText || photos[2].title} />
              <div className="bento-photo-overlay">
                <span>{photos[2].title}</span>
              </div>
            </Link>
          )}

          <article className="bento-card bento-note">
            <span className="bento-kicker">Field ethics</span>
            <strong>Zero disturbance</strong>
            <p>Long lenses, quiet patience, and respect for wild habitats come before every frame.</p>
            {instagramUrl && (
              <a className="bento-link-inline" href={instagramUrl} target="_blank" rel="noreferrer">
                Follow field notes <ArrowUpRight size={14} />
              </a>
            )}
          </article>

          {photos[3] && (
            <Link className="bento-card bento-photo" to={`/photo/${photos[3].slug}`}>
              <img loading="lazy" src={photos[3].thumbnailUrl} alt={photos[3].altText || photos[3].title} />
              <div className="bento-photo-overlay">
                <span>{photos[3].title}</span>
              </div>
            </Link>
          )}
        </div>
      </section>

      {/* 6. FAQ Accordion (Reference 1) */}
      <section className="faq-section">
        <div className="faq-side">
          <p className="eyebrow-dot">FAQ</p>
        </div>
        <div className="faq-main">
          <div className="faq-head">
            <h2>
              Frequently
              <br />
              asked <em>questions</em>
            </h2>
            <Link className="pill-cta is-outline" to="/contact">
              <span>Let’s chat</span>
              <ArrowRight size={14} />
            </Link>
          </div>

          <div className="faq-list">
            {faqs.map((item, index) => {
              const isOpen = openFaq === index;
              return (
                <div key={item.q} className={isOpen ? "faq-item is-open" : "faq-item"}>
                  <button
                    type="button"
                    className="faq-trigger"
                    aria-expanded={isOpen}
                    onClick={() => setOpenFaq(isOpen ? null : index)}
                  >
                    <span>{item.q}</span>
                    {isOpen ? <Minus size={16} /> : <Plus size={16} />}
                  </button>
                  {isOpen && <p className="faq-answer">{item.a}</p>}
                </div>
              );
            })}
          </div>
        </div>
      </section>
    </Shell>
  );
}

function Gallery() {
  const [searchParams, setSearchParams] = useSearchParams();
  const activeCategory = searchParams.get("category") || "";
  const [photos, setPhotos] = useState<Photo[]>([]);
  const [categories, setCategories] = useState<Category[]>([]);
  const [search, setSearch] = useState("");
  const [sort, setSort] = useState("newest");

  useEffect(() => {
    api<{ items: Category[] }>("/api/categories")
      .then((data) => setCategories(data.items || []))
      .catch(() => setCategories([]));
  }, []);

  useEffect(() => {
    const categoryParam = activeCategory ? `&category=${encodeURIComponent(activeCategory)}` : "";
    api<{ items: Photo[] }>(
      `/api/photos?pageSize=100&search=${encodeURIComponent(search)}&sort=${encodeURIComponent(sort)}${categoryParam}`
    )
      .then((data) => setPhotos(data.items || []))
      .catch(() => setPhotos([]));
  }, [search, sort, activeCategory]);

  function selectCategory(slug: string) {
    if (!slug) {
      setSearchParams({}, { replace: true });
    } else {
      setSearchParams({ category: slug }, { replace: true });
    }
  }

  return (
    <Shell>
      <section className="page-head">
        <p className="eyebrow-dot">Archive</p>
        <h1>
          Field <em>Gallery</em>
        </h1>
        <p className="page-lead">Observations shaped by weather, natural light, and patient time outdoors.</p>
      </section>

      <div className="gallery-controls-bar">
        <div className="category-pills" role="tablist" aria-label="Filter by category">
          <button
            type="button"
            className={!activeCategory ? "cat-pill is-active" : "cat-pill"}
            onClick={() => selectCategory("")}
          >
            All
          </button>
          {categories.map((category) => (
            <button
              key={category.id}
              type="button"
              className={activeCategory === category.slug ? "cat-pill is-active" : "cat-pill"}
              onClick={() => selectCategory(category.slug)}
            >
              {category.name}
            </button>
          ))}
        </div>

        <div className="gallery-tools">
          <input
            aria-label="Search photographs"
            value={search}
            onChange={(event) => setSearch(event.target.value)}
            placeholder="Search photographs"
          />
          <select
            aria-label="Sort photographs"
            value={sort}
            onChange={(event) => setSort(event.target.value)}
            style={{
              appearance: "none",
              WebkitAppearance: "none",
              MozAppearance: "none",
              boxSizing: "border-box",
              width: "140px",
              maxWidth: "100%",
              height: "42px",
              padding: "0 40px 0 18px",
              border: "1px solid #deded8",
              borderRadius: "999px",
              backgroundColor: "#ffffff",
              backgroundImage: "url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='16' height='16' viewBox='0 0 24 24' fill='none' stroke='%23242424' stroke-width='1.8' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpath d='m6 9 6 6 6-6'/%3E%3C/svg%3E\")",
              backgroundRepeat: "no-repeat",
              backgroundPosition: "right 14px center",
              backgroundSize: "16px 16px",
              color: "#242424",
              fontFamily: "inherit",
              fontSize: "13px",
              cursor: "pointer",
              outlineOffset: "3px",
            }}
          >
            <option value="newest">Newest</option>
            <option value="oldest">Oldest</option>
            <option value="featured">Featured</option>
          </select>
        </div>
      </div>

      {photos.length ? (
        <div className="masonry gallery-grid">
          {photos.map((photo) => (
            <Link className="photo-card" key={photo.id} to={`/photo/${photo.slug}`}>
              <img loading="lazy" src={photo.thumbnailUrl} alt={photo.altText || photo.title} />
              <div>
                <h3>{photo.title}</h3>
                <span>{photo.location || photo.category?.name || "View record"}</span>
              </div>
            </Link>
          ))}
        </div>
      ) : (
        <div className="empty-state">
          <ImageIcon />
          <h2>No photographs found</h2>
          <p>Published photographs matching your filters will appear here.</p>
        </div>
      )}
    </Shell>
  );
}

function PhotoDetail() {
  const { id } = useParams();
  const [photo, setPhoto] = useState<Photo | null>(null);
  const [loading, setLoading] = useState(true);

  useEffect(() => {
    if (!id) return;
    api<{ item: Photo }>(`/api/photos/${id}`)
      .then((data) => setPhoto(data.item))
      .catch(() => setPhoto(null))
      .finally(() => setLoading(false));
  }, [id]);

  if (loading) {
    return (
      <Shell>
        <div className="empty-state">
          <p>Loading photograph…</p>
        </div>
      </Shell>
    );
  }

  if (!photo) {
    return (
      <Shell>
        <div className="empty-state">
          <h1>Photograph not found</h1>
          <Link className="pill-cta is-dark" to="/gallery">
            <span>Return to gallery</span>
            <ArrowRight size={15} />
          </Link>
        </div>
      </Shell>
    );
  }

  return (
    <Shell>
      <article className="detail">
        <Link className="back-pill" to="/gallery">
          <ArrowLeft size={15} /> Back to Gallery
        </Link>

        <div className="detail-image">
          <img src={photo.displayUrl} alt={photo.altText || photo.title} />
        </div>

        <div className="detail-copy">
          <p className="eyebrow-dot">Field record</p>
          <h1>{photo.title}</h1>
          {photo.description && <p className="description">{photo.description}</p>}
          <dl>
            {photo.category && (
              <>
                <dt>Category</dt>
                <dd>{photo.category.name}</dd>
              </>
            )}
            {photo.location && (
              <>
                <dt>Location</dt>
                <dd>{photo.location}</dd>
              </>
            )}
            {photo.camera && (
              <>
                <dt>Camera</dt>
                <dd>{photo.camera}</dd>
              </>
            )}
            {photo.lens && (
              <>
                <dt>Lens</dt>
                <dd>{photo.lens}</dd>
              </>
            )}
            {photo.captureDate && (
              <>
                <dt>Captured</dt>
                <dd>{new Date(photo.captureDate).toLocaleDateString()}</dd>
              </>
            )}
          </dl>
        </div>
      </article>
    </Shell>
  );
}

function Collections() {
  const [items, setItems] = useState<CollectionItem[]>([]);

  useEffect(() => {
    api<{ items: CollectionItem[] }>("/api/collections")
      .then((data) => setItems(data.items || []))
      .catch(() => setItems([]));
  }, []);

  return (
    <Shell>
      <section className="page-head">
        <p className="eyebrow-dot">Stories by place</p>
        <h1>
          Curated <em>Collections</em>
        </h1>
        <p className="page-lead">Extended series examining habitats, light, and seasonal shifts.</p>
      </section>

      {items.length ? (
        <div className="collection-grid">
          {items.map((item) => {
            const cover =
              (item.coverUrl?.startsWith("/uploads/") ? item.coverUrl : null) ||
              item.photographs?.[0]?.photograph?.displayUrl ||
              item.photographs?.[0]?.photograph?.thumbnailUrl ||
              null;
            return (
              <article key={item.id} className="collection-card">
                <div className="collection-media">
                  {cover ? <img src={cover} alt={item.name} /> : <div className="hero-placeholder" />}
                  {item.photographs && item.photographs.length > 0 && (
                    <span className="collection-count">{item.photographs.length} photographs</span>
                  )}
                </div>
                <div className="collection-card-body">
                  <h2>{item.name}</h2>
                  {item.description && <p>{item.description}</p>}
                </div>
              </article>
            );
          })}
        </div>
      ) : (
        <div className="empty-state">
          <Layers />
          <h2>No collections yet</h2>
          <p>Collections will appear once published.</p>
        </div>
      )}
    </Shell>
  );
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

  return (
    <Shell>
      <section className="editorial">
        <p className="eyebrow-dot">About the practice</p>
        <h1>
          Attentive to the
          <br />
          <em>quiet details.</em>
        </h1>
        {error && (
          <p className="form-error" role="status">
            {error}
          </p>
        )}
        <div className="editorial-body">
          {paragraphs.length ? (
            paragraphs.map((paragraph, index) => <p key={index}>{paragraph}</p>)
          ) : (
            <>
              <p>
                ATYPICAL LIGHTS is an independent nature photography practice focused on the patterns, scale, and
                fleeting light found in the natural world.
              </p>
              <p>
                Each photograph begins with observation: time spent in a place, learning its rhythms, and waiting for a
                scene to reveal itself.
              </p>
            </>
          )}
        </div>
      </section>
    </Shell>
  );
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
    e.preventDefault();
    setError("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api("/api/contact", { method: "POST", body: JSON.stringify(data) });
      setSent(true);
    } catch (err) {
      setError((err as Error).message);
    }
  }

  const followCards = [
    { name: "Instagram", detail: "Visual notes from the field", url: instagramUrl, icon: <Camera size={24} aria-hidden="true" />, style: "instagram" },
    { name: "TikTok", detail: "Short moments from the wild", url: tiktokUrl, icon: <Music2 size={24} aria-hidden="true" />, style: "tiktok" },
  ];

  return (
    <Shell>
      <section className="contact-page">
        <div>
          <p className="eyebrow-dot">Enquiries</p>
          <h1>
            Start a <em>conversation.</em>
          </h1>
          <p>For print requests, commissions, licensing, or field collaborations, send a note.</p>
          {contactEmail && (
            <p>
              <a className="contact-email-link" href={`mailto:${contactEmail}`}>
                {contactEmail}
              </a>
            </p>
          )}
        </div>

        {sent ? (
          <div className="success">
            <h2>Message received.</h2>
            <p>Thank you for reaching out.</p>
          </div>
        ) : (
          <form className="contact-form" onSubmit={submit}>
            <label>
              Name
              <input name="name" required minLength={2} />
            </label>
            <label>
              Email
              <input name="email" type="email" required />
            </label>
            <label>
              Subject
              <input name="subject" />
            </label>
            <label>
              Message
              <textarea name="message" required minLength={10} />
            </label>
            {error && <p className="form-error">{error}</p>}
            <button className="button" type="submit">
              Send message
            </button>
          </form>
        )}

        <section className="contact-social" aria-labelledby="contact-social-title">
          <div className="contact-social-heading">
            <p className="eyebrow-dot">Out in the field</p>
            <h2 id="contact-social-title">Follow along.</h2>
            <p>Field notes, small discoveries, and glimpses behind the photographs.</p>
          </div>
          <div className="social-card-grid">
            {followCards.map((card) =>
              card.url ? (
                <a className={`social-card social-card-${card.style}`} href={card.url} key={card.name} target="_blank" rel="noreferrer">
                  <span className="social-card-icon">{card.icon}</span>
                  <span className="social-card-copy">
                    <span>{card.name}</span>
                    <strong>{card.detail}</strong>
                    <small>Follow on {card.name}</small>
                  </span>
                  <ArrowUpRight size={18} aria-hidden="true" />
                </a>
              ) : (
                <div className={`social-card social-card-${card.style} is-coming-soon`} key={card.name}>
                  <span className="social-card-icon">{card.icon}</span>
                  <span className="social-card-copy">
                    <span>{card.name}</span>
                    <strong>{card.detail}</strong>
                    <small>Profile coming soon</small>
                  </span>
                </div>
              )
            )}
          </div>
        </section>
      </section>
    </Shell>
  );
}

function AdminLogin() {
  const navigate = useNavigate();
  const [error, setError] = useState("");
  async function submit(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    setError("");
    const data = Object.fromEntries(new FormData(e.currentTarget));
    try {
      await api("/api/auth/login", { method: "POST", body: JSON.stringify(data) });
      navigate("/admin");
    } catch (err) {
      setError((err as Error).message);
    }
  }
  return (
    <main className="login-page">
      <form className="login-card" onSubmit={submit}>
        <Link className="wordmark" to="/">
          ATYPICAL <span>LIGHTS</span>
        </Link>
        <p className="eyebrow">Private administration</p>
        <h1>Welcome back.</h1>
        <label>
          Email
          <input name="email" type="email" autoComplete="username" required />
        </label>
        <label>
          Password
          <input name="password" type="password" autoComplete="current-password" required />
        </label>
        {error && <p className="form-error">{error}</p>}
        <button className="button" type="submit">
          Sign in
        </button>
      </form>
    </main>
  );
}

export default function App() {
  return (
    <BrowserRouter>
      <SiteMetadata />
      <Routes>
        <Route path="/" element={<Home />} />
        <Route path="/gallery" element={<Gallery />} />
        <Route path="/photo/:id" element={<PhotoDetail />} />
        <Route path="/collections" element={<Collections />} />
        <Route path="/about" element={<About />} />
        <Route path="/contact" element={<Contact />} />
        <Route path="/admin/login" element={<AdminLogin />} />
        <Route path="/admin/*" element={<Admin />} />
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
    </BrowserRouter>
  );
}

function SiteMetadata() {
  const location = useLocation();

  useEffect(() => {
    api<{
      settings: {
        siteName?: string;
        tagline?: string | null;
        seoTitle?: string | null;
        seoDescription?: string | null;
        seoKeywords?: string | null;
        seoImageUrl?: string | null;
      };
    }>("/api/settings")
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
          setMeta(
            'meta[property="og:image"]',
            "property",
            "og:image",
            new URL(settings.seoImageUrl, window.location.origin).toString()
          );
        } else {
          document.head.querySelector('meta[property="og:image"]')?.remove();
        }
      })
      .catch((error) => console.error("Failed to load SEO settings.", error));
  }, [location.pathname]);

  return null;
}
