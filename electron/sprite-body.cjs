// 桌面精靈的純函式（tests/test_sprite.cjs）：不碰 Electron，只算位置。
const SIZES = { s: 0.76, m: 1, l: 1.3 };
const PET = { w: 440, h: 390, foot: 56, r: 30, tall: 96, eye: 125 };  // 視窗大小、腳底離視窗下緣、身體大約的半徑、站著多高、眼睛離視窗下緣（都是 m 的大小；和 web/js/sprite/pet.js 一致）

const clamp = (v, lo, hi) => Math.max(lo, Math.min(Math.max(lo, hi), v));
/* 放進工作區裡（視窗比工作區大就靠左上） */
const inside = (area, x, y, w, h) => [Math.round(clamp(x, area.x, area.x + area.width - w)), Math.round(clamp(y, area.y, area.y + area.height - h))];
/* 腳底站的位置（x 是中間、y 是腳底）→ 視窗的範圍。視窗比角色大一圈，靠邊時會超出螢幕，那是透明的 */
function petBounds(at, k) { const w = Math.round(PET.w * k), h = Math.round(PET.h * k); return { x: Math.round(at.x - w / 2), y: Math.round(at.y - h + PET.foot * k), width: w, height: h }; }
/* 站得住的地方：整隻都看得到；貼著左右邊就算靠邊（只露出半身） */
function stand(area, at, k) {
  const r = PET.r * k, x = clamp(at.x, area.x + r * 0.2, area.x + area.width - r * 0.2), y = clamp(at.y, area.y + PET.tall * k, area.y + area.height);
  const edge = x < area.x + r * 0.9 ? "l" : x > area.x + area.width - r * 0.9 ? "r" : "";
  return { x: edge === "l" ? area.x : edge === "r" ? area.x + area.width : x, y, edge };
}
/* 打開選單放不放得下整圈（m 的大小：左右各 212、腳底往上 252、往下 56）。底下不夠就往上提（lift，頁面自己畫，視窗不動）；
   左右或上面不夠才要換地方（warp，最近的那一點） */
function plan(area, at, k) {
  const R = area.x + area.width, B = area.y + area.height, lift = clamp(at.y + 56 * k - B, 0, 56 * k), x = clamp(at.x, area.x + 212 * k, R - 212 * k), low = at.y - lift - 252 * k < area.y, warp = Math.abs(x - at.x) > 2 || low;
  return warp ? { warp, x, y: clamp(at.y, area.y + 252 * k, B - 56 * k), lift: 0 } : { warp, x: at.x, y: at.y, lift: Math.round(lift / k) };
}
/* 整個視窗都放進工作區的位置 */
function room(area, at, k) { const w = PET.w * k, h = PET.h * k; return { x: clamp(at.x, area.x + w / 2, area.x + area.width - w / 2), y: clamp(at.y, area.y + h - PET.foot * k, area.y + area.height - PET.foot * k) }; }
/* 滑鼠在不在看得到的地方：hits 是頁面回報的圓和方塊（視窗裡的座標，m 的大小） */
const hit = (hits, x, y) => (hits || []).some((h) => (h.r != null ? (x - h.x) * (x - h.x) + (y - h.y) * (y - h.y) <= h.r * h.r : x >= h.x && y >= h.y && x <= h.x + h.w && y <= h.y + h.h));
/* 丟出去：滑一段、碰到邊彈回來、慢慢停。回傳下一格；bump 是碰到邊的力道 */
function glide(s, area, k, dt) {
  const r = PET.r * k, L = area.x + r, R = area.x + area.width - r, T = area.y + PET.tall * k, B = area.y + area.height; let { x, y, vx, vy } = s, bump = 0;
  x += vx * dt; y += vy * dt; if (x < L || x > R) { bump = Math.abs(vx); vx *= -0.52; x = clamp(x, L, R); } if (y < T || y > B) { bump = Math.max(bump, Math.abs(vy)); vy *= -0.46; y = clamp(y, T, B); }
  const f = Math.pow(0.9962, dt); return { x, y, vx: vx * f, vy: vy * f, bump, done: Math.hypot(vx, vy) < 0.03 };
}
/* 面板放在滑鼠（或選取範圍）旁邊，不蓋到那一行：右下優先，放不下就左邊、上面 */
function beside(area, p, w, h, gap = 20) {
  const x = p.x + gap + w <= area.x + area.width ? p.x + gap : p.x - gap - w >= area.x ? p.x - gap - w : p.x - w / 2, y = p.y + 14 + h <= area.y + area.height ? p.y + 14 : p.y - 26 - h >= area.y ? p.y - 26 - h : p.y - h / 2; return inside(area, x, y, w, h);
}
module.exports = { SIZES, PET, clamp, inside, petBounds, stand, room, plan, hit, glide, beside };
