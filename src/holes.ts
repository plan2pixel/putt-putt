// The course. Every hole is drawn on the same 1000 x 620 field.

export const FIELD_W = 1000;
export const FIELD_H = 620;

export interface Rect { x: number; y: number; w: number; h: number }
export interface Wall extends Rect { angle?: number }
export interface Slope extends Rect { fx: number; fy: number }
export interface Hole {
  name?: string;
  par: number;
  tee: { x: number; y: number };
  cup: { x: number; y: number };
  walls?: Wall[];
  bumpers?: { x: number; y: number; r: number }[];
  sand?: Rect[];
  water?: Rect[];
  slopes?: Slope[];
  windmill?: { x: number; y: number; len: number; speed: number };
  movers?: (Rect & { axis: "x" | "y"; range: number; speed: number })[];
}

export const HOLES: Hole[] = [
  {
    name: "Warm up",
    par: 2,
    tee: { x: 150, y: 310 },
    cup: { x: 850, y: 310 },
    walls: [
      { x: 0, y: 0, w: 1000, h: 140 },
      { x: 0, y: 480, w: 1000, h: 140 },
    ],
  },
  {
    name: "Bumper alley",
    par: 2,
    tee: { x: 140, y: 500 },
    cup: { x: 860, y: 120 },
    bumpers: [
      { x: 500, y: 310, r: 42 },
      { x: 330, y: 190, r: 30 },
      { x: 670, y: 430, r: 30 },
      { x: 700, y: 200, r: 24 },
    ],
  },
  {
    name: "Round the bend",
    par: 3,
    tee: { x: 200, y: 140 },
    cup: { x: 800, y: 140 },
    walls: [{ x: 470, y: 0, w: 60, h: 440 }],
    bumpers: [{ x: 500, y: 560, r: 26 }],
  },
  {
    name: "Beach day",
    par: 2,
    tee: { x: 140, y: 310 },
    cup: { x: 880, y: 310 },
    sand: [
      { x: 380, y: 170, w: 260, h: 280 },
      { x: 740, y: 40, w: 180, h: 120 },
    ],
    walls: [
      { x: 0, y: 0, w: 1000, h: 60 },
      { x: 0, y: 560, w: 1000, h: 60 },
    ],
  },
  {
    name: "The bridge",
    par: 3,
    tee: { x: 130, y: 500 },
    cup: { x: 870, y: 130 },
    water: [
      { x: 380, y: 0, w: 240, h: 250 },
      { x: 380, y: 370, w: 240, h: 250 },
    ],
    walls: [
      { x: 380, y: 250, w: 240, h: 14 },
      { x: 380, y: 356, w: 240, h: 14 },
    ],
  },
  {
    name: "Windmill",
    par: 3,
    tee: { x: 140, y: 310 },
    cup: { x: 870, y: 310 },
    walls: [
      { x: 470, y: 0, w: 60, h: 190 },
      { x: 470, y: 430, w: 60, h: 190 },
    ],
    windmill: { x: 500, y: 310, len: 230, speed: 1.3 },
  },
  {
    name: "Downhill",
    par: 3,
    tee: { x: 130, y: 520 },
    cup: { x: 870, y: 110 },
    slopes: [{ x: 300, y: 0, w: 420, h: 620, fx: 0, fy: 1 }],
    bumpers: [{ x: 510, y: 560, r: 22 }],
  },
  {
    name: "Zig zag",
    par: 4,
    tee: { x: 140, y: 110 },
    cup: { x: 860, y: 510 },
    walls: [
      { x: 300, y: 0, w: 40, h: 440 },
      { x: 620, y: 180, w: 40, h: 440 },
    ],
    sand: [{ x: 360, y: 470, w: 240, h: 130 }],
  },
  {
    name: "Grand finale",
    par: 3,
    tee: { x: 110, y: 310 },
    cup: { x: 900, y: 310 },
    bumpers: [
      { x: 300, y: 160, r: 30 },
      { x: 300, y: 460, r: 30 },
      { x: 700, y: 160, r: 30 },
      { x: 700, y: 460, r: 30 },
    ],
    movers: [{ x: 480, y: 210, w: 40, h: 200, axis: "y", range: 170, speed: 1.4 }],
    sand: [{ x: 780, y: 60, w: 200, h: 140 }, { x: 780, y: 420, w: 200, h: 140 }],
    water: [{ x: 560, y: 260, w: 90, h: 100 }],
  },
];
