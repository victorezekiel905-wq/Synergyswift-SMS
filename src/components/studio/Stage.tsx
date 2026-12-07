"use client";
/**
 * What the projector shows, drawn from a Program: the slide (text, Bible, song, picture, video or a
 * camera), the layout with a camera, a name caption, a scrolling message and the school's logo.
 * The same drawing is used for the output window and the console's small preview and live monitors,
 * so what the operator sees is what the hall sees. Sizes follow the box (16:9), not the screen.
 */
import { useEffect, useRef } from "react";
import { DEFAULT_THEME, PANEL_NAMES, videoEmbed, type Program, type Slide } from "@/lib/studio/show";
import { builtinOf } from "@/lib/studio/standby";

export type Streams = Map<string, MediaStream>;

export function CamVideo({ stream, muted = true, fit = "cover", label = true, className = "" }: { stream: MediaStream | null | undefined; muted?: boolean; fit?: "cover" | "contain"; label?: boolean; className?: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    if (v.srcObject !== (stream ?? null)) v.srcObject = stream ?? null;
    if (!stream) return;
    // The browser can stop a live picture (a second picture starting, a stall, the phone flipping
    // cameras, a window in the background): start it again whenever that happens.
    const go = () => {
      if (v.srcObject !== stream) v.srcObject = stream;
      if (v.paused || v.readyState < 2) v.play().catch(() => undefined);
    };
    go();
    const evs = ["loadedmetadata", "pause", "stalled", "suspend", "emptied"] as const;
    for (const e of evs) v.addEventListener(e, go);
    stream.addEventListener?.("addtrack", go);
    const t = window.setInterval(go, 1500);
    return () => { for (const e of evs) v.removeEventListener(e, go); stream.removeEventListener?.("addtrack", go); window.clearInterval(t); };
  }, [stream]);
  return stream
    ? <video ref={ref} autoPlay playsInline muted={muted} className={`h-full w-full bg-black ${fit === "contain" ? "object-contain" : "object-cover"} ${className}`} />
    : label ? <div className={`grid h-full w-full place-items-center bg-slate-900 text-[2.2cqw] text-slate-400 ${className}`}>Camera not connected</div> : <div className={`h-full w-full bg-black ${className}`} />;
}

/** A video file. If the browser will not start it with sound (often the case for a second video on a
 *  split screen), it plays without sound rather than staying still. */
function FileVideo({ src }: { src: string }) {
  const ref = useRef<HTMLVideoElement>(null);
  useEffect(() => {
    const v = ref.current;
    if (!v) return;
    v.play().catch(e => { if ((e as Error)?.name === "NotAllowedError") { v.muted = true; v.play().catch(() => undefined); } });
  }, [src]);
  return <video ref={ref} src={src} autoPlay playsInline controls={false} className="absolute inset-0 h-full w-full bg-black object-contain" />;
}

/** Font size that keeps long passages on one screen. */
const fit = (chars: number, base: number) => base * Math.max(0.42, Math.min(1, Math.sqrt(260 / Math.max(chars, 1))));

/** `k` enlarges the words in a narrow, tall split-screen panel (sizes follow the box's width). */
function SlideBody({ slide, streams, monitor, videoKey, k = 1, panel = false }: { slide: Slide; streams: Streams; monitor?: boolean; videoKey?: number; k?: number; panel?: boolean }) {
  if (slide.kind === "image") return <img src={slide.url} alt={slide.title ?? ""} className="absolute inset-0 h-full w-full object-contain" />;
  // In a narrow split-screen panel the whole camera picture shows (not just its middle strip).
  if (slide.kind === "camera") return <div className="absolute inset-0"><CamVideo stream={streams.get(slide.cameraId)} fit={panel ? "contain" : "cover"} label={monitor} /></div>;
  if (slide.kind === "video") {
    if (monitor) return <div className="absolute inset-0 grid place-items-center bg-black text-[3cqw] text-white/80">▶ {slide.title || "Video"}</div>;
    const v = videoEmbed(slide.url);
    return v.kind === "youtube"
      ? <iframe key={videoKey} src={v.src} title={slide.title ?? "Video"} className="absolute inset-0 h-full w-full" allow="autoplay; encrypted-media; picture-in-picture" allowFullScreen />
      : <FileVideo key={videoKey} src={v.src} />;
  }
  if (slide.kind === "song") {
    const chars = slide.lines.join(" ").length;
    return (
      <div className="flex h-full flex-col justify-center px-[6cqw]">
        {slide.lines.map((l, i) => <p key={i} className="font-semibold leading-tight" style={{ fontSize: `${fit(chars, 4.6) * k}cqw` }}>{l}</p>)}
      </div>
    );
  }
  const body = slide.body;
  return (
    <div className="flex h-full flex-col justify-center gap-[2cqw] px-[6cqw]">
      {slide.kind === "text" && slide.title ? <h2 className="font-bold leading-tight" style={{ fontSize: `${(body ? 4.4 : 6.5) * k}cqw`, color: "var(--accent)" }}>{slide.title}</h2> : null}
      {body ? <p className="whitespace-pre-line font-medium leading-snug" style={{ fontSize: `${fit(body.length, slide.kind === "bible" ? 4.4 : 4.8) * k}cqw` }}>{body}</p> : null}
      {slide.kind === "bible" ? <p className="font-semibold" style={{ fontSize: `${2.6 * k}cqw`, color: "var(--accent)" }}>{slide.title}</p> : null}
      {slide.kind === "text" && slide.small ? <p className="opacity-75" style={{ fontSize: `${2.2 * k}cqw` }}>{slide.small}</p> : null}
    </div>
  );
}

const BUILTIN_BG: Record<string, string> = {
  aurora: "linear-gradient(120deg,#0f2027,#2c5364,#6a3093,#1d976c,#0f2027)",
  sunrise: "linear-gradient(160deg,#ff9a44,#fc6076,#6a3093,#ff9a44)",
  ocean: "linear-gradient(200deg,#021b79,#0575e6,#00c6ff,#021b79)",
  gold: "radial-gradient(circle at 50% 50%,#f5c542 0%,#7a5200 38%,#120d00 78%)"
};
const STARS = Array.from({ length: 70 }, (_, i) => `radial-gradient(${(i % 3) * 0.08 + 0.12}cqw ${(i % 3) * 0.08 + 0.12}cqw at ${(i * 37) % 100}% ${(i * 61 + 13) % 100}%, #fff, transparent)`).join(",");

/** The standby screen: what the audience sees when nothing is live. Black when none is chosen. */
export function StandbyView({ value, school, theme }: { value: string | null | undefined; school?: { name: string; logo: string | null } | null; theme?: Program["theme"] }) {
  const b = builtinOf(value);
  const bg = { ...DEFAULT_THEME, ...theme }.background;
  let inner: React.ReactNode = null;
  if (b === "logo") {
    inner = (
      <div className="absolute inset-0 grid place-items-center" style={{ background: bg }}>
        {school?.logo ? <img src={school.logo} alt={school.name} className="max-h-[50%] max-w-[50%] object-contain" />
          : <p className="px-[6cqw] text-center text-[5cqw] font-bold text-white">{school?.name ?? ""}</p>}
      </div>
    );
  } else if (b === "stars") {
    inner = (
      <div className="absolute inset-0 bg-[#050816]">
        <div className="absolute inset-0 animate-[ss-twinkle_4s_ease-in-out_infinite]" style={{ backgroundImage: STARS }} />
        <div className="absolute inset-0 animate-[ss-twinkle_6s_ease-in-out_infinite_reverse] [transform:scale(1.3)_rotate(12deg)]" style={{ backgroundImage: STARS }} />
      </div>
    );
  } else if (b === "gold") {
    inner = <div className="absolute inset-0 bg-black"><div className="absolute inset-[-20%] animate-[ss-breathe_8s_ease-in-out_infinite]" style={{ background: BUILTIN_BG.gold }} /></div>;
  } else if (b) {
    inner = <div className="absolute inset-0 animate-[ss-pan_18s_ease_infinite]" style={{ background: BUILTIN_BG[b], backgroundSize: "400% 400%" }} />;
  } else if (value) {
    // A picture or GIF (GIFs move on their own).
    inner = <img src={value} alt="" className="absolute inset-0 h-full w-full object-cover" />;
  }
  return (
    <div className="absolute inset-0 bg-black">
      {inner}
      <style>{`@keyframes ss-pan { 0%,100% { background-position: 0% 50% } 50% { background-position: 100% 50% } }
@keyframes ss-twinkle { 0%,100% { opacity: .35 } 50% { opacity: 1 } }
@keyframes ss-breathe { 0%,100% { transform: scale(1); opacity: .75 } 50% { transform: scale(1.15); opacity: 1 } }`}</style>
    </div>
  );
}

/** Nothing live: no slide, panels, camera, logo, caption, message or background. */
export const isIdle = (p: Program) => Boolean(p.holding) || (!p.slide && !p.split && !p.camera && !p.logo && !p.lowerThird && !p.ticker && !p.clear);

export function Stage({ program, streams, school, monitor = false, videoKey, className = "" }: {
  program: Program; streams: Streams; school?: { name: string; logo: string | null } | null; monitor?: boolean; videoKey?: number; className?: string;
}) {
  // Nothing live (or Standby pressed): the standby screen, so the audience never sees an empty slide.
  if (isIdle(program)) return (
    <div className={`relative aspect-video w-full select-none overflow-hidden ${className}`} style={{ containerType: "size" }}>
      <StandbyView value={program.standby} school={school} theme={program.theme} />
      {program.black ? <div className="absolute inset-0 bg-black" /> : null}
      {monitor && program.holding ? <span className="absolute left-[1.5cqw] top-[1.5cqw] rounded bg-amber-400 px-[1cqw] text-[3cqw] font-bold text-black">STANDBY</span> : null}
    </div>
  );
  const t = { ...DEFAULT_THEME, ...program.theme };
  const split = program.split && program.split.panels.length >= 2 ? program.split : null;
  // A split screen shows its panels instead of the one slide (cameras go into panels too).
  const slide = split ? null : program.slide;
  const cam = program.camera ? streams.get(program.camera) : undefined;
  const hasCam = !split && Boolean(program.camera) && !(slide?.kind === "camera");
  const layout = hasCam ? program.layout : "full";
  const showSlide = Boolean(slide) && !program.clear;
  const style = {
    containerType: "size", background: t.backgroundImage ? `center / cover no-repeat url("${t.backgroundImage}"), ${t.background}` : t.background, color: t.color,
    fontFamily: t.font === "serif" ? "Georgia, 'Times New Roman', serif" : "system-ui, 'Segoe UI', Roboto, sans-serif", textAlign: t.align, ["--accent" as string]: t.accent
  } as React.CSSProperties;
  return (
    <div className={`relative aspect-video w-full select-none overflow-hidden ${className}`} style={style}>
      {/* A camera behind, beside or under the slide. */}
      {hasCam && layout === "full" ? <div className="absolute inset-0"><CamVideo stream={cam} label={monitor} /></div> : null}
      {hasCam && layout === "lower" ? <div className="absolute inset-0"><CamVideo stream={cam} label={monitor} /></div> : null}
      {hasCam && layout === "split" ? <div className="absolute inset-y-0 left-0 w-1/2"><CamVideo stream={cam} label={monitor} /></div> : null}

      {showSlide && slide ? (
        layout === "lower" ? (
          slide.kind === "image" || slide.kind === "video" || slide.kind === "camera" ? null : (
            <div className="absolute inset-x-[3cqw] bottom-[3cqw] rounded-[1cqw] bg-black/70 py-[1.6cqw]">
              <div className="px-[2cqw]">
                {slide.kind === "song" ? slide.lines.map((l, i) => <p key={i} className="font-semibold leading-tight" style={{ fontSize: "3.2cqw" }}>{l}</p>)
                  : <p className="font-medium leading-snug" style={{ fontSize: "2.8cqw" }}>{slide.kind === "bible" ? `${slide.body}  (${slide.title})` : slide.kind === "text" ? [slide.title, slide.body].filter(Boolean).join(": ") : ""}</p>}
              </div>
            </div>
          )
        ) : (
          <div className={`absolute ${layout === "split" ? "inset-y-0 right-0 w-1/2" : "inset-0"} ${hasCam && layout === "full" && slide.kind !== "image" && slide.kind !== "video" ? "bg-black/55" : ""}`} style={{ containerType: "size" }}>
            <SlideBody slide={slide} streams={streams} monitor={monitor} videoKey={videoKey} />
          </div>
        )
      ) : null}

      {split && !program.clear ? (
        <div className="absolute inset-0 flex gap-[0.6cqw]">
          {split.panels.map((s, i) => (
            <div key={i} className={`relative h-full min-w-0 flex-1 overflow-hidden ${s && (s.kind === "image" || s.kind === "video" || s.kind === "camera") ? "bg-black" : ""}`} style={{ containerType: "size" }}>
              {s ? <SlideBody slide={s} streams={streams} monitor={monitor} videoKey={videoKey} k={split.panels.length === 2 ? 1.5 : 1.9} panel /> : null}
              {/* On the operator's monitors only: which panel the next slide goes to. */}
              {monitor && split.panels.length > 1 ? (
                <div className={`pointer-events-none absolute inset-0 ${i === split.active ? "ring-[0.5cqw] ring-inset ring-emerald-400" : "ring-1 ring-inset ring-white/20"}`}>
                  <span className={`absolute left-[1.5cqw] top-[1.5cqw] rounded px-[1cqw] text-[4cqw] font-bold ${i === split.active ? "bg-emerald-400 text-black" : "bg-black/60 text-white/80"}`}>{PANEL_NAMES[split.panels.length]?.[i] ?? i + 1}</span>
                </div>
              ) : null}
            </div>
          ))}
        </div>
      ) : null}

      {hasCam && layout === "pip" ? <div className="absolute bottom-[3cqw] right-[3cqw] aspect-video w-[30%] overflow-hidden rounded-[0.8cqw] shadow-2xl ring-2 ring-white/70"><CamVideo stream={cam} label={monitor} /></div> : null}

      {program.lowerThird ? (
        <div className="absolute bottom-[8cqw] left-[4cqw] max-w-[70%] text-left">
          <div className="rounded-t-[0.6cqw] px-[2cqw] py-[0.8cqw] text-[3.4cqw] font-bold leading-tight text-black" style={{ background: t.accent }}>{program.lowerThird.name}</div>
          {program.lowerThird.role ? <div className="rounded-b-[0.6cqw] bg-black/80 px-[2cqw] py-[0.6cqw] text-[2.2cqw] text-white">{program.lowerThird.role}</div> : null}
        </div>
      ) : null}

      {program.ticker ? (
        <div className="absolute inset-x-0 bottom-0 overflow-hidden whitespace-nowrap bg-black/80 py-[0.8cqw] text-[2.4cqw] font-semibold text-white">
          <span className="inline-block animate-[ss-ticker_22s_linear_infinite] pl-[100%]">{program.ticker}</span>
        </div>
      ) : null}

      {program.logo && school?.logo ? (
        program.clear || (!slide && !split)
          ? <div className="absolute inset-0 grid place-items-center"><img src={school.logo} alt={school.name} className="max-h-[45%] max-w-[45%] object-contain" /></div>
          : <img src={school.logo} alt="" className="absolute right-[2cqw] top-[2cqw] h-[8cqw] w-auto object-contain opacity-90" />
      ) : null}

      {program.black ? <div className="absolute inset-0 bg-black" /> : null}
      <style>{`@keyframes ss-ticker { from { transform: translateX(0) } to { transform: translateX(-100%) } }`}</style>
    </div>
  );
}
