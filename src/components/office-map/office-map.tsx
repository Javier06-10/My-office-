"use client";

import { useEffect, useRef } from "react";
import type { Appearance } from "@/lib/office/appearance";
import type { AgentState } from "@/lib/office/events";
import type { OfficeLayout } from "@/lib/office/layout";
import type { OfficeScene, Theme } from "./scene";

type Props = {
  layout: OfficeLayout;
  agents: { id: string; name: string; appearance: Appearance }[];
  states: Record<string, AgentState>;
  selected: string | null;
  onSelect: (agentId: string) => void;
  /** Último traspaso a animar (cambia de `key` en cada evento). */
  handoff: { key: number; from: string; to: string } | null;
  /** Última tarea completada a celebrar (cambia de `key` en cada evento). */
  celebrate: { key: number; agentIds: string[] } | null;
  label: string;
  yourTurn: string;
};

function readTheme(el: HTMLElement): Theme {
  const css = getComputedStyle(el);
  const v = (name: string, fallback: string) => css.getPropertyValue(name).trim() || fallback;
  return {
    surface: v("--surface", "#ffffff"),
    foreground: v("--foreground", "#1c1b19"),
    muted: v("--muted", "#6b6862"),
    border: v("--border", "#e3e0d9"),
    accent: v("--accent", "#2f5bd3"),
    danger: v("--danger", "#b42318"),
  };
}

/**
 * Lienzo PixiJS de la oficina. PixiJS se carga solo en el navegador. La escena se reconstruye si cambia la
 * distribución o los agentes; los estados, la selección y los traspasos se aplican sin reconstruir.
 */
export function OfficeMap({ layout, agents, states, selected, onSelect, handoff, celebrate, label, yourTurn }: Props) {
  const hostRef = useRef<HTMLDivElement>(null);
  const sceneRef = useRef<OfficeScene | null>(null);
  const onSelectRef = useRef(onSelect);
  const statesRef = useRef(states);
  const selectedRef = useRef(selected);
  const yourTurnRef = useRef(yourTurn);
  useEffect(() => {
    yourTurnRef.current = yourTurn;
    onSelectRef.current = onSelect;
    statesRef.current = states;
    selectedRef.current = selected;
  });

  useEffect(() => {
    const host = hostRef.current;
    if (!host) return;
    let disposed = false;
    let observer: ResizeObserver | null = null;
    let cleanup = () => {};

    void (async () => {
      const { Application } = await import("pixi.js");
      const { OfficeScene } = await import("./scene");
      if (disposed) return;
      const app = new Application();
      const init = app.init({
        resizeTo: host,
        backgroundAlpha: 0,
        antialias: true,
        autoDensity: true,
        resolution: window.devicePixelRatio || 1,
      });
      cleanup = () => {
        observer?.disconnect();
        sceneRef.current?.destroy();
        sceneRef.current = null;
        void init.then(() => app.destroy({ removeView: true, releaseGlobalResources: true }, { children: true }));
      };
      await init;
      if (disposed) return;
      app.canvas.setAttribute("aria-hidden", "true");
      host.appendChild(app.canvas);
      const reduced = window.matchMedia("(prefers-reduced-motion: reduce)").matches;
      const scene = new OfficeScene(app, layout, agents, readTheme(host), (id) => onSelectRef.current(id), reduced, {
        yourTurn: yourTurnRef.current,
      });
      scene.setStates(statesRef.current);
      scene.select(selectedRef.current);
      sceneRef.current = scene;
      app.renderer.on("resize", (w, h) => scene.fit(w, h));
      observer = new ResizeObserver(() => app.queueResize());
      observer.observe(host);
    })();

    return () => {
      disposed = true;
      cleanup();
    };
  }, [layout, agents]);

  useEffect(() => {
    sceneRef.current?.setStates(states);
  }, [states]);

  useEffect(() => {
    sceneRef.current?.select(selected);
  }, [selected]);

  useEffect(() => {
    if (handoff) sceneRef.current?.handoff(handoff.from, handoff.to);
  }, [handoff]);

  useEffect(() => {
    if (celebrate) sceneRef.current?.celebrate(celebrate.agentIds);
  }, [celebrate]);

  return <div ref={hostRef} role="img" aria-label={label} className="h-full w-full" />;
}
