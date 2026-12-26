/** Autopilot für „Alpine Rush“ – nur für Tests und Testaufnahmen (nicht im Spiel). */
import type { Input, Skier } from "../games/alpin/physics";
import { clamp, type Track } from "../games/alpin/track";

/** skill 0…1: wie konsequent in die Hocke gegangen wird */
export function pilot(track: Track, s: Skier, skill = 1): Input {
  const v = Math.hypot(s.vx, s.vd);
  const g = track.gates[s.gate];
  // Zielpunkt ein Stück voraus auf der Verbindung der Tore (Pistenverlauf + Versatz)
  const td0 = s.d + clamp(v * 0.62, 7, 26);
  let i0 = s.gate;
  while (i0 < track.gates.length && track.gates[i0]!.d < td0) i0++;
  const b = track.gates[i0];
  const a = track.gates[i0 - 1];
  const offA = a ? a.x - track.cx(a.d) : 0;
  const offB = b ? b.x - track.cx(b.d) : 0;
  const da = a ? a.d : 0;
  const db = b ? b.d : track.length;
  let f = clamp((td0 - da) / Math.max(1, db - da), 0, 1);
  f = f * f * (3 - 2 * f);
  let td = td0;
  let tx = track.cx(td0) + offA + (offB - offA) * f;
  // Hindernissen ausweichen
  for (let i = s.obs; i < track.obstacles.length; i++) {
    const o = track.obstacles[i]!;
    if (o.d > s.d + v * 1.1) break;
    if (o.d < s.d) continue;
    const at = s.x + ((s.vx / Math.max(1, s.vd)) * (o.d - s.d));
    if (Math.abs(at - o.x) < o.r + 1.4) {
      tx = o.x + (at >= o.x ? 1 : -1) * (o.r + 3);
      td = o.d;
      break;
    }
  }
  const want = Math.atan2(tx - s.x, Math.max(3, td - s.d));
  const dir = Math.atan2(s.vx, s.vd);
  const err = want - (s.a * 0.7 + dir * 0.3);
  return { steer: clamp(err * 4, -1, 1), tuck: skill > 0.5 && Math.abs(err) < 0.12, brake: v > 14 && Math.abs(err) > 0.4, jump: false };
}
