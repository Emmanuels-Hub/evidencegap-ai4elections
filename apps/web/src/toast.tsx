import { useEffect, useState } from "react";
import { Lottie } from "./Lottie";

/** A short confirmation that a decision was saved. Plays the check animation next to the words; the words carry the meaning. */
const listeners = new Set<(msg: string) => void>();
export const showToast = (msg: string) => listeners.forEach((l) => l(msg));

export function Toaster() {
  const [msg, setMsg] = useState<string | null>(null);
  useEffect(() => {
    let timer: ReturnType<typeof setTimeout> | undefined;
    const on = (m: string) => { setMsg(m); clearTimeout(timer); timer = setTimeout(() => setMsg(null), 3200); };
    listeners.add(on);
    return () => { listeners.delete(on); clearTimeout(timer); };
  }, []);
  if (!msg) return null;
  return <div className="toast" role="status" key={msg + Date.now()}><Lottie name="confirm" size={44} /><span>{msg}</span></div>;
}
