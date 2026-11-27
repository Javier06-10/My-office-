import { Container, Graphics, Text, type Application, type Ticker } from "pixi.js";
import type { Appearance } from "@/lib/office/appearance";
import type { AgentState } from "@/lib/office/events";
import type { OfficeLayout } from "@/lib/office/layout";

/**
 * Escena 2D de la oficina con PixiJS. Arte propio dibujado con formas (sin imágenes de terceros).
 * Regla de rendimiento de PixiJS: la geometría se dibuja UNA vez; las animaciones solo mueven/escalan
 * o muestran/ocultan piezas ya dibujadas.
 */
export type Theme = { surface: string; foreground: string; muted: string; border: string; accent: string; danger: string };

type AvatarParts = {
  root: Container;
  body: Container;
  ring: Graphics;
  indicators: Record<"thinking" | "using_tool" | "waiting_approval" | "done" | "error", Container>;
  dots: Graphics[];
  hand: Graphics;
  home: { x: number; y: number };
  state: AgentState;
  walk: { to: { x: number; y: number }; start: number } | null;
};

const WALK_MS = 1600;
const SKIN = 0xf2c9a0;
/** Altura de los indicadores de estado sobre la cabeza. */
const INDICATOR_Y = -50;

function num(hex: string): number {
  return parseInt(hex.replace("#", ""), 16);
}

export class OfficeScene {
  private world = new Container();
  private avatars = new Map<string, AvatarParts>();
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
  ) {
    app.stage.addChild(this.world);
    this.drawRooms();
    const byId = new Map(agents.map((a) => [a.id, a]));
    for (const desk of layout.desks) {
      const a = byId.get(desk.agentId);
      if (a) this.drawDeskAndAvatar(a.id, a.name, a.appearance, desk.x, desk.y);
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
    }
  }

  private drawDeskAndAvatar(id: string, name: string, look: Appearance, x: number, y: number) {
    // Escritorio con pantalla (detrás del avatar).
    const desk = new Graphics()
      .roundRect(x - 44, y + 4, 88, 30, 6)
      .fill({ color: 0xb08968 })
      .roundRect(x - 18, y - 6, 36, 14, 3)
      .fill({ color: 0x2d3142 })
      .rect(x - 3, y + 8, 6, 4)
      .fill({ color: 0x2d3142 });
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
    body.addChild(torso, head, this.accessory(look.accessory, color), hand);

    const indicators = {
      thinking: new Container(),
      using_tool: new Container(),
      waiting_approval: new Container(),
      done: new Container(),
      error: new Container(),
    };
    // Burbuja con tres puntos.
    indicators.thinking.addChild(
      new Graphics().roundRect(-20, -14, 40, 22, 11).fill({ color: 0xffffff }).stroke({ width: 1.5, color: 0x8a877f }),
    );
    const dots = [-9, 0, 9].map((dx) => {
      const d = new Graphics().circle(dx, -3, 3).fill({ color: 0x4b4842 });
      indicators.thinking.addChild(d);
      return d;
    });
    // Engranaje simplificado: herramienta en uso.
    indicators.using_tool.addChild(
      new Graphics().circle(0, -3, 11).fill({ color: num(this.theme.accent) }),
      new Graphics().circle(0, -3, 4).fill({ color: 0xffffff }),
    );
    // "!" naranja: pide permiso.
    indicators.waiting_approval.addChild(
      new Graphics().circle(0, -3, 12).fill({ color: 0xf59e0b }),
      new Graphics().roundRect(-2, -11, 4, 10, 2).fill({ color: 0xffffff }).circle(0, 3, 2).fill({ color: 0xffffff }),
    );
    // ✓ verde y ✗ rojo.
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

    root.addChildAt(ring, 0);
    root.addChild(body);
    this.world.addChild(desk, label, root);
    this.avatars.set(id, {
      root,
      body,
      ring,
      indicators,
      dots,
      hand,
      home: { x: root.x, y: root.y },
      state: "idle",
      walk: null,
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

  /** Estado visible de cada agente (los que no aparezcan, libres). */
  setStates(states: Record<string, AgentState>) {
    for (const [id, a] of this.avatars) {
      const s = states[id] ?? "idle";
      if (s === a.state) continue;
      a.state = s;
      for (const [k, ind] of Object.entries(a.indicators)) ind.visible = k === s;
      a.hand.visible = s === "waiting_approval";
    }
  }

  /** Paseo de ida y vuelta hacia el escritorio del siguiente agente al pasarle el trabajo. */
  handoff(fromId: string, toId: string) {
    const from = this.avatars.get(fromId);
    const to = this.avatars.get(toId);
    if (!from || !to || this.reducedMotion) return;
    from.walk = { to: { x: to.home.x - 36, y: to.home.y }, start: this.elapsed };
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

  private update(t: Ticker) {
    this.elapsed += t.deltaMS;
    if (this.reducedMotion) return;
    const time = this.elapsed / 1000;
    for (const a of this.avatars.values()) {
      // Respiración suave en reposo; más movimiento cuando trabaja.
      const working = a.state === "thinking" || a.state === "using_tool";
      a.body.y = working ? Math.sin(time * 8) * 1.5 : Math.sin(time * 2) * 0.8;
      if (a.state === "thinking") a.dots.forEach((d, i) => (d.alpha = 0.3 + 0.7 * Math.max(0, Math.sin(time * 5 - i * 0.8))));
      if (a.state === "waiting_approval") a.indicators.waiting_approval.y = INDICATOR_Y - Math.abs(Math.sin(time * 4)) * 6;
      if (a.state === "using_tool") a.indicators.using_tool.rotation = time * 3;

      if (a.walk) {
        const p = (this.elapsed - a.walk.start) / WALK_MS;
        if (p >= 1) {
          a.walk = null;
          a.root.position.set(a.home.x, a.home.y);
        } else {
          // Ida (0→0.5) y vuelta (0.5→1), con un leve balanceo al andar.
          const k = p < 0.5 ? p * 2 : (1 - p) * 2;
          const ease = k * k * (3 - 2 * k);
          a.root.x = a.home.x + (a.walk.to.x - a.home.x) * ease;
          a.root.y = a.home.y + (a.walk.to.y - a.home.y) * ease + Math.sin(time * 18) * 1.5;
        }
      }
    }
  }

  destroy() {
    this.app.ticker.remove(this.tick);
    this.world.destroy({ children: true });
  }
}
