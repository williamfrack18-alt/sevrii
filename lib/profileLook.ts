// How a profile looks in /perfiles and in the panel's profile button: the same
// color for the same profile every time, and its initials.
const TONES = [
  ["#1f6f43", "#0b2a19"],
  ["#2b5f8a", "#0c1f30"],
  ["#8a4b2b", "#2e160b"],
  ["#6b3f8a", "#22122f"],
  ["#8a2b4b", "#2e0b18"],
  ["#2b8a83", "#0b2e2b"],
];

export function profileTone(id: string) {
  let h = 0;
  for (const c of id) h = (h * 31 + c.charCodeAt(0)) >>> 0;
  const [a, b] = TONES[h % TONES.length];
  return `linear-gradient(145deg, ${a} 0%, ${b} 100%)`;
}

export function profileInitials(name: string) {
  const words = name.replace(/[·|]/g, " ").split(/\s+/).filter(Boolean);
  return ((words[0]?.[0] || "?") + (words[1]?.[0] || "")).toUpperCase();
}
