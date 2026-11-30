import { Container, Graphics, Text, type Application, type Ticker } from "pixi.js";
import type { Appearance } from "@/lib/office/appearance";
import type { ScreenKind } from "@/lib/office/categories";
import type { AgentState } from "@/lib/office/events";
import type { Desk, OfficeLayout } from "@/lib/office/layout";
import { nextWanderDelayMs, pickWander, roomProps, stepToward, WALK_SPEED, type Point, type RoomProps } from "./motion";

/**
 * Escena 2D de la oficina con PixiJS. Arte propio dibujado con formas (sin imágenes de terceros).
 * Regla de rendimiento de PixiJS: la geometría se dibuja UNA vez; las animaciones solo mueven/escalan,
 * tiñen o muestran/ocultan piezas ya dibujadas.
 *
 * Comportamiento: cada agente está sentado en su puesto con su PC. Solo se levanta cuando hace falta:
 * reuniones de equipo (planificación y cierre), pasar el trabajo a un compañero y, rara vez, una pausa para el
 * café (nunca en modo enfoque). Con "reducir movimiento" no hay paseos ni confeti: solo estados.
 */
export type Theme = { surface: string; foreground: string; muted: string; border: string; accent: string; danger: string };

export type SceneAgent = { id: string; name: string; appearance: Appearance; focus: boolean; screen: ScreenKind };
export type SceneMeeting = { taskId: string; kind: "planning" | "closing"; agentIds: string[] };

type Move = { to: Point; pauseMs: number; bubble?: string; prop?: "coffee" };

type Avatar = {
  id: string;
  name: string;
  focus: boolean;
  root: Container;
  body: Container;
  ring: Graphics;
  indicators: Record<"thinking" | "using_tool" | "waiting_approval" | "done" | "error", Container>;
  dots: Graphics[];
  hand: Graphics;
  cup: Graphics;
  bubble: Container;
  bubbleText: Text;
  screenOff: Graphics;
  screenLines: Container;
  screen: ScreenKind;
  cursor: Graphics;
  desk: Desk;
  home: Point;
  state: AgentState;
  moves: Move[];
  pauseUntil: number;
  nextWanderAt: number;
  /** Reunión en la que está (taskId) o null. */
  meeting: string | null;
};

type Confetti = { g: Graphics; vx: number; vy: number; vr: number; until: number };

const SKIN = 0xf2c9a0;
const INDICATOR_Y = -50;
/** Pausa "infinita" (sentado en una reunión hasta que acabe). */
const STAY = Number.POSITIVE_INFINITY;
const CONFETTI_COLORS = [0xf59e0b, 0x3b6fd8, 0x15803d, 0xdb2777, 0x7c3aed];
const CODE_COLORS = [0x7dd3fc, 0xf0abfc, 0xfde68a, 0x86efac, 0xcbd5e1];

function num(hex: string): number {
  return parseInt(hex.replace("#", ""), 16);
}

export class OfficeScene {
  private world = new Container();
  private avatars = new Map<string, Avatar>();
  private props = new Map<string, RoomProps>();
  private tableLabels = new Map<string, Text>();
  private confetti: Confetti[] = [];
  private selected: string | null = null;
  private elapsed = 0;
  private readonly tick = (t: Ticker) => this.update(t);

  constructor(
    private app: Application,
    private layout: OfficeLayout,
    agents: SceneAgent[],
    private theme: Theme,
    private onSelect: (agentId: string) => void,
    private reducedMotion: boolean,
    private labels: { yourTurn: string; planning: string; closing: string },
    private opts: { detailed?: boolean; maxScale?: number; onRoomSelect?: (roomId: string) => void } = {},
  ) {
    this.world.sortableChildren = true;
    app.stage.addChild(this.world);
    this.drawRooms();
    const byId = new Map(agents.map((a) => [a.id, a]));
    for (const desk of layout.desks) {
      const a = byId.get(desk.agentId);
      if (a) this.drawWorkstation(a, desk);
    }
    this.fit(app.screen.width, app.screen.height);
    app.ticker.add(this.tick);
  }

  /** Escala y centra el plano en el lienzo. */
  fit(width: number, height: number) {
    const pad = 24;
    const s = Math.min((width - pad * 2) / this.layout.width, (height - pad * 2) / this.layout.height, this.opts.maxScale ?? 1.25);
    this.world.scale.set(Math.max(s, 0.2));
    this.world.position.set(
      (width - this.layout.width * this.world.scale.x) / 2,
      (height - this.layout.height * this.world.scale.y) / 2,
    );
  }

  private add(g: Container, z: number) {
    g.zIndex = z;
    this.world.addChild(g);
  }

  private drawRooms() {
    for (const r of this.layout.rooms) {
      const room = new Graphics()
        .roundRect(r.x, r.y, r.w, r.h, 18)
        .fill({ color: num(r.color) })
        .stroke({ width: 2, color: num(this.theme.border) });
      const label = new Text({
        text: r.name,
        style: { fontFamily: "system-ui, sans-serif", fontSize: 16, fontWeight: "600", fill: 0x1c1b19 },
      });
      label.position.set(r.x + 18, r.y + 12);
      if (this.opts.onRoomSelect) {
        room.eventMode = "static";
        room.cursor = "pointer";
        room.on("pointertap", () => this.opts.onRoomSelect?.(r.id));
      }
      this.add(room, -1000);
      this.add(label, -999);
      if (this.opts.detailed) this.drawDetails(r);

      const p = roomProps(r);
      this.props.set(r.id, p);
      // Mesa de reuniones ovalada con sus sillas.
      const meeting = new Graphics();
      for (const s of p.seats.slice(0, 6)) meeting.circle(s.x, s.y + 16, 9).fill({ color: 0x6b7280 });
      meeting
        .ellipse(p.table.x, p.table.y, 46, 26)
        .fill({ color: 0xc8a27a })
        .stroke({ width: 2, color: 0x8b6b4a })
        .ellipse(p.table.x, p.table.y, 30, 14)
        .fill({ color: 0xd8b791 });
      this.add(meeting, p.table.y - 30);
      const tl = new Text({ text: "", style: { fontFamily: "system-ui, sans-serif", fontSize: 11, fontWeight: "600", fill: 0x1c1b19 } });
      tl.anchor.set(0.5);
      // Rótulo debajo de la mesa: no tapa a quien se sienta arriba.
      tl.position.set(p.table.x, p.table.y + 56);
      tl.visible = false;
      this.add(tl, 5000);
      this.tableLabels.set(r.id, tl);

      // Pizarra, planta y máquina de café.
      const board = new Graphics()
        .roundRect(p.board.x, p.board.y, 52, 30, 3)
        .fill({ color: 0xffffff })
        .stroke({ width: 2, color: 0x8a877f })
        .moveTo(p.board.x + 8, p.board.y + 10)
        .lineTo(p.board.x + 36, p.board.y + 10)
        .moveTo(p.board.x + 8, p.board.y + 18)
        .lineTo(p.board.x + 28, p.board.y + 18)
        .stroke({ width: 2, color: 0x3b6fd8 });
      const plant = new Graphics()
        .roundRect(p.plant.x - 9, p.plant.y + 2, 18, 14, 3)
        .fill({ color: 0xb45309 })
        .circle(p.plant.x - 6, p.plant.y - 4, 8)
        .circle(p.plant.x + 6, p.plant.y - 6, 9)
        .circle(p.plant.x, p.plant.y - 14, 8)
        .fill({ color: 0x15803d });
      const coffee = new Graphics()
        .roundRect(p.coffee.x - 12, p.coffee.y - 20, 24, 34, 4)
        .fill({ color: 0x374151 })
        .roundRect(p.coffee.x - 7, p.coffee.y - 14, 14, 8, 2)
        .fill({ color: 0x7dd3fc })
        .roundRect(p.coffee.x - 5, p.coffee.y + 2, 10, 8, 2)
        .fill({ color: 0xffffff });
      this.add(board, -900);
      this.add(plant, p.plant.y);
      this.add(coffee, p.coffee.y);
    }
  }

  /** Detalles de la vista de sala: suelo de madera, ventanas con cielo, lámparas y alfombra bajo la mesa. */
  private drawDetails(r: { x: number; y: number; w: number; h: number }) {
    const floor = new Graphics();
    for (let yy = r.y + 44; yy < r.y + r.h - 6; yy += 16) {
      floor.moveTo(r.x + 8, yy).lineTo(r.x + r.w - 8, yy);
    }
    floor.stroke({ width: 1, color: 0x000000, alpha: 0.05 });
    for (let xx = r.x + 40; xx < r.x + r.w - 8; xx += 90) {
      for (let yy = r.y + 44; yy < r.y + r.h - 22; yy += 32) floor.moveTo(xx + ((yy / 16) % 2) * 45, yy).lineTo(xx + ((yy / 16) % 2) * 45, yy + 16);
    }
    floor.stroke({ width: 1, color: 0x000000, alpha: 0.04 });
    this.add(floor, -998);
    // Ventanas en la pared del fondo (entre el nombre y la pizarra).
    const windows = new Graphics();
    for (let i = 0; i < 3; i++) {
      const wx = r.x + 150 + i * 70;
      windows.roundRect(wx, r.y + 6, 52, 28, 3).fill({ color: 0xbfe3ff }).stroke({ width: 3, color: 0xffffff });
      windows.moveTo(wx + 26, r.y + 6).lineTo(wx + 26, r.y + 34).stroke({ width: 2, color: 0xffffff });
      windows.circle(wx + 14, r.y + 16, 5).fill({ color: 0xffffff, alpha: 0.8 });
    }
    this.add(windows, -997);
    // Lámparas de techo: halos de luz cálida sobre los puestos.
    const lights = new Graphics();
    for (const d of this.layout.desks.filter((d) => d.x > r.x && d.x < r.x + r.w && d.y > r.y && d.y < r.y + r.h)) {
      lights.circle(d.x - 6, d.y - 20, 46).fill({ color: 0xfff3c4, alpha: 0.18 });
    }
    this.add(lights, -996);
    // Alfombra bajo la mesa de reuniones.
    const p = roomProps(r as never);
    const rug = new Graphics().roundRect(p.table.x - 80, p.table.y - 52, 160, 104, 14).fill({ color: 0x8b5cf6, alpha: 0.12 });
    this.add(rug, -995);
  }

  /** Puesto de trabajo: silla detrás, el agente sentado, y delante el escritorio con PC, teclado y torre. */
  private drawWorkstation(a: SceneAgent, desk: Desk) {
    const { x, y } = desk;
    const ax = x - 10; // el agente se sienta un poco a la izquierda; el monitor queda a su derecha

    const chair = new Graphics()
      .roundRect(ax - 17, y - 52, 34, 40, 10)
      .fill({ color: 0x374151 })
      .roundRect(ax - 3, y - 12, 6, 10, 2)
      .fill({ color: 0x1f2937 });
    this.add(chair, y - 40);

    // Escritorio (tapa + faldón) y torre del PC asomando por debajo.
    const deskG = new Graphics()
      .roundRect(x - 50, y - 6, 100, 12, 4)
      .fill({ color: 0xc69c72 })
      .roundRect(x - 46, y + 6, 92, 24, 3)
      .fill({ color: 0xa9825c })
      .roundRect(x - 42, y + 8, 14, 22, 2)
      .fill({ color: 0x2d3142 })
      .circle(x - 35, y + 13, 1.6)
      .fill({ color: 0x7dd3fc })
      // Teclado y ratón.
      .roundRect(ax - 16, y - 4, 32, 6, 2)
      .fill({ color: 0xe5e7eb })
      .roundRect(ax + 20, y - 3, 6, 4, 2)
      .fill({ color: 0xe5e7eb });
    this.add(deskG, y + 10);

    // Monitor: marco, pie y pantalla (apagada / con contenido).
    const mx = x + 26;
    const monitor = new Graphics()
      .roundRect(mx - 22, y - 40, 44, 30, 3)
      .fill({ color: 0x1f2937 })
      .rect(mx - 3, y - 10, 6, 5)
      .fill({ color: 0x1f2937 })
      .roundRect(mx - 10, y - 6, 20, 3, 1)
      .fill({ color: 0x1f2937 });
    this.add(monitor, y + 11);
    const screenOff = new Graphics().rect(mx - 19, y - 37, 38, 24).fill({ color: 0x111827 });
    this.add(screenOff, y + 12);
    // Contenido según la categoría del equipo: código, gráficas (marketing, ventas), vídeo (multimedia),
    // lienzo (diseño) o un documento. Hijo 2 = la parte que se anima (ver `tick`).
    const screenLines = new Container();
    const kind = a.screen;
    const dark = kind === "code" || kind === "media";
    const bg = new Graphics().rect(mx - 19, y - 37, 38, 24).fill({ color: dark ? 0x0f172a : 0xf8fafc });
    screenLines.addChild(bg);
    const linesMask = new Graphics().rect(mx - 19, y - 37, 38, 24).fill({ color: 0xffffff });
    const lines = new Container();
    if (kind === "code" || kind === "doc") {
      for (let i = 0; i < 10; i++) {
        const code = kind === "code";
        const indent = code ? [0, 4, 8, 4, 8, 12, 4, 0, 4, 8][i] : 0;
        const w = code ? 8 + ((i * 7) % 18) : 14 + ((i * 5) % 16);
        const color = code ? CODE_COLORS[i % CODE_COLORS.length] : 0x94a3b8;
        lines.addChild(new Graphics().roundRect(mx - 16 + indent, y - 34 + i * 4, w, 2, 1).fill({ color }));
      }
    } else if (kind === "chart") {
      // Barras que avanzan (se repiten cada 16 px) y una línea base.
      const bars = new Graphics();
      for (let i = 0; i < 8; i++) {
        const h = [8, 12, 6, 15, 10, 17, 9, 14][i];
        bars.rect(mx - 17 + i * 8, y - 15 - h, 5, h).fill({ color: i % 2 ? 0x60a5fa : 0xf59e0b });
      }
      lines.addChild(bars);
      bg.rect(mx - 18, y - 15, 36, 1).fill({ color: 0x94a3b8 });
    } else if (kind === "media") {
      // Fotograma con "play", línea de tiempo y cabezal que la recorre.
      bg.rect(mx - 17, y - 35, 34, 13).fill({ color: 0x334155 })
        .poly([mx - 3, y - 32, mx - 3, y - 25, mx + 4, y - 28.5]).fill({ color: 0xffffff })
        .rect(mx - 17, y - 19, 34, 3).fill({ color: 0x7c3aed })
        .rect(mx - 17, y - 15.5, 22, 1.5).fill({ color: 0x22c55e });
      lines.addChild(new Graphics().rect(mx - 17, y - 21, 1.5, 7).fill({ color: 0xf43f5e }));
    } else {
      // Lienzo de diseño: formas de colores y un pincel que se mueve.
      bg.circle(mx - 9, y - 27, 5).fill({ color: 0xf472b6 })
        .roundRect(mx - 1, y - 33, 13, 9, 2).fill({ color: 0x38bdf8 })
        .poly([mx - 14, y - 15, mx - 6, y - 15, mx - 10, y - 21]).fill({ color: 0xfbbf24 })
        .rect(mx + 2, y - 20, 12, 3).fill({ color: 0xa78bfa });
      lines.addChild(new Graphics().circle(mx + 4, y - 22, 1.6).fill({ color: 0x1f2937 }));
    }
    lines.mask = linesMask;
    screenLines.addChild(linesMask, lines);
    const cursor = new Graphics().rect(mx - 16, y - 34, 2, 3).fill({ color: kind === "code" ? 0xffffff : 0x1f2937 });
    screenLines.addChild(cursor);
    screenLines.visible = false;
    this.add(screenLines, y + 13);

    // Señal de modo enfoque: piloto rojo de "no molestar" junto al monitor.
    if (a.focus) {
      const dnd = new Graphics()
        .circle(x + 48, y - 10, 7)
        .fill({ color: 0xdc2626, alpha: 0.25 })
        .circle(x + 48, y - 10, 4.5)
        .fill({ color: 0xdc2626 })
        .rect(x + 45.5, y - 10.8, 5, 1.6)
        .fill({ color: 0xffffff });
      this.add(dnd, y + 14);
    }

    const label = new Text({
      text: a.name.length > 16 ? `${a.name.slice(0, 15)}…` : a.name,
      style: { fontFamily: "system-ui, sans-serif", fontSize: 12, fill: 0x1c1b19 },
    });
    label.anchor.set(0.5, 0);
    label.position.set(x, y + 33);
    this.add(label, y + 15);

    // Avatar (sentado: el escritorio tapa la parte de abajo del cuerpo).
    const root = new Container();
    const home = { x: ax, y: y - 26 };
    root.position.set(home.x, home.y);
    root.eventMode = "static";
    root.cursor = "pointer";
    root.on("pointertap", () => this.onSelect(a.id));

    const ring = new Graphics().circle(0, -2, 30).stroke({ width: 3, color: num(this.theme.accent) });
    ring.visible = false;
    const body = new Container();
    const color = num(a.appearance.color);
    const torso = new Graphics().roundRect(-16, 0, 32, 30, 10).fill({ color });
    const head = new Graphics().circle(0, -12, 12).fill({ color: SKIN });
    const hand = new Graphics().roundRect(14, -6, 7, 18, 3).fill({ color });
    hand.visible = false;
    const cup = new Graphics().roundRect(14, 6, 9, 10, 2).fill({ color: 0xffffff }).stroke({ width: 1.5, color: 0x6b4f3a });
    cup.visible = false;
    body.addChild(torso, head, this.accessory(a.appearance.accessory, color), hand, cup);

    const indicators = {
      thinking: new Container(),
      using_tool: new Container(),
      waiting_approval: new Container(),
      done: new Container(),
      error: new Container(),
    };
    indicators.thinking.addChild(
      new Graphics().roundRect(-20, -14, 40, 22, 11).fill({ color: 0xffffff }).stroke({ width: 1.5, color: 0x8a877f }),
    );
    const dots = [-9, 0, 9].map((dx) => {
      const d = new Graphics().circle(dx, -3, 3).fill({ color: 0x4b4842 });
      indicators.thinking.addChild(d);
      return d;
    });
    indicators.using_tool.addChild(
      new Graphics().circle(0, -3, 11).fill({ color: num(this.theme.accent) }),
      new Graphics().circle(0, -3, 4).fill({ color: 0xffffff }),
    );
    indicators.waiting_approval.addChild(
      new Graphics().circle(0, -3, 12).fill({ color: 0xf59e0b }),
      new Graphics().roundRect(-2, -11, 4, 10, 2).fill({ color: 0xffffff }).circle(0, 3, 2).fill({ color: 0xffffff }),
    );
    indicators.done.addChild(
      new Graphics().circle(0, -3, 11).fill({ color: 0x15803d }),
      new Graphics().moveTo(-5, -3).lineTo(-1, 1).lineTo(6, -7).stroke({ width: 3, color: 0xffffff }),
    );
    indicators.error.addChild(
      new Graphics().circle(0, -3, 11).fill({ color: num(this.theme.danger) }),
      new Graphics().moveTo(-4, -7).lineTo(4, 1).moveTo(4, -7).lineTo(-4, 1).stroke({ width: 3, color: 0xffffff }),
    );
    for (const ind of Object.values(indicators)) {
      ind.position.set(0, INDICATOR_Y);
      ind.visible = false;
      root.addChild(ind);
    }

    const bubble = new Container();
    const bubbleText = new Text({ text: "", style: { fontFamily: "system-ui, sans-serif", fontSize: 11, fill: 0x1c1b19 } });
    bubbleText.anchor.set(0.5);
    bubble.addChild(new Graphics(), bubbleText);
    bubble.position.set(0, INDICATOR_Y - 4);
    bubble.visible = false;
    root.addChild(bubble);

    root.addChildAt(ring, 0);
    root.addChild(body);
    this.add(root, home.y + 20);
    this.avatars.set(a.id, {
      id: a.id,
      name: a.name,
      focus: a.focus,
      root,
      body,
      ring,
      indicators,
      dots,
      hand,
      cup,
      bubble,
      bubbleText,
      screenOff,
      screenLines,
      screen: a.screen,
      cursor,
      desk,
      home,
      state: "idle",
      moves: [],
      pauseUntil: 0,
      nextWanderAt: nextWanderDelayMs(Math.random),
      meeting: null,
    });
  }

  private accessory(kind: Appearance["accessory"], color: number): Graphics {
    const g = new Graphics();
    switch (kind) {
      case "glasses":
        g.circle(-5, -12, 4).stroke({ width: 2, color: 0x1f2937 }).circle(5, -12, 4).stroke({ width: 2, color: 0x1f2937 });
        break;
      case "headphones":
        g.arc(0, -12, 14, Math.PI, 0).stroke({ width: 3, color: 0x1f2937 });
        g.roundRect(-16, -15, 5, 9, 2).fill({ color: 0x1f2937 }).roundRect(11, -15, 5, 9, 2).fill({ color: 0x1f2937 });
        break;
      case "cap":
        g.arc(0, -16, 12, Math.PI, 0).fill({ color }).roundRect(-2, -18, 16, 4, 2).fill({ color });
        break;
      case "bow":
        g.poly([0, -24, -8, -29, -8, -19]).fill({ color: 0xdb2777 }).poly([0, -24, 8, -29, 8, -19]).fill({ color: 0xdb2777 });
        break;
      default:
        break;
    }
    return g;
  }

  private say(a: Avatar, text: string | null) {
    if (!text) {
      a.bubble.visible = false;
      return;
    }
    a.bubbleText.text = text;
    const w = Math.max(40, a.bubbleText.width + 14);
    (a.bubble.children[0] as Graphics).clear().roundRect(-w / 2, -11, w, 22, 11).fill({ color: 0xffffff }).stroke({ width: 1.5, color: 0x8a877f });
    a.bubble.visible = true;
  }

  private isWorking(s: AgentState) {
    return s === "thinking" || s === "using_tool" || s === "waiting_approval";
  }

  /** Estado visible de cada agente (los que no aparezcan, libres). */
  setStates(states: Record<string, AgentState>) {
    for (const a of this.avatars.values()) {
      const s = states[a.id] ?? "idle";
      if (s === a.state) continue;
      a.state = s;
      for (const [k, ind] of Object.entries(a.indicators)) ind.visible = k === s;
      a.hand.visible = s === "waiting_approval";
      // La pantalla se enciende cuando trabaja en su puesto.
      const atDesk = a.meeting === null;
      a.screenLines.visible = this.isWorking(s) && atDesk;
      a.screenOff.visible = !a.screenLines.visible;
      // Si le toca trabajar mientras estaba en una pausa, vuelve a su puesto (las reuniones no se interrumpen).
      if (this.isWorking(s) && a.meeting === null && a.moves.length > 0) {
        a.moves = [{ to: a.home, pauseMs: 0 }];
        a.pauseUntil = 0;
        a.cup.visible = false;
        this.say(a, null);
      }
      if (s === "idle") a.nextWanderAt = this.elapsed + nextWanderDelayMs(Math.random);
    }
  }

  /** Reuniones activas: los asistentes van a la mesa de su sala y se quedan hasta que acaba. */
  setMeetings(meetings: SceneMeeting[]) {
    const seated = new Map<string, string>(); // agentId → taskId
    const shownRooms = new Map<string, string>(); // roomId → texto del rótulo
    for (const m of meetings) {
      const first = this.avatars.get(m.agentIds[0]);
      if (!first) continue;
      const props = this.props.get(first.desk.roomId);
      if (!props) continue;
      shownRooms.set(first.desk.roomId, m.kind === "planning" ? this.labels.planning : this.labels.closing);
      m.agentIds.forEach((id, i) => {
        const a = this.avatars.get(id);
        if (!a || seated.has(id)) return;
        seated.set(id, m.taskId);
        if (a.meeting === m.taskId) return;
        a.meeting = m.taskId;
        a.screenLines.visible = false;
        a.screenOff.visible = true;
        a.cup.visible = false;
        this.say(a, null);
        const seat = props.seats[i % props.seats.length];
        if (this.reducedMotion) a.root.position.set(seat.x, seat.y);
        else {
          a.moves = [{ to: seat, pauseMs: STAY }];
          a.pauseUntil = 0;
        }
      });
    }
    for (const a of this.avatars.values()) {
      if (a.meeting !== null && !seated.has(a.id)) {
        a.meeting = null;
        if (this.reducedMotion) a.root.position.set(a.home.x, a.home.y);
        else {
          a.moves = [{ to: a.home, pauseMs: 0 }];
          a.pauseUntil = 0;
        }
        a.screenLines.visible = this.isWorking(a.state);
        a.screenOff.visible = !a.screenLines.visible;
      }
    }
    for (const [roomId, label] of this.tableLabels) {
      const text = shownRooms.get(roomId);
      label.visible = Boolean(text);
      if (text) label.text = text;
    }
  }

  /** Al pasar el trabajo: camina hasta el siguiente, le dice "¡Te toca!" y vuelve. */
  handoff(fromId: string, toId: string) {
    const from = this.avatars.get(fromId);
    const to = this.avatars.get(toId);
    if (!from || !to || this.reducedMotion || from.meeting || to.meeting) return;
    from.moves = [
      { to: { x: to.home.x - 36, y: to.home.y + 6 }, pauseMs: 1400, bubble: this.labels.yourTurn.replace("{name}", to.name) },
      { to: from.home, pauseMs: 0 },
    ];
    from.pauseUntil = 0;
  }

  /** Confeti sobre la sala de los agentes indicados (tarea completada). */
  celebrate(agentIds: string[]) {
    if (this.reducedMotion) return;
    const rooms = new Set(agentIds.map((id) => this.avatars.get(id)?.desk.roomId).filter(Boolean));
    for (const r of this.layout.rooms.filter((x) => rooms.has(x.id))) {
      for (let i = 0; i < 40; i++) {
        const g = new Graphics().rect(-3, -2, 6, 4).fill({ color: CONFETTI_COLORS[i % CONFETTI_COLORS.length] });
        g.position.set(r.x + Math.random() * r.w, r.y + 10);
        this.add(g, 6000);
        this.confetti.push({
          g,
          vx: (Math.random() - 0.5) * 60,
          vy: 40 + Math.random() * 80,
          vr: (Math.random() - 0.5) * 8,
          until: this.elapsed + 1800 + Math.random() * 800,
        });
      }
    }
  }

  select(id: string | null) {
    const prev = this.selected ? this.avatars.get(this.selected) : undefined;
    if (prev) prev.ring.visible = false;
    this.selected = id;
    if (id) {
      const a = this.avatars.get(id);
      if (a) a.ring.visible = true;
    }
  }

  /** Pausa ocasional (casi siempre café). Una sola persona a la vez y nunca quien está en enfoque. */
  private maybeWander(a: Avatar) {
    if (a.focus || a.meeting || a.state !== "idle" || a.moves.length > 0) return;
    if ([...this.avatars.values()].some((o) => o !== a && o.moves.length > 0 && o.meeting === null)) return;
    const props = this.props.get(a.desk.roomId);
    if (!props) return;
    const w = pickWander(a.desk, this.layout.desks, props, Math.random);
    const mate = w.kind === "chat" ? this.avatars.get(w.withAgentId) : undefined;
    if (mate && (mate.state !== "idle" || mate.focus || mate.meeting)) return;
    a.moves = [
      { to: w.at, pauseMs: 2500 + Math.random() * 2000, prop: w.kind === "coffee" ? "coffee" : undefined, bubble: w.kind === "chat" ? "…" : undefined },
      { to: a.home, pauseMs: 0 },
    ];
  }

  private update(t: Ticker) {
    this.elapsed += t.deltaMS;
    const time = this.elapsed / 1000;

    this.confetti = this.confetti.filter((c) => {
      if (this.elapsed > c.until) {
        c.g.destroy();
        return false;
      }
      const dt = t.deltaMS / 1000;
      c.g.x += c.vx * dt;
      c.g.y += c.vy * dt;
      c.g.rotation += c.vr * dt;
      c.g.alpha = Math.min(1, (c.until - this.elapsed) / 500);
      return true;
    });

    for (const a of this.avatars.values()) {
      // Pantalla: el código o el texto "se escribe" (las líneas suben) y el cursor parpadea; las gráficas
      // avanzan, el cabezal del vídeo recorre la línea de tiempo y el pincel dibuja.
      if (a.screenLines.visible) {
        const lines = a.screenLines.children[2] as Container;
        const typing = a.screen === "code" || a.screen === "doc";
        if (!this.reducedMotion) {
          if (typing) lines.y = -((time * 6) % 16);
          else if (a.screen === "chart") lines.x = -((time * 6) % 16);
          else if (a.screen === "media") lines.x = (time * 6) % 34;
          else lines.position.set(Math.sin(time * 1.7) * 9, Math.cos(time * 1.1) * 4);
        }
        a.cursor.visible = typing && Math.floor(time * 2) % 2 === 0;
      }
    }
    if (this.reducedMotion) return;

    for (const a of this.avatars.values()) {
      const walking = a.moves.length > 0 && this.elapsed >= a.pauseUntil;
      const working = a.state === "thinking" || a.state === "using_tool";
      a.body.y = walking ? Math.abs(Math.sin(time * 14)) * -2.5 : working ? Math.sin(time * 8) * 1 : Math.sin(time * 1.5) * 0.6;
      if (a.state === "thinking") a.dots.forEach((d, i) => (d.alpha = 0.3 + 0.7 * Math.max(0, Math.sin(time * 5 - i * 0.8))));
      if (a.state === "waiting_approval") a.indicators.waiting_approval.y = INDICATOR_Y - Math.abs(Math.sin(time * 4)) * 6;
      if (a.state === "using_tool") a.indicators.using_tool.rotation = time * 3;

      if (a.state === "idle" && this.elapsed >= a.nextWanderAt) {
        this.maybeWander(a);
        a.nextWanderAt = this.elapsed + nextWanderDelayMs(Math.random);
      }

      if (a.moves.length > 0 && this.elapsed >= a.pauseUntil) {
        const move = a.moves[0];
        const { pos, arrived } = stepToward({ x: a.root.x, y: a.root.y }, move.to, (WALK_SPEED * t.deltaMS) / 1000);
        if (pos.x !== a.root.x) a.body.scale.x = pos.x < a.root.x ? -1 : 1;
        a.root.position.set(pos.x, pos.y);
        // Profundidad: delante o detrás de los escritorios según dónde esté.
        a.root.zIndex = pos.y + 20;
        if (arrived) {
          a.moves.shift();
          a.pauseUntil = this.elapsed + move.pauseMs;
          if (move.prop === "coffee") a.cup.visible = true;
          this.say(a, move.bubble ?? null);
          if (a.moves.length === 0 || move.pauseMs === STAY) {
            if (a.moves.length === 0) a.body.scale.x = 1;
            if (a.moves.length === 0) a.cup.visible = false;
            if (move.pauseMs !== STAY) this.say(a, null);
          }
          if (move.pauseMs === STAY) a.moves = [];
        }
      } else if (a.moves.length > 0 && a.pauseUntil - this.elapsed < 300) {
        this.say(a, null);
      }
    }
  }

  destroy() {
    this.app.ticker.remove(this.tick);
    this.world.destroy({ children: true });
  }
}
