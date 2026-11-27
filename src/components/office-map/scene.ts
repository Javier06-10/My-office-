import { Container, Graphics, Text, type Application, type Ticker } from "pixi.js";
import type { Appearance } from "@/lib/office/appearance";
import type { AgentState } from "@/lib/office/events";
import type { Desk, OfficeLayout } from "@/lib/office/layout";
import { nextWanderDelayMs, pickWander, roomProps, stepToward, WALK_SPEED, type Point, type RoomProps } from "./motion";

/**
 * Escena 2D de la oficina con PixiJS. Arte propio dibujado con formas (sin imágenes de terceros).
 * Regla de rendimiento de PixiJS: la geometría se dibuja UNA vez; las animaciones solo mueven/escalan,
 * tiñen o muestran/ocultan piezas ya dibujadas.
 *
 * Vida de la oficina: los agentes libres se levantan de vez en cuando (café, planta, pizarra o a charlar con un
 * compañero); las pantallas se encienden al trabajar; al pasarse el trabajo caminan con un bocadillo; al
 * completarse una tarea cae confeti. Con "reducir movimiento" no hay paseos ni confeti: solo estados.
 */
export type Theme = { surface: string; foreground: string; muted: string; border: string; accent: string; danger: string };

type Move = { to: Point; pauseMs: number; bubble?: string; prop?: "coffee" };

type Avatar = {
  id: string;
  name: string;
  root: Container;
  body: Container;
  ring: Graphics;
  indicators: Record<"thinking" | "using_tool" | "waiting_approval" | "done" | "error", Container>;
  dots: Graphics[];
  hand: Graphics;
  cup: Graphics;
  bubble: Container;
  bubbleText: Text;
  screen: Graphics;
  desk: Desk;
  home: Point;
  state: AgentState;
  moves: Move[];
  pauseUntil: number;
  nextWanderAt: number;
};

type Confetti = { g: Graphics; vx: number; vy: number; vr: number; until: number };

const SKIN = 0xf2c9a0;
/** Altura de los indicadores de estado sobre la cabeza. */
const INDICATOR_Y = -50;
const SCREEN_OFF = 0x2d3142;
const SCREEN_ON = 0x7dd3fc;
const CONFETTI_COLORS = [0xf59e0b, 0x3b6fd8, 0x15803d, 0xdb2777, 0x7c3aed];

function num(hex: string): number {
  return parseInt(hex.replace("#", ""), 16);
}

export class OfficeScene {
  private world = new Container();
  private avatars = new Map<string, Avatar>();
  private props = new Map<string, RoomProps>();
  private confetti: Confetti[] = [];
  private selected: string | null = null;
  private elapsed = 0;
  private readonly tick = (t: Ticker) => this.update(t);

  constructor(
    private app: Application,
    private layout: OfficeLayout,
    agents: { id: string; name: string; appearance: Appearance }[],
    private theme: Theme,
    private onSelect: (agentId: string) => void,
    private reducedMotion: boolean,
    private labels: { yourTurn: string } = { yourTurn: "¡Te toca, {name}!" },
  ) {
    app.stage.addChild(this.world);
    this.drawRooms();
    const byId = new Map(agents.map((a) => [a.id, a]));
    // Avatares ordenados por altura para que los de abajo se pinten delante.
    for (const desk of [...layout.desks].sort((a, b) => a.y - b.y)) {
      const a = byId.get(desk.agentId);
      if (a) this.drawDeskAndAvatar(a.id, a.name, a.appearance, desk);
    }
    this.fit(app.screen.width, app.screen.height);
    app.ticker.add(this.tick);
  }

  /** Escala y centra el plano en el lienzo. */
  fit(width: number, height: number) {
    const pad = 24;
    const s = Math.min((width - pad * 2) / this.layout.width, (height - pad * 2) / this.layout.height, 1.25);
    this.world.scale.set(Math.max(s, 0.2));
    this.world.position.set(
      (width - this.layout.width * this.world.scale.x) / 2,
      (height - this.layout.height * this.world.scale.y) / 2,
    );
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
      this.world.addChild(room, label);

      const p = roomProps(r);
      this.props.set(r.id, p);
      // Pizarra con un par de garabatos.
      const board = new Graphics()
        .roundRect(p.board.x, p.board.y, 52, 30, 3)
        .fill({ color: 0xffffff })
        .stroke({ width: 2, color: 0x8a877f })
        .moveTo(p.board.x + 8, p.board.y + 10)
        .lineTo(p.board.x + 36, p.board.y + 10)
        .moveTo(p.board.x + 8, p.board.y + 18)
        .lineTo(p.board.x + 28, p.board.y + 18)
        .stroke({ width: 2, color: 0x3b6fd8 });
      // Planta en maceta.
      const plant = new Graphics()
        .roundRect(p.plant.x - 9, p.plant.y + 2, 18, 14, 3)
        .fill({ color: 0xb45309 })
        .circle(p.plant.x - 6, p.plant.y - 4, 8)
        .circle(p.plant.x + 6, p.plant.y - 6, 9)
        .circle(p.plant.x, p.plant.y - 14, 8)
        .fill({ color: 0x15803d });
      // Máquina de café.
      const coffee = new Graphics()
        .roundRect(p.coffee.x - 12, p.coffee.y - 20, 24, 34, 4)
        .fill({ color: 0x374151 })
        .roundRect(p.coffee.x - 7, p.coffee.y - 14, 14, 8, 2)
        .fill({ color: 0x7dd3fc })
        .roundRect(p.coffee.x - 5, p.coffee.y + 2, 10, 8, 2)
        .fill({ color: 0xffffff });
      this.world.addChild(board, plant, coffee);
    }
  }

  private drawDeskAndAvatar(id: string, name: string, look: Appearance, desk: Desk) {
    const { x, y } = desk;
    // Escritorio y pantalla (la pantalla es una pieza aparte para poder "encenderla" con un tinte).
    const deskG = new Graphics().roundRect(x - 44, y + 4, 88, 30, 6).fill({ color: 0xb08968 }).rect(x - 3, y + 8, 6, 4).fill({ color: 0x2d3142 });
    const screen = new Graphics().roundRect(x - 18, y - 6, 36, 14, 3).fill({ color: 0xffffff });
    screen.tint = SCREEN_OFF;
    const label = new Text({
      text: name.length > 16 ? `${name.slice(0, 15)}…` : name,
      style: { fontFamily: "system-ui, sans-serif", fontSize: 12, fill: 0x1c1b19 },
    });
    label.anchor.set(0.5, 0);
    label.position.set(x, y + 38);

    const root = new Container();
    root.position.set(x, y - 22);
    root.eventMode = "static";
    root.cursor = "pointer";
    root.on("pointertap", () => this.onSelect(id));

    const ring = new Graphics().circle(0, -2, 30).stroke({ width: 3, color: num(this.theme.accent) });
    ring.visible = false;

    const body = new Container();
    const color = num(look.color);
    const torso = new Graphics().roundRect(-16, 0, 32, 26, 10).fill({ color });
    const head = new Graphics().circle(0, -12, 12).fill({ color: SKIN });
    const hand = new Graphics().roundRect(14, -6, 7, 18, 3).fill({ color });
    hand.visible = false;
    const cup = new Graphics().roundRect(14, 6, 9, 10, 2).fill({ color: 0xffffff }).stroke({ width: 1.5, color: 0x6b4f3a });
    cup.visible = false;
    body.addChild(torso, head, this.accessory(look.accessory, color), hand, cup);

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

    // Bocadillo de diálogo (al pasarse el trabajo o al charlar).
    const bubble = new Container();
    const bubbleText = new Text({ text: "", style: { fontFamily: "system-ui, sans-serif", fontSize: 11, fill: 0x1c1b19 } });
    bubbleText.anchor.set(0.5);
    const bubbleBg = new Graphics();
    bubble.addChild(bubbleBg, bubbleText);
    bubble.position.set(0, INDICATOR_Y - 4);
    bubble.visible = false;
    root.addChild(bubble);

    root.addChildAt(ring, 0);
    root.addChild(body);
    this.world.addChild(deskG, screen, label, root);
    this.avatars.set(id, {
      id,
      name,
      root,
      body,
      ring,
      indicators,
      dots,
      hand,
      cup,
      bubble,
      bubbleText,
      screen,
      desk,
      home: { x: root.x, y: root.y },
      state: "idle",
      moves: [],
      pauseUntil: 0,
      nextWanderAt: nextWanderDelayMs(Math.random),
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
    const bg = a.bubble.children[0] as Graphics;
    bg.clear().roundRect(-w / 2, -11, w, 22, 11).fill({ color: 0xffffff }).stroke({ width: 1.5, color: 0x8a877f });
    a.bubble.visible = true;
  }

  /** Estado visible de cada agente (los que no aparezcan, libres). */
  setStates(states: Record<string, AgentState>) {
    for (const a of this.avatars.values()) {
      const s = states[a.id] ?? "idle";
      if (s === a.state) continue;
      a.state = s;
      for (const [k, ind] of Object.entries(a.indicators)) ind.visible = k === s;
      a.hand.visible = s === "waiting_approval";
      const working = s === "thinking" || s === "using_tool" || s === "waiting_approval";
      a.screen.tint = working ? SCREEN_ON : SCREEN_OFF;
      // Si le toca trabajar mientras paseaba, vuelve a su sitio de inmediato.
      if (s !== "idle" && s !== "handing_off" && s !== "done" && a.moves.length > 0) {
        a.moves = [{ to: a.home, pauseMs: 0 }];
        a.pauseUntil = 0;
        a.cup.visible = false;
        this.say(a, null);
      }
      if (s === "idle") a.nextWanderAt = this.elapsed + nextWanderDelayMs(Math.random);
    }
  }

  /** Al pasar el trabajo: camina hasta el siguiente, le dice "¡Te toca!" y vuelve. */
  handoff(fromId: string, toId: string) {
    const from = this.avatars.get(fromId);
    const to = this.avatars.get(toId);
    if (!from || !to || this.reducedMotion) return;
    from.moves = [
      { to: { x: to.home.x - 36, y: to.home.y }, pauseMs: 1400, bubble: this.labels.yourTurn.replace("{name}", to.name) },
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
        this.world.addChild(g);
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

  private startWander(a: Avatar) {
    const props = this.props.get(a.desk.roomId);
    if (!props) return;
    const w = pickWander(a.desk, this.layout.desks, props, Math.random);
    const mate = w.kind === "chat" ? this.avatars.get(w.withAgentId) : undefined;
    // No molestar a un compañero que está trabajando.
    if (mate && mate.state !== "idle") return;
    a.moves = [
      {
        to: w.at,
        pauseMs: 2200 + Math.random() * 1800,
        prop: w.kind === "coffee" ? "coffee" : undefined,
        bubble: w.kind === "chat" ? "…" : undefined,
      },
      { to: a.home, pauseMs: 0 },
    ];
  }

  private update(t: Ticker) {
    this.elapsed += t.deltaMS;
    const time = this.elapsed / 1000;

    // Confeti (aunque haya "reducir movimiento" no se crea; aquí solo se anima el que exista).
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

    if (this.reducedMotion) return;
    for (const a of this.avatars.values()) {
      const walking = a.moves.length > 0 && this.elapsed >= a.pauseUntil;
      const working = a.state === "thinking" || a.state === "using_tool";
      a.body.y = walking ? Math.abs(Math.sin(time * 14)) * -2.5 : working ? Math.sin(time * 8) * 1.5 : Math.sin(time * 2) * 0.8;
      if (a.state === "thinking") a.dots.forEach((d, i) => (d.alpha = 0.3 + 0.7 * Math.max(0, Math.sin(time * 5 - i * 0.8))));
      if (a.state === "waiting_approval") a.indicators.waiting_approval.y = INDICATOR_Y - Math.abs(Math.sin(time * 4)) * 6;
      if (a.state === "using_tool") {
        a.indicators.using_tool.rotation = time * 3;
        a.screen.alpha = 0.75 + 0.25 * Math.sin(time * 20); // la pantalla "parpadea" al ejecutar
      } else {
        a.screen.alpha = 1;
      }

      // Paseos: los libres se levantan de vez en cuando.
      if (a.state === "idle" && a.moves.length === 0 && this.elapsed >= a.nextWanderAt) {
        this.startWander(a);
        a.nextWanderAt = this.elapsed + nextWanderDelayMs(Math.random);
      }

      if (a.moves.length > 0 && this.elapsed >= a.pauseUntil) {
        const move = a.moves[0];
        const { pos, arrived } = stepToward({ x: a.root.x, y: a.root.y }, move.to, (WALK_SPEED * t.deltaMS) / 1000);
        if (pos.x !== a.root.x) a.body.scale.x = pos.x < a.root.x ? -1 : 1; // mira hacia donde camina
        a.root.position.set(pos.x, pos.y);
        if (arrived) {
          a.moves.shift();
          a.pauseUntil = this.elapsed + move.pauseMs;
          if (move.prop === "coffee") a.cup.visible = true;
          this.say(a, move.bubble ?? null);
          if (a.moves.length === 0) {
            // De vuelta en su sitio.
            a.body.scale.x = 1;
            a.cup.visible = false;
            this.say(a, null);
          }
        }
      } else if (a.moves.length > 0 && a.pauseUntil - this.elapsed < 300) {
        // Se termina la pausa: cierra el bocadillo antes de irse.
        this.say(a, null);
      }
    }
  }

  destroy() {
    this.app.ticker.remove(this.tick);
    this.world.destroy({ children: true });
  }
}
