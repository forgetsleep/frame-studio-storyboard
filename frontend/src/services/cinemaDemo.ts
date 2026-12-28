import type { Lesson } from "./cinema";
const { sin, cos, PI } = Math;
const frames: Record<string, [number, number]> = {
  极远景: [65, 0.9],
  远景: [122, 0.9],
  全景: [178, 0.9],
  中景: [315, 1.27],
  近景: [460, 1.43],
  特写: [880, 1.57],
  大特写: [1990, 1.605],
};
export function position({ group, name: n }: Lesson, t: number) {
  const p = t * t * (3 - 2 * t),
    u = p * 2 - 1;
  let d = 3.6,
    x = 0,
    yaw = 0,
    person = 0,
    h = 1.24,
    f = 820;
  if (n === "推镜") d = 5 - 2.5 * p;
  if (n === "拉镜") d = 2.5 + 2.5 * p;
  if (n === "变焦推进") {
    d = 5;
    f *= 1 + p;
  }
  if (n === "希区柯克变焦") {
    d = 2.5 + 2.5 * p;
    f *= 1 + p;
    h = 1.32;
  }
  if (n === "移镜") x = 1.05 * u;
  if (n === "摇镜") yaw = 0.34 * u;
  if (n === "固定") person = u;
  if (n === "跟拍") person = x = u * 1.55;
  if (n === "环绕") {
    yaw = -0.62 * u;
    x = -d * sin(yaw);
    d *= cos(yaw);
  }
  if (n === "焦点转移") person = -0.65;
  if (group === "景别") {
    const [scale, center] = frames[n];
    const dist = Math.max(1.65, 820 / scale);
    d = 4.5 + (dist - 4.5) * p;
    h = 0.9 + (center - 0.9) * p;
    f += (scale * dist - 820) * p;
  }
  if (group === "灯光") {
    d = 2;
    h = 1.46;
    f = 1060;
  }
  const lights: Record<string, number[]> = {
    顺光: [0],
    侧光: [-90],
    侧逆光: [-135],
    剪影: [180],
    三点布光: [-45, 45, 145],
  };
  const lamps = (lights[n] ?? []).map((angle, i) => ({
    angle,
    level: n === "三点布光" ? Math.min(1, Math.max(0, 3 * p - i)) : p,
  }));
  return { x, d, h, f, yaw, person, lamps, p };
}
type C = CanvasRenderingContext2D;
function oval(
  c: C,
  x: number,
  y: number,
  a: number,
  b: number,
  color: string | CanvasGradient,
) {
  c.fillStyle = color;
  c.beginPath();
  c.ellipse(x, y, a, b, 0, 0, 2 * PI);
  c.fill();
}
function gradient(
  c: C,
  x: number,
  y: number,
  X: number,
  Y: number,
  ...colors: string[]
) {
  const g = c.createLinearGradient(x, y, X, Y);
  colors.forEach((v, i) => g.addColorStop(i / (colors.length - 1), v));
  return g;
}
// Coordinates in centimetres, with the ground at zero and the eyes at 160 cm.
function actor(c: C, light: string, p: number, turn: number, stride: number) {
  const path = (s: string, col: string | CanvasGradient) => {
    c.fillStyle = col;
    c.fill(new Path2D(s));
  };
  const jacket = gradient(c, -22, 0, 22, 0, "#91402a", "#ed8146", "#bf4d2b");
  const skin = gradient(c, -10, 0, 10, 0, "#c17652", "#f5c095", "#eb9c71");
  const hair = "#28212b";
  for (const i of [-1, 1]) {
    c.save();
    c.translate(i * 8, 86);
    c.rotate(i * stride);
    path("M-9 6 H9 L7 -79 H-7 Z", i === 1 ? "#223747" : "#304858");
    oval(c, 1, -81, 9, 4, "#372f34");
    c.restore();
  }
  oval(c, 0, 152, 14, 23, hair);
  path(
    "M-24 134 Q-20 139 -8 141 H8 Q22 138 24 134 L30 83 L23 81 L17 110 L19 82 Q0 78 -19 82 L-17 110 L-23 81 L-30 83Z",
    jacket,
  );
  for (const i of [-1, 1]) oval(c, i * 26, 79, 3.4, 5, skin);
  path("M-7 149 L-8 137 Q0 128 8 137 L7 149Z", "#bf7354");
  path("M-10 139 Q0 130 10 139 L3 83 H-2Z", "#fff0cd");
  path(
    "M-9 140 L-16 132 L-10 130 L-13 126 L-2 102Z M9 140 L16 132 L10 130 L13 126 L2 102Z",
    "#f39253",
  );
  c.save();
  c.translate(turn * 4, 0);
  path(
    "M-11 162 Q-11 174 0 174 Q12 174 11 161 L9 153 Q5 145 0 145 Q-7 146 -10 155Z",
    skin,
  );
  path(
    "M-12 154 Q-18 174 -3 177 Q13 179 13 162 L11 154 Q10 166 4 170 Q0 166 -9 165Z",
    hair,
  );
  for (const i of [-1, 1]) {
    c.save();
    c.scale(i, 1);
    path("M1.8 160 Q5 162.5 8.5 160 Q5 158 1.8 160", "#fdf0d5");
    oval(c, 5, 160, 1.4, 1.33, "#3a4a46");
    oval(c, 5, 160, 0.72, 1, "#171826");
    oval(c, 4.5, 160.6, 0.28, 0.28, "white");
    path(
      "M1.8 160 Q5 163 9 160.6 Q5 162 1.8 160 M2 163 Q5 165.5 8.7 163.7 Q5 164 2.4 162.6",
      hair,
    );
    oval(c, 6, 156, 2.8, 1.25, "#dc604733");
    c.restore();
  }
  path("M0 160 L-1.4 155 L1 155Z", "#c47150");
  path("M-3.3 152 Q0 150.7 3.3 152 Q0 149 -3.3 152", "#a44740");
  c.restore();
  if (light) {
    const strength = light === "三点布光" ? Math.min(1, p * 3) : p;
    const fill = light === "三点布光" ? Math.max(0, Math.min(1, p * 3 - 1)) : 0;
    const rim =
      light === "三点布光"
        ? Math.max(0, p * 3 - 2)
        : light === "侧逆光"
          ? p
          : 0;
    c.save();
    c.globalCompositeOperation = "source-atop";
    const shade = (alpha: number) => "rgba(15,23,38," + alpha + ")";
    const a =
      light === "剪影"
        ? 0.97
        : light === "侧逆光"
          ? 0.73
          : light === "顺光"
            ? 0.04
            : 0.08;
    const b =
      light === "顺光" ? 0.08 : light === "剪影" ? 0.97 : 0.91 - 0.48 * fill;
    c.fillStyle = gradient(
      c,
      -10,
      0,
      10,
      0,
      shade(0.85 + (a - 0.85) * strength),
      shade(0.85 + (b - 0.85) * strength),
    );
    c.fillRect(-45, 0, 90, 190);
    if (rim) {
      c.globalAlpha = rim;
      c.strokeStyle = "#ffe6a2";
      c.lineWidth = 1.6;
      c.scale(light === "三点布光" ? -1 : 1, 1);
      c.stroke(
        new Path2D(
          "M-14 141 Q-19 178 0 177 M-12 139 Q-24 137 -24 131 L-27 114",
        ),
      );
    }
    c.restore();
  }
}
function cut(c: C, n: string, t: number) {
  function scene(night: boolean) {
    c.fillStyle = gradient(
      c,
      0,
      0,
      0,
      405,
      ...(night
        ? ["#101a3c", "#46618d", "#d3af9d"]
        : ["#e57654", "#ffca84", "#fff3ca"]),
    );
    c.fillRect(0, 0, 720, 405);
    if (night)
      for (let i = 0; i < 70; i++)
        oval(c, (i * 97) % 720, (i * i * 17) % 180, 1, 1, "#fffadd");
    const x = n === "匹配剪辑" ? 475 : night ? 220 : 505;
    oval(c, x, 132, 44, 44, night ? "#fcf6cf" : "#fff2bb");
    for (let j = 0; j < 3; j++) {
      c.beginPath();
      c.moveTo(0, 315);
      for (let i = 0; i <= 720; i += 4)
        c.lineTo(
          i,
          210 +
            j * 34 +
            32 * sin(i / 71 + j * 2 + (night ? 2 : 0)) +
            9 * sin(i / 23 + j),
        );
      c.lineTo(720, 330);
      c.lineTo(0, 330);
      c.fillStyle = (
        night
          ? ["#415173", "#293b59", "#132c44"]
          : ["#cf7654", "#a95143", "#593b3b"]
      )[j];
      c.fill();
    }
    c.fillStyle = night ? "#284864" : "#c47a56";
    c.fillRect(0, 294, 720, 111);
    for (let i = 0; i < 25; i++) {
      c.fillStyle = "#fff3b280";
      c.fillRect(
        x - 18 + 9 * sin(i + t * 7),
        298 + i * 4,
        40 + 25 * cos(i * 2 + t * 4),
        1.5,
      );
    }
  }
  c.save();
  scene(false);
  if (n === "叠化") {
    c.globalAlpha = Math.min(1, Math.max(0, (t - 0.28) / 0.44));
    scene(true);
  } else if (t >= 0.5) scene(true);
  if (n === "淡出淡入") {
    c.globalAlpha = Math.max(0, 1 - Math.abs(t - 0.5) * 4);
    c.fillStyle = "#101116";
    c.fillRect(0, 0, 720, 405);
  }
  if (n === "遮挡转场") {
    c.fillStyle = "#19212a";
    c.fillRect((t - 0.5) * 2300 - 400, 0, 800, 405);
  }
  c.restore();
}
export function draw(c: C, layer: C, l: Lesson, t: number) {
  c.setTransform(c.canvas.width / 720, 0, 0, c.canvas.height / 405, 0, 0);
  if (l.group === "转场") {
    cut(c, l.name, t);
    return;
  }
  const { x, d, h, f, yaw, person, p } = position(l, t);
  function project(X: number, Y: number, Z: number) {
    const z = (Z + d) * cos(yaw) + (X - x) * sin(yaw);
    const k = f / Math.max(0.05, z);
    return {
      u: 360 + k * ((X - x) * cos(yaw) - (Z + d) * sin(yaw)),
      v: 202.5 - k * (Y - h),
      k,
      z,
    };
  }
  const lighting = l.group === "灯光";
  c.fillStyle = lighting ? "#263442" : "#abcecf";
  c.fillRect(0, 0, 720, 405);
  c.save();
  if (l.name === "焦点转移") c.filter = "blur(" + (1 - p) * 6 + "px)";
  if (lighting) {
    c.globalAlpha = l.name === "剪影" ? p : 0.12;
    c.fillStyle = gradient(c, 0, 0, 720, 405, "#fff4cc", "#edc393");
    c.fillRect(0, 0, 720, 405);
  } else {
    c.fillStyle = gradient(c, 0, 0, 0, 210, "#72aeb7", "#fff2ce");
    c.fillRect(0, 0, 720, 215);
    c.fillStyle = gradient(c, 0, 202, 0, 405, "#9b8978", "#e6c89c");
    c.fillRect(0, 202, 720, 210);
    function wall(X: number, Z: number, w: number, H: number, col: string) {
      const a = project(X, H, Z),
        b = project(X + w, H, Z),
        e = project(X + w, 0, Z),
        g = project(X, 0, Z);
      if (Math.min(a.z, b.z) < 0.1) return;
      c.fillStyle = col;
      c.beginPath();
      c.moveTo(a.u, a.v);
      c.lineTo(b.u, b.v);
      c.lineTo(e.u, e.v);
      c.lineTo(g.u, g.v);
      c.fill();
    }
    for (let i = -15; i <= 15; i++) {
      const z = 14 + sin(i * 7) * 1.5;
      wall(i * 2, z, 2.1, 4 + sin(i * 2), i % 2 ? "#c07052" : "#e3ae77");
      wall(i * 2 + 0.5, z - 0.1, 0.68, 2.9, "#375963");
      wall(i * 2 + 0.55, z - 0.2, 0.6, 2.5, "#27404b");
    }
    for (let j = 11; j >= -1; j -= 2) {
      const a = project(-8, 0, j),
        b = project(8, 0, j);
      if (a.z > 0 && b.z > 0) {
        c.strokeStyle = "#785c5144";
        c.beginPath();
        c.moveTo(a.u, a.v);
        c.lineTo(b.u, b.v);
        c.stroke();
      }
      for (const i of [-1, 1]) {
        const X = i * 2.3;
        wall(X, j, 0.46, 5, "#ad6447");
        wall(X, j - 0.01, 0.3, 5, "#f3c788");
        wall(X - 0.09, j - 0.03, 0.62, 0.25, "#875340");
        const tree = project(i * 3.45, 2, j + 0.4);
        if (tree.z > 0.4) {
          wall(i * 3.45 - 0.1, j + 0.4, 0.2, 2, "#6a4a35");
          oval(c, tree.u, tree.v, tree.k * 0.85, tree.k * 1.4, "#305550");
        }
      }
    }
  }
  c.restore();
  const a = project(person, 0, 0);
  if (!lighting) oval(c, a.u, a.v, a.k * 0.35, a.k * 0.055, "#44302566");
  layer.resetTransform();
  layer.clearRect(0, 0, layer.canvas.width, layer.canvas.height);
  const scale = layer.canvas.width / 720;
  layer.setTransform(
    (scale * a.k) / 100,
    0,
    0,
    (-scale * a.k) / 100,
    a.u * scale,
    a.v * scale,
  );
  actor(
    layer,
    lighting ? l.name : "",
    p,
    sin(yaw),
    ["跟拍", "固定"].includes(l.name) ? 0.32 * sin(t * PI * 8) : 0,
  );
  c.save();
  if (l.name === "焦点转移") c.filter = "blur(" + p * 7 + "px)";
  c.drawImage(layer.canvas, 0, 0, 720, 405);
  c.restore();
}
