import "@/index.css";
import { useEffect, useRef, useState } from "react";
import type Hls from "hls.js";
import { useOpenExternal, useRequestSize } from "skybridge/web";
import { useToolInfo } from "../helpers.js";

const allTabs = ["Overview", "Multiplayer", "Ratings", "Prices", "PC Specs"] as const;
type Tab = (typeof allTabs)[number];

export default function GameDetails() {
  const [activeTab, setActiveTab] = useState<Tab>("Overview");
  const [selectedScreenshot, setSelectedScreenshot] = useState<number | null>(null);
  const toolInfo = useToolInfo<"get-game-details">();
  const openExternal = useOpenExternal();
  const requestSize = useRequestSize();
  const rootRef = useRef<HTMLElement>(null);
  const game = toolInfo.isSuccess ? toolInfo.output.game : undefined;
  const screenshots = game?.media.screenshots ?? [];

  useEffect(() => {
    if (selectedScreenshot === null) return;
    const onKeyDown = (event: KeyboardEvent) => {
      if (event.key === "Escape") setSelectedScreenshot(null);
      if (event.key === "ArrowLeft") setSelectedScreenshot((current) => current === null ? null : (current - 1 + screenshots.length) % screenshots.length);
      if (event.key === "ArrowRight") setSelectedScreenshot((current) => current === null ? null : (current + 1) % screenshots.length);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [selectedScreenshot, screenshots.length]);

  useEffect(() => {
    const root = rootRef.current;
    if (!root) return;
    let frame = 0;
    const resize = () => {
      cancelAnimationFrame(frame);
      frame = requestAnimationFrame(() => { void requestSize({ height: root.scrollHeight }); });
    };
    const observer = new ResizeObserver(resize);
    observer.observe(root);
    resize();
    return () => { cancelAnimationFrame(frame); observer.disconnect(); };
  }, [requestSize, game, activeTab, selectedScreenshot]);

  if (!toolInfo.isSuccess) return <StatusMessage>Searching live game sources…</StatusMessage>;
  if (!game) return <StatusMessage>No game data was returned.</StatusMessage>;

  const tabs: Tab[] = ["Overview"];
  if (game.multiplayer) tabs.push("Multiplayer");
  if (game.ratings.length) tabs.push("Ratings");
  if (game.prices.length) tabs.push("Prices");
  if (game.systemRequirements && (game.systemRequirements.minimum.length || game.systemRequirements.recommended.length)) tabs.push("PC Specs");
  const visibleTab = tabs.includes(activeTab) ? activeTab : "Overview";
  const facts = [["Release date", game.releaseDate], ["Developer", game.developer], ["Publisher", game.publisher], ["Engine", game.engine]].filter((item): item is [string, string] => Boolean(item[1]));

  return <main className="gamescope-shell" ref={rootRef}><article className="gamescope-card">
    <header className="card-header"><div className="brand-lockup"><GameScopeMark /><div><h2 className="brand">GameScope</h2><p>Live game intelligence</p></div></div></header>
    <nav className="tab-list" role="tablist" aria-label="Game details">{tabs.map((tab) => <button type="button" role="tab" id={`tab-${tabId(tab)}`} aria-controls="game-tab-panel" aria-selected={activeTab === tab} className={activeTab === tab ? "active" : ""} key={tab} onClick={() => setActiveTab(tab)}>{tab}</button>)}</nav>
    <div id="game-tab-panel" role="tabpanel" aria-labelledby={`tab-${tabId(visibleTab)}`}>
      {visibleTab === "Overview" && <>
        <section className="overview">
          {(game.media.hero || screenshots.length) && <div className="trailer-player"><div className="live-media">{game.media.trailer?.streamUrl ? <SteamVideo streamUrl={game.media.trailer.streamUrl} poster={game.media.hero ?? screenshots[0]} title={game.media.trailer.title} /> : <img src={game.media.hero ?? screenshots[0]} alt={`${game.title} artwork`} />}</div><div className="game-logo-row">{game.media.logo ? <img src={game.media.logo} alt={`${game.title} logo`} /> : <strong>{game.title}</strong>}{game.media.trailer && <button type="button" onClick={() => openExternal(game.media.trailer!.url)}>{game.media.trailer.title} ↗</button>}</div></div>}
          <div className="game-intro"><h1>{game.title}</h1>{game.tagline && <p className="tagline">{game.tagline}</p>}{game.summary && <p className="summary">{game.summary}</p>}{facts.length > 0 && <dl className="facts">{facts.map(([label, value]) => <Fact key={label} label={label} value={value} />)}</dl>}</div>
        </section>
        {(game.platforms.length > 0 || game.genres.length > 0 || screenshots.length > 0) && <section className="detail-section">
          {game.platforms.length > 0 && <><h3>Platforms</h3><TagList items={game.platforms} /></>}
          {game.genres.length > 0 && <><h3>Genres</h3><TagList items={game.genres} /></>}
          {screenshots.length > 0 && <><h3>Official screenshots</h3>{selectedScreenshot === null ? <div className="screenshot-grid">{screenshots.slice(0, 8).map((screenshot, index) => <button type="button" onClick={() => setSelectedScreenshot(index)} aria-label={`View screenshot ${index + 1}`} key={screenshot}><img src={screenshot} alt={`${game.title} screenshot ${index + 1}`} loading="lazy" /><span>View larger</span></button>)}</div> : <div className="inline-carousel" role="region" aria-label="Screenshot carousel"><div className="carousel-stage"><button className="carousel-close" type="button" onClick={() => setSelectedScreenshot(null)} aria-label="Close carousel">×</button><button className="carousel-nav previous" type="button" onClick={() => setSelectedScreenshot((selectedScreenshot - 1 + screenshots.length) % screenshots.length)} aria-label="Previous screenshot">‹</button><img src={screenshots[selectedScreenshot]} alt={`${game.title} screenshot ${selectedScreenshot + 1}`} /><button className="carousel-nav next" type="button" onClick={() => setSelectedScreenshot((selectedScreenshot + 1) % screenshots.length)} aria-label="Next screenshot">›</button><span className="carousel-count">{selectedScreenshot + 1} / {screenshots.length}</span></div></div>}</>}
        </section>}
      </>}
      {activeTab === "Multiplayer" && game.multiplayer && <section className="tab-content"><div className="value-grid">{game.multiplayer.campaignCoop !== undefined && <Value label="Campaign co-op" value={yesNo(game.multiplayer.campaignCoop)} />}{game.multiplayer.onlineCoop !== undefined && <Value label="Online co-op" value={yesNo(game.multiplayer.onlineCoop)} />}{game.multiplayer.localCoop !== undefined && <Value label="Local co-op" value={yesNo(game.multiplayer.localCoop)} />}{game.multiplayer.onlinePvp !== undefined && <Value label="Online PvP" value={yesNo(game.multiplayer.onlinePvp)} />}{game.multiplayer.localPvp !== undefined && <Value label="Local PvP" value={yesNo(game.multiplayer.localPvp)} />}{game.multiplayer.sharedScreen !== undefined && <Value label="Shared-screen mode" value={yesNo(game.multiplayer.sharedScreen)} />}{game.multiplayer.splitScreen !== undefined && <Value label="Split screen" value={yesNo(game.multiplayer.splitScreen)} />}{game.multiplayer.crossplay !== undefined && <Value label="Cross-platform multiplayer" value={yesNo(game.multiplayer.crossplay)} />}{game.multiplayer.maxPlayers !== undefined && <Value label="Maximum players" value={String(game.multiplayer.maxPlayers)} />}</div>{game.multiplayer.crossplayPlatforms.length > 0 && <><h3 className="subsection-title">Crossplay platforms</h3><TagList items={game.multiplayer.crossplayPlatforms} /></>}</section>}
      {activeTab === "Ratings" && game.ratings.length > 0 && <section className="tab-content"><div className="tile-grid">{game.ratings.map((rating) => <button className="data-tile rating-tile" type="button" disabled={!rating.url} onClick={() => rating.url && openExternal(rating.url)} key={rating.source}><span>{rating.source}</span><strong>{rating.score}</strong>{rating.label && <small>{rating.label}</small>}</button>)}</div></section>}
      {activeTab === "Prices" && game.prices.length > 0 && <section className="tab-content"><p className="section-intro">Validated base-game USD results. Verify the final checkout price before purchasing.</p><div className="tile-grid price-grid">{game.prices.map((price) => <button className="data-tile price-tile" type="button" disabled={!price.url} onClick={() => price.url && openExternal(price.url)} key={`${price.store}-${price.platform}-${price.price}`}><span>{price.store}</span><strong>{price.price}</strong><span className={`price-source ${price.provenance}`}>{price.provenance === "official" ? "Official storefront" : "Price comparison"}</span>{(price.platform || price.edition || price.currency) && <small>{[price.platform, price.edition, price.currency].filter(Boolean).join(" · ")}</small>}{price.discount && <small>{price.discount}</small>}{price.url && <em>Check live price ↗</em>}</button>)}</div></section>}
      {activeTab === "PC Specs" && game.systemRequirements && <section className="tab-content"><div className="requirements-grid">{game.systemRequirements.minimum.length > 0 && <Requirements title="Minimum" items={game.systemRequirements.minimum} />}{game.systemRequirements.recommended.length > 0 && <Requirements title="Recommended" items={game.systemRequirements.recommended} />}</div></section>}
    </div>
  </article></main>;
}

function StatusMessage({ children }: { children: React.ReactNode }) { return <main className="status-message">{children}</main>; }
function Fact({ label, value }: { label: string; value: string }) { return <div><dt>{label}</dt><dd>{value}</dd></div>; }
function TagList({ items }: { items: string[] }) { return <div className="tags">{items.map((item) => <span key={item}>{item}</span>)}</div>; }
function Value({ label, value }: { label: string; value: string }) { return <div className="value-row"><span>{label}</span><strong>{value}</strong></div>; }
function Requirements({ title, items }: { title: string; items: Array<{ label: string; value: string }> }) { return <section className="requirements-card"><h3>{title}</h3><dl>{items.map((item, index) => <div key={`${item.label}-${index}`}><dt>{item.label}</dt><dd>{item.value}</dd></div>)}</dl></section>; }
function yesNo(value: boolean) { return value ? "Yes" : "No"; }
function tabId(tab: Tab) { return tab.toLowerCase().replaceAll(" ", "-"); }
function SteamVideo({ streamUrl, poster, title }: { streamUrl: string; poster?: string; title: string }) {
  const videoRef = useRef<HTMLVideoElement>(null);
  const recoveryRef = useRef({ network: 0, media: 0 });
  const [expanded, setExpanded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [attempt, setAttempt] = useState(0);
  useEffect(() => {
    const video = videoRef.current;
    if (!video) return;
    setFailed(false);
    recoveryRef.current = { network: 0, media: 0 };
    const nativeError = () => setFailed(true);
    if (video.canPlayType("application/vnd.apple.mpegurl")) {
      video.src = streamUrl;
      video.addEventListener("error", nativeError);
      return () => { video.removeEventListener("error", nativeError); video.removeAttribute("src"); video.load(); };
    }
    let disposed = false;
    let hls: Hls | undefined;
    void import("hls.js").then(({ default: HlsPlayer }) => {
      if (disposed) return;
      if (!HlsPlayer.isSupported()) { setFailed(true); return; }
      hls = new HlsPlayer({ enableWorker: false });
      hls.on(HlsPlayer.Events.ERROR, (_event, data) => {
        if (!data.fatal || !hls) return;
        if (data.type === HlsPlayer.ErrorTypes.NETWORK_ERROR && recoveryRef.current.network++ === 0) hls.startLoad();
        else if (data.type === HlsPlayer.ErrorTypes.MEDIA_ERROR && recoveryRef.current.media++ === 0) hls.recoverMediaError();
        else { hls.destroy(); setFailed(true); }
      });
      hls.loadSource(streamUrl);
      hls.attachMedia(video);
    }).catch(() => setFailed(true));
    return () => { disposed = true; hls?.destroy(); };
  }, [streamUrl, attempt]);
  useEffect(() => {
    if (!expanded) return;
    const close = (event: KeyboardEvent) => { if (event.key === "Escape") setExpanded(false); };
    window.addEventListener("keydown", close);
    return () => window.removeEventListener("keydown", close);
  }, [expanded]);
  return <div className={`steam-video-frame${expanded ? " expanded" : ""}`}>
    {expanded && <button className="video-backdrop" type="button" onClick={() => setExpanded(false)} aria-label="Close enlarged video" />}
    <div className="video-stage">
      <video ref={videoRef} controls controlsList="nofullscreen" disablePictureInPicture preload="metadata" poster={poster} playsInline aria-label={title} />
      {failed && <div className="video-error" role="status"><strong>Trailer could not load</strong><button type="button" onClick={() => setAttempt((value) => value + 1)}>Retry</button><span>The official trailer link is available below.</span></div>}
      <button className="video-enlarge" type="button" onClick={() => setExpanded((value) => !value)} aria-label={expanded ? "Close enlarged video" : "Enlarge video"}>{expanded ? "×" : "⛶"}</button>
    </div>
  </div>;
}
function GameScopeMark() { return <svg className="brand-mark" viewBox="0 0 48 48" aria-hidden="true"><defs><linearGradient id="scope-gradient" x1="8" y1="6" x2="39" y2="42"><stop stopColor="#8ab4ff"/><stop offset="1" stopColor="#5eead4"/></linearGradient></defs><circle cx="24" cy="24" r="18"/><circle cx="24" cy="24" r="8"/><path d="M24 2v9M24 37v9M2 24h9M37 24h9"/><path className="brand-mark-accent" d="M27 17l-7 7 5 2-4 7 9-9-5-2z"/></svg>; }
