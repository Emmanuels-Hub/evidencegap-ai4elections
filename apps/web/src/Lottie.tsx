import { useEffect, useRef } from "react";
import type { AnimationItem } from "lottie-web";
import confirm from "./lottie/confirm.json";
import empty from "./lottie/empty.json";
import loading from "./lottie/loading.json";
import offline from "./lottie/offline.json";

const FILES = { confirm, empty, loading, offline } as const;
export type LottieName = keyof typeof FILES;

const reducedMotion = () => typeof matchMedia === "function" && matchMedia("(prefers-reduced-motion: reduce)").matches;

/**
 * A small decorative animation. The player (about 150 KB) is loaded on demand the first time one is shown. It never carries
 * meaning on its own (always next to text), is hidden from screen readers, and under "reduce motion" shows only its final frame.
 */
export function Lottie({ name, size = 72, loop = false, className = "" }: { name: LottieName; size?: number; loop?: boolean; className?: string }) {
  const box = useRef<HTMLSpanElement>(null);
  useEffect(() => {
    let anim: AnimationItem | undefined;
    let dead = false;
    const calm = reducedMotion();
    void import("lottie-web/build/player/lottie_light").then((mod) => {
      if (dead || !box.current) return;
      const lottie = (mod as { default?: typeof import("lottie-web").default }).default ?? (mod as unknown as typeof import("lottie-web").default);
      anim = lottie.loadAnimation({ container: box.current, renderer: "svg", loop: loop && !calm, autoplay: !calm, animationData: structuredClone(FILES[name]) });
      if (calm) anim.goToAndStop(anim.totalFrames - 1, true);
    }).catch(() => undefined); // an animation that fails to load is simply not shown
    return () => { dead = true; anim?.destroy(); };
  }, [name, loop]);
  return <span ref={box} aria-hidden="true" className={`lottie ${className}`} style={{ width: size, height: size }} />;
}
